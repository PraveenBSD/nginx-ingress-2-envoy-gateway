"""Observe the path before FastAPI resolves trailing-slash redirects."""
from fastapi import FastAPI, Request, HTTPException
from pydantic import BaseModel, Field

app = FastAPI()
strict = FastAPI(redirect_slashes=False)
app.mount("/strict", strict)


@app.middleware("http")
async def record_target(request: Request, call_next):
    # Simulate trusted and ignored proxy scheme handling in this isolated demo.
    proto = request.headers.get("x-forwarded-proto", "")
    if request.url.path != "/api/returns/" and proto == "https":
        request.scope["scheme"] = "https"
    response = await call_next(request)
    response.headers["X-Lab-Path"] = request.scope["raw_path"].decode("ascii")
    response.headers["X-Lab-Upstream"] = request.scope["http_version"]
    response.headers["X-Lab-Proto"] = proto
    response.headers["X-Lab-Scheme"] = request.scope["scheme"]
    return response


@app.get("/api/get-user/")
@app.get("/customers")
@app.get("/api/categories/")
@app.get("/api/returns")
@app.post("/orders")
@strict.get("/customers")
async def endpoint(request: Request):
    result = {"path": request.url.path, "method": request.method,
              "bytes": len(await request.body()), "scheme": request.scope["scheme"]}
    if request.url.path in ("/api/get-user/", "/customers"):
        result["customer"] = {"id": "C-101", "name": "Mira", "membership": "Silver"}
    if request.url.path == "/api/categories/":
        result["categories"] = ["Stationery", "Drinkware", "Bags"]
    if request.url.path == "/orders":
        result["order"] = {"status": "received", "charged": False}
    return result


# Each request contains the basket. Two proxies can replay a checkout without
# creating duplicate orders, decrementing inventory or charging a customer.
PRODUCTS = {
    "mug": {"name": "Ceramic mug", "price": 350, "stock": 5},
    "tote": {"name": "Canvas tote", "price": 650, "stock": 3},
    "journal": {"name": "Pocket journal", "price": 250, "stock": 8},
}


@app.get("/api/products/")
def catalog(q: str = ""):
    items = [dict(sku=sku, **item) for sku, item in PRODUCTS.items()
             if q.casefold() in item["name"].casefold()]
    return {"currency": "INR", "products": items}


@app.get("/api/products/{sku}")
def product(sku: str):
    if sku not in PRODUCTS:
        raise HTTPException(404, "Product not found")
    return {"sku": sku, "currency": "INR", **PRODUCTS[sku]}


class Line(BaseModel):
    sku: str
    quantity: int = Field(strict=True, ge=1, le=100)


class Basket(BaseModel):
    items: list[Line] = Field(min_length=1, max_length=10)


@app.post("/api/cart")
@app.post("/api/checkout")
def quote(basket: Basket, request: Request):
    quantities = {}
    for line in basket.items:
        quantities[line.sku] = quantities.get(line.sku, 0) + line.quantity
    lines = []
    for sku, quantity in quantities.items():
        item = product(sku)
        if quantity > item["stock"]:
            raise HTTPException(409, f"Only {item['stock']} left for {item['name']}")
        lines.append({"sku": sku, "quantity": quantity, "line_total": item["price"] * quantity})
    subtotal = sum(line["line_total"] for line in lines)
    shipping = 0 if subtotal >= 1000 else 75
    checkout = request.url.path == "/api/checkout"
    return {"status": "demo order confirmed" if checkout else "cart preview",
            "currency": "INR", "items": lines, "subtotal": subtotal,
            "shipping": shipping, "total": subtotal + shipping, "charged": False}
