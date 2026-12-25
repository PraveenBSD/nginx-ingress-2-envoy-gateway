"""Compare real HTTPS requests through two localhost port forwards."""
import json
import subprocess
import sys
import time

PORTS = {"service": 18080, "nginx": 18443, "envoy": 19443}
failures = []


def request(name, path, version="1.1", size=None):
    port = PORTS[name]
    scheme = "http" if name == "service" else "https"
    args = [
        "curl", "-sS", "--max-time", "15", "--noproxy", "*", "--path-as-is",
        "--http" + version, "--cacert", ".lab/cert.pem",
        "--resolve", f"lab.test:{port}:127.0.0.1",
        "-H", "Expect:", "-D", ".lab/headers", "-o", ".lab/body",
        "-w", "%{response_code} %{http_version}", f"{scheme}://lab.test:{port}{path}",
    ]
    if size is not None:
        args.extend(["--data-binary", "@-"])
    result = subprocess.run(args, input=b"x" * (size or 0), capture_output=True, check=True)
    status, protocol = result.stdout.decode().split()
    with open(".lab/body", "rb") as stream:
        body = stream.read()
    with open(".lab/headers") as stream:
        headers = stream.read().lower()
    return int(status), protocol, body, headers


def check(name, path, status=200, *, target=None, version="1.1", size=None):
    case = f"{name:7} HTTP/{version} {path} " + (f"{size}B" if size else "")
    try:
        code, proto, body, headers = request(name, path, version, size)
        detail = f"{code} HTTP/{proto}"
        if (code, proto) != (status, version):
            raise ValueError(f"expected {status} HTTP/{version}, got {detail}")
        if code == 200:
            data = json.loads(body)
            detail += f" -> {data}"
            expected = dict(target=target or path, protocol="HTTP/1.1", bytes=size or 0,
                            source="envoy" if name == "envoy" and (path.startswith("/api") or path == "/exact") else None)
            if data != expected:
                raise ValueError(f"expected {expected}, got {data}")
        if code == 307:
            if "location: /api/a/b" not in headers.splitlines():
                raise ValueError(f"unexpected redirect: {headers}")
            detail += " -> /api/a/b"
        if path == "/fixed":
            if body != b"Maintenance window" or "content-type: text/plain" not in headers:
                raise ValueError(f"unexpected fixed response: {body[:100]!r}")
            if ("x-lab-origin: app" in headers) != (name == "nginx"):
                raise ValueError("unexpected response origin")
            detail += " Maintenance window"
        print("PASS", case, detail)
    except (ValueError, subprocess.CalledProcessError) as error:
        failures.append(case)
        print("FAIL", case, error, getattr(error, "stderr", b""))


check("service", "/api/ping")
for proxy in ("nginx", "envoy"):
    # Controller readiness can precede the first configuration update.
    for attempt in range(30):
        try:
            if request(proxy, "/api")[0] == 200:
                break
        except subprocess.CalledProcessError:
            pass
        time.sleep(1)

    for path in ["/api", "/api/", "/api/a", "/exact"]:
        check(proxy, path)
    for path in ["/exact/", "/apix", "/API", "/missing"]:
        check(proxy, path, 404)
    check(proxy, "/api/version", version="2")
    check(proxy, "/api", size=1048576)
    check(proxy, "/api", 413 if proxy == "nginx" else 200, size=1048577)
    check(proxy, "/upload", size=65536)
    check(proxy, "/upload", 413, size=65537)
    check(proxy, "/api/items?x=1&x=2&q=a+b")
    check(proxy, "/api/items?x=1#local", target="/api/items?x=1")
    check(proxy, "/api/a%23b%3Fc?q=%26")
    check(proxy, "/api/a%2Fb", 307 if proxy == "envoy" else 200)
    check(proxy, "/api/a/b")
    normalized = "/api/items" if proxy == "envoy" else None
    check(proxy, "/api//items", target=normalized)
    check(proxy, "/api/a/../items", target=normalized)
    check(proxy, "/fixed", 503)
    check(proxy, "/fixed", 503, version="2")
    check(proxy, "/upload", size=65536, version="2")
    check(proxy, "/upload", 413, size=65537, version="2")

print(f"{len(failures)} failures")
sys.exit(bool(failures))
