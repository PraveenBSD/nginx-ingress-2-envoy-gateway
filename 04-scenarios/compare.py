"""Compare real HTTPS requests through two localhost port forwards."""
import json
import subprocess
import sys
import time

PORTS = {"service": 18080, "nginx": 18443, "envoy": 19443}
failures = []


def request(name, path, version="1.1", size=None, host="echo.localhost", basket=None):
    port = PORTS[name]
    scheme = "http" if name == "service" else "https"
    args = [
        "curl", "-sS", "--max-time", "15", "--noproxy", "*", "--path-as-is",
        "--http" + version, "--cacert", ".lab/cert.pem",
        "--resolve", f"{host}:{port}:127.0.0.1", "-H", f"Host: {host}",
        "-H", "Expect:", "-D", ".lab/headers", "-o", ".lab/body",
        "-w", "%{response_code} %{http_version}", f"{scheme}://{host}:{port}{path}",
    ]
    if basket is not None:
        args.extend(["-H", "Content-Type: application/json", "--data-binary", "@-"])
    elif size is not None:
        args.extend(["--data-binary", "@-"])
    result = subprocess.run(args, input=json.dumps(basket).encode() if basket is not None else b"x" * (size or 0), capture_output=True, check=True)
    status, protocol = result.stdout.decode().split()
    with open(".lab/body", "rb") as stream:
        body = stream.read()
    with open(".lab/headers") as stream:
        headers = stream.read()
    return int(status), protocol, body, headers if host == "localhost" else headers.lower()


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
                            source="envoy" if name == "envoy" and (path.startswith("/api") or path == "/shipping/rates") and not path.startswith("/api/reviews/photo") else None)
            if data != expected:
                raise ValueError(f"expected {expected}, got {data}")
        if code == 307:
            if "location: /api/a/b" not in headers.splitlines():
                raise ValueError(f"unexpected redirect: {headers}")
            detail += " -> /api/a/b"
        if path == "/api/store/maintenance":
            if body != b"Checkout is temporarily unavailable" or "content-type: text/plain" not in headers:
                raise ValueError(f"unexpected fixed response: {body[:100]!r}")
            if ("x-lab-origin: app" in headers) != (name == "nginx"):
                raise ValueError("unexpected response origin")
            detail += " Checkout is temporarily unavailable"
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

    for path in ["/api", "/api/", "/api/a", "/shipping/rates"]:
        check(proxy, path)
    for path in ["/shipping/rates/", "/apix", "/API", "/missing"]:
        check(proxy, path, 404)
    check(proxy, "/api/version", version="2")
    check(proxy, "/api", size=1048576)
    check(proxy, "/api", 413 if proxy == "nginx" else 200, size=1048577)
    check(proxy, "/api/reviews/photo", size=65536)
    check(proxy, "/api/reviews/photo", 413, size=65537)
    check(proxy, "/api/items?x=1&x=2&q=a+b")
    check(proxy, "/api/items?x=1#local", target="/api/items?x=1")
    check(proxy, "/api/a%23b%3Fc?q=%26")
    check(proxy, "/api/a%2Fb", 307 if proxy == "envoy" else 200)
    check(proxy, "/api/a/b")
    normalized = "/api/items" if proxy == "envoy" else None
    check(proxy, "/api//items", target=normalized)
    check(proxy, "/api/a/../items", target=normalized)
    check(proxy, "/api/store/maintenance", 503)
    check(proxy, "/api/store/maintenance", 503, version="2")
    check(proxy, "/api/reviews/photo", size=65536, version="2")
    check(proxy, "/api/reviews/photo", 413, size=65537, version="2")

def python_check(proxy, path, target, status, location=None, size=None):
    case = f"{proxy:7} FastAPI {path}"
    try:
        code, _, body, headers = request(proxy, path, size=size, host="localhost")
        fields = {key.lower(): value for key, sep, value in (line.partition(": ") for line in headers.splitlines()) if sep}
        scheme = "http" if path == "/api/returns/" else "https"
        expected = (status, target, location, "https" if target else None, scheme if target else None)
        actual = (code, fields.get("x-lab-path"), fields.get("location"),
                  fields.get("x-lab-proto"), fields.get("x-lab-scheme"))
        if actual != expected:
            raise ValueError(f"expected {expected}, got {actual}")
        if code == 200:
            data = json.loads(body)
            if data["method"] != ("POST" if size else "GET") or data["bytes"] != (size or 0):
                raise ValueError(data)
        print("PASS", case, code, target or "proxy", location or "direct")
    except (ValueError, KeyError, subprocess.CalledProcessError) as error:
        failures.append(case)
        print("FAIL", case, error)


