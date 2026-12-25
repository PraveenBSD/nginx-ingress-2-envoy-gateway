"""Read only the lab's checked-in, non-secret Kubernetes examples."""
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
FILES = (
    "02-migration/ingress.yaml", "02-migration/routes.yaml",
    "02-migration/gateway.yaml", "02-migration/slashes.yaml",
    "01-environment/service.yaml", "01-environment/python.yaml",
)
KINDS = {"Service", "Ingress", "Gateway", "GatewayClass", "EnvoyProxy",
         "HTTPRoute", "BackendTrafficPolicy", "HTTPRouteFilter"}


def catalog():
    # Preserve the source comments, regexes, anchors and formatting verbatim.
    docs = {}
    for file in FILES:
        for doc in re.split(r"(?m)^---[ \t]*$", (ROOT / file).read_text()):
            kind = re.search(r"(?m)^kind: (\S+)$", doc)
            name = re.search(r"(?m)^metadata:\n  name: (\S+)$", doc)
            if kind and kind[1] in KINDS and name:
                key = f"{kind[1]} / {name[1]}"
                docs[key] = {"name": key, "file": file, "yaml": doc.strip() + "\n"}
    return docs


def examples(host, target):
    """Select source examples for the submitted path, including near misses."""
    path = re.split(r"[?#]", target, maxsplit=1)[0]
    shared = ["Gateway / lab", "GatewayClass / eg", "EnvoyProxy / local"]
    if host == "localhost":
        ingress = "python"
        if re.fullmatch(r"/legacy/[^/]+/?", path, re.I):
            ingress = "strip-slash"
        elif path.lower().startswith("/v1/"):
            ingress = "strip-prefix"
        nginx = ["Ingress / " + ingress]
        if ingress != "python":
            nginx.append("Ingress / python")  # TLS and catch-all
        nginx.append("Service / slash-demo")
        envoy = ["HTTPRoute / python", "Service / slash-demo"]
    elif path == "/api/reviews/photo" or path.startswith("/api/reviews/photo/"):
        nginx = ["Ingress / limited", "Ingress / baseline", "Service / echo"]
        envoy = ["HTTPRoute / limited", "BackendTrafficPolicy / body-limit", "Service / echo"]
    elif path.rstrip("/") == "/api/store/maintenance":
        nginx = ["Ingress / baseline", "Service / echo"]
        envoy = ["HTTPRoute / fixed", "HTTPRouteFilter / maintenance"]
    else:
        nginx = ["Ingress / baseline", "Service / echo"]
        envoy = ["HTTPRoute / baseline", "Service / echo"]
    docs = catalog()
    return [[docs[key] for key in keys if key in docs] for keys in (nginx, envoy + shared)]
