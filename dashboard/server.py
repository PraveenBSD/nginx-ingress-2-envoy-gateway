"""Local-only migration lab control panel. No third-party Python dependencies."""
import json
import manifests
import os
import re
import selectors
import subprocess as sp
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from tempfile import TemporaryDirectory

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
os.chdir(ROOT)
os.environ.update(KUBECONFIG=str(ROOT / ".lab/config"), PYTHONUNBUFFERED="1")
PORT = 8787
K = ["kubectl", "--context", "ingress-envoy-lab"]
ACTIONS = {"setup": "run.sh", "test": "04-scenarios/test.sh",
           "start": "01-environment/start.sh", "controllers": "01-environment/controllers.sh",
           "backend": "01-environment/backend.sh", "routes": "02-migration/apply.sh"}
busy = threading.Lock()
job = {"state": "idle", "log": "", "action": ""}
cluster = {"items": {}, "error": "Checking cluster…"}
assets = {"/": ("index.html", "text/html"), "/app.js": ("app.js", "text/javascript"),
          "/style.css": ("style.css", "text/css")}


for brand in ("nginx", "envoy"):
    logo = f"logos/{brand}.svg"
    assets["/" + logo] = (logo, "image/svg+xml")

for family in ("inter", "spacegrotesk", "jetbrainsmono"):
    font = f"fonts/{family}.woff2"
    assets["/" + font] = (font, "font/woff2")


def kubectl(*args):
    result = sp.run(K + list(args), capture_output=True, text=True, timeout=8)
    if result.returncode:
        raise RuntimeError(result.stderr.strip().splitlines()[-1] if result.stderr else "kubectl failed")
    return result.stdout


def refresh():
    global cluster
    while True:
        try:
            resources = json.loads(kubectl("get", "nodes,deployments,gateways.gateway.networking.k8s.io,httproutes.gateway.networking.k8s.io,ingresses",
                                            "-A", "-o", "json"))["items"]
            items = {}
            for obj in resources:
                status = obj.get("status", {})
                kind, name = obj["kind"], obj["metadata"]["name"]
                conditions = status.get("conditions", [])
                def ok(key, conditions=conditions):
                    return any(c["type"] == key and c["status"] == "True" for c in conditions)
                if kind == "Node":
                    items["Minikube"] = ok("Ready")
                if kind == "Deployment":
                    label = {"echo": "Echo service", "slash-demo": "FastAPI", "ingress-nginx-controller": "NGINX",
                             "envoy-gateway": "Envoy Gateway"}.get(name)
                    if name.startswith("envoy-default-lab-"):
                        label = "Envoy proxy"
                    if label:
                        items[label] = status.get("readyReplicas", 0) > 0
                if kind == "Gateway" and name == "lab":
                    items["Gateway"] = ok("Programmed")
                if kind == "HTTPRoute":
                    items["Route / " + name] = any(
                        all(ok(key, p.get("conditions", [])) for key in ("Accepted", "ResolvedRefs"))
                        for p in status.get("parents", []))
                if kind == "Ingress":
                    items["Ingress / " + name] = True
            cluster = {"items": items, "error": "", "at": time.time()}
        except Exception as exc:
            cluster = {"items": {}, "error": str(exc)}
        time.sleep(5)


def run(action):
    try:
        with sp.Popen(["bash", ACTIONS[action]], stdout=sp.PIPE, stderr=sp.STDOUT,
                      text=True, errors="replace") as proc:
            for line in proc.stdout:
                job["log"] = (job["log"] + line)[-60000:]
            job["state"] = "failed" if proc.wait() else "passed"
    except Exception as exc:
        job.update(state="failed", log=str(exc))
    finally:
        busy.release()