for proxy in ("nginx", "envoy"):
    base = "https://localhost"
    if proxy == "nginx":
        python_check(proxy, "/legacy/customers/", "/customers", 200)
    else:
        python_check(proxy, "/legacy/customers/", "/customers/", 307, base + "/customers")
    python_check(proxy, "/v1/customers/", "/customers/", 307, base + "/customers")
    python_check(proxy, "/customers/", "/customers/", 307, base + "/customers")
    python_check(proxy, "/api/get-user/", "/api/get-user/", 200)
    python_check(proxy, "/api/get-user", "/api/get-user", 307, base + "/api/get-user/")
    if proxy == "nginx":
        python_check(proxy, "/api/get-user//", "/api/get-user//", 404)
        python_check(proxy, "/api/get-user%2F", "/api/get-user%2F", 200)
    else:
        python_check(proxy, "/api/get-user//", "/api/get-user/", 200)
        python_check(proxy, "/api/get-user%2F", None, 307, "/api/get-user/")
    python_check(proxy, "/api/categories", "/api/categories", 307, base + "/api/categories/")
    python_check(proxy, "/strict/customers/", "/strict/customers/", 404)
    python_check(proxy, "/orders/", "/orders/", 307, base + "/orders", 24)
    python_check(proxy, "/orders", "/orders", 200, size=24)
    python_check(proxy, "/api/returns/", "/api/returns/", 307, "http://localhost/api/returns")
    python_check(proxy, "/customers", "/customers", 200)
    case = f"{proxy:7} HTTP/1.0 /api/"
    try:
        code, protocol, _, _ = request(proxy, "/api/", version="1.0")
        if code != (200 if proxy == "nginx" else 426):
            raise ValueError(code)
        print("PASS", case, code, "response HTTP/" + protocol)
    except (ValueError, subprocess.CalledProcessError) as error:
        failures.append(case)
        print("FAIL", case, error)

def shop_check(proxy, path, expected, field, value, basket=None):
    case = f"{proxy:7} Shop {path}"
    try:
        code, _, body, headers = request(proxy, path, host="localhost", basket=basket)
        if code != expected:
            raise ValueError(f"expected {expected}, got {code}")
        if code == 307:
            actual = next((h.split(": ", 1)[1] for h in headers.splitlines()
                           if h.lower().startswith("location:")), None)
        else:
            data = json.loads(body)
            actual = data[field]
            if field == "products":
                actual = [item["sku"] for item in actual]
            if field == "total" and data["charged"] is not False:
                raise ValueError("expected a simulated order")
        if actual != value:
            raise ValueError(f"expected {value}, got {actual}")
        print("PASS", case, code, field, actual)
    except (ValueError, KeyError, subprocess.CalledProcessError) as error:
        failures.append(case)
        print("FAIL", case, error)


mug = {"sku": "mug", "quantity": 1}
tote = {"sku": "tote", "quantity": 1}
for proxy in ("nginx", "envoy"):
    shop_check(proxy, "/api/products/", 200, "products", ["mug", "tote", "journal"])
    shop_check(proxy, "/api/products/?q=canvas", 200, "products", ["tote"])
    shop_check(proxy, "/api/products/mug", 200, "price", 350)
    if proxy == "nginx":
        shop_check(proxy, "/api/products%2Fmug", 200, "price", 350)
    else:
        shop_check(proxy, "/api/products%2Fmug", 307, "location", "/api/products/mug")
    shop_check(proxy, "/api/products/unknown", 404, "detail", "Product not found")
    shop_check(proxy, "/api/cart", 200, "total", 425, {"items": [mug]})
    shop_check(proxy, "/api/checkout", 200, "total", 1000, {"items": [mug, tote]})
    shop_check(proxy, "/api/checkout/", 307, "location", "https://localhost/api/checkout", {"items": [mug]})
    shop_check(proxy, "/api/cart", 409, "detail", "Only 3 left for Canvas tote",
               {"items": [dict(tote, quantity=4)]})
    shop_check(proxy, "/api/products", 307, "location", "https://localhost/api/products/")

print(f"{len(failures)} failures")
sys.exit(bool(failures))
