"""Observe the path before FastAPI resolves trailing-slash redirects."""
from fastapi import FastAPI, Request

app = FastAPI()
strict = FastAPI(redirect_slashes=False)
app.mount("/strict", strict)


@app.middleware("http")
async def record_target(request: Request, call_next):
    # Simulate trusted and ignored proxy scheme handling in this isolated demo.
    proto = request.headers.get("x-forwarded-proto", "")
    if request.url.path != "/untrusted/" and proto == "https":
        request.scope["scheme"] = "https"
    response = await call_next(request)
    response.headers["X-Lab-Path"] = request.scope["raw_path"].decode("ascii")
    response.headers["X-Lab-Proto"] = proto
    response.headers["X-Lab-Scheme"] = request.scope["scheme"]
    return response


@app.get("/api/get-user/")
@app.get("/users")
@app.get("/teams/")
@app.get("/untrusted")
@app.post("/orders")
@strict.get("/users")
async def endpoint(request: Request):
    return {"path": request.url.path, "method": request.method,
            "bytes": len(await request.body()), "scheme": request.scope["scheme"]}