def probe(name, path, version, payload, host="lab.test", follow=True):
    """Allocate a random localhost port for this request and always tear it down."""
    try:
        ns, service = "ingress-nginx", "service/ingress-nginx-controller"
        if name == "envoy":
            ns = "envoy-gateway-system"
            service = kubectl("-n", ns, "get", "svc", "-l",
                              "gateway.envoyproxy.io/owning-gateway-name=lab", "-o", "name").strip()
            if not service.startswith("service/"):
                raise RuntimeError("Envoy service is missing. Apply the routes first.")
        proc = sp.Popen(K + ["-n", ns, "port-forward", "--address", "127.0.0.1", service, ":443"],
                        stdout=sp.PIPE, stderr=sp.STDOUT, text=True)
        try:
            with selectors.DefaultSelector() as sel:
                sel.register(proc.stdout, selectors.EVENT_READ)
                if not sel.select(10):
                    raise RuntimeError("Port forward timed out")
                line = proc.stdout.readline()
            match = re.search(r"Forwarding from 127\.0\.0\.1:(\d+)", line)
            if not match:
                raise RuntimeError(line or "Port forward failed")
            port = match[1]
            with TemporaryDirectory() as tmp:
                headers, body = Path(tmp)/"headers", Path(tmp)/"body"
                args = ["curl", "-q", "-sS", "--globoff", "--noproxy", "*", "--path-as-is",
                        "--max-time", "15", "--http" + version, "--cacert", ".lab/cert.pem",
                        "--resolve", f"{host}:{port}:127.0.0.1", "-H", f"Host: {host}",
                        "-H", "Accept: application/json", "-H", "Content-Type: application/octet-stream" if payload is not None else "Content-Type:", "-H", "Expect:",
                        "-D", str(headers), "-o", str(body), "-w", "%{response_code} %{http_version} %{time_total}",
                        f"https://{host}:{port}{path}"]
                if payload is not None:
                    args.extend(["--data-binary", "@-"])
                res = sp.run(args, input=payload, capture_output=True, timeout=18)
                if res.returncode:
                    raise RuntimeError(res.stderr.decode(errors="replace"))
                code, protocol, duration = res.stdout.decode().split()
                result = dict(code=code, protocol=protocol, ms=round(float(duration)*1000, 1),
                            headers=headers.read_text(errors="replace"), body=body.read_text(errors="replace"))
                # Replay one known FastAPI redirect, never an arbitrary Location.
                if follow and host == "slash.test" and code == "307":
                    match = re.search(r"^location: https://slash[.]test(/users|/teams/|/orders|/api/get-user/)$",
                                      result["headers"], re.I | re.M)
                    if match:
                        result["final"] = probe(name, match[1], version, payload, host, False)
                return result
        finally:
            proc.terminate()
            try:
                proc.wait(2)
            except sp.TimeoutExpired:
                proc.kill()
                proc.wait()
    except Exception as exc:
        return {"error": str(exc)}


class Handler(BaseHTTPRequestHandler):
    def reply(self, code, data, mime="application/json"):
        if not isinstance(data, bytes):
            data = json.dumps(data).encode()
        self.send_response(code)
        self.send_header("Content-Type", mime + "; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Security-Policy", "default-src 'self'; frame-ancestors 'none'; base-uri 'none'")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def allowed(self):
        return self.headers.get("Host") in (f"127.0.0.1:{PORT}", f"localhost:{PORT}")

    def do_GET(self):
        if not self.allowed():
            return self.reply(403, {})
        if self.path == "/state":
            return self.reply(200, dict(cluster=cluster, job=job, busy=busy.locked()))
        if self.path in assets:
            file, mime = assets[self.path]
            return self.reply(200, (HERE/file).read_bytes(), mime)
        self.reply(404, {})

    def do_POST(self):
        if (not self.allowed() or self.headers.get("Origin") != "http://" + self.headers["Host"]
                or self.headers.get("Content-Type") != "application/json"):
            return self.reply(403, {"error": "Use the local dashboard"})
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 < length <= 65536:
                raise ValueError()
            data = json.loads(self.rfile.read(length))
            if not isinstance(data, dict):
                raise ValueError()
            if self.path == "/run":
                action = data.get("action")
                if action not in ACTIONS:
                    raise ValueError()
                if not busy.acquire(False):
                    return self.reply(409, {"error": "Lab busy"})
                job.update(action=action, state="running", log="")
                threading.Thread(target=run, args=(action,), daemon=True).start()
                return self.reply(202, {"started": action})
            if self.path != "/compare":
                return self.reply(404, {})
            path, version, method = data["path"], data["version"], data["method"]
            if (not re.fullmatch(r"/[!-~]{0,2047}", path) or version not in ("1.0", "1.1", "2")
                    or method not in ("GET", "POST")):
                raise ValueError()
            host = data.get("host", "lab.test")
            if host not in ("lab.test", "slash.test"):
                raise ValueError()
            payload = None
            if method == "POST":
                if "body" in data:
                    payload = data["body"].encode()
                else:
                    size = int(data["size"])
                    if not 0 <= size <= 2097152:
                        raise ValueError()
                    payload = b"x" * size
        except (TypeError, KeyError, ValueError, AttributeError):
            return self.reply(400, {"error": "Check the path, method and upload size (0–2 MiB)."})
        if not busy.acquire(False):
            return self.reply(409, {"error": "Lab busy"})
        try:
            with ThreadPoolExecutor(2) as pool:
                results = list(pool.map(lambda n: probe(n, path, version, payload, host), ["nginx", "envoy"]))
            try:
                for result, docs in zip(results, manifests.examples(host, path)):
                    result["manifests"] = docs
            except OSError as exc:
                self.log_error("Cannot read lab examples: %s", exc)
            self.reply(200, results)
        finally:
            busy.release()


if __name__ == "__main__":
    threading.Thread(target=refresh, daemon=True).start()
    ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
