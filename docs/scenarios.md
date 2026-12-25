# What changed on the wire?

Run `./scripts/test.sh` from the root after setup. [Recorded output](results.txt) covers 97 requests against the pinned versions. [compare.py](../scripts/compare.py) asserts the differences below. Results reflect these manifests and can change with listener settings, versions and application behavior.

## 1. Trailing slash and matching

| Target | Ingress | HTTPRoute |
|---|---|---|
| /api and /api/ | 200, original path | 200, original path |
| /api/a | 200 | 200 |
| /apix or /API | 404 | 404 |
| /shipping/rates | 200 | 200 |
| /shipping/rates/ | 404 | 404 |

Both prefix rules match complete segments. Neither adds a trailing slash. If a client requires a canonical slash, explicitly redirect the exact bare path or let the app do it. Avoid a prefix redirect that also matches its destination.

## 2. HTTP versions

Both HTTPS endpoints negotiated HTTP/1.1 when forced and HTTP/2 when requested via ALPN. The application received HTTP/1.1 in both cases. Curl reports the downstream version and the JSON protocol field reports the upstream version. A browser showing h2 tells you nothing about the second hop.

## 3. Body limits

| Known-length POST | NGINX | Envoy |
|---|---|---|
| /api, 1,048,576 bytes | 200 | 200 |
| /api, 1,048,577 bytes | 413 | 200 |
| /api/reviews/photo, 65,536 bytes | 200 | 200 |
| /api/reviews/photo, 65,537 bytes | 413 | 413 |

NGINX defaults to 1m. Envoy Gateway has no equivalent default whole-body cap on this streaming route. Passing 1 MiB plus one byte does not establish an unlimited maximum. Other filters, upstream applications and infrastructure can impose limits. Compare the limited Ingress annotation with the route-scoped BackendTrafficPolicy in phase 02. Both 64 KiB boundary checks also passed over HTTP/2. Budget memory for concurrent buffered uploads and keep streaming endpoints out of that policy.

## 4. URL parsing and normalization

Curl uses --path-as-is and the CLI leaves redirects unfollowed. The app reports its raw target, so these results separate browser behavior from proxy behavior.

| Client target | NGINX upstream target | Envoy result |
|---|---|---|
| /api/items?x=1&x=2&q=a+b | unchanged | unchanged |
| /api/items?x=1#local | /api/items?x=1 | /api/items?x=1 |
| /api/a%23b%3Fc?q=%26 | unchanged | unchanged |
| /api/a%2Fb | /api/a%2Fb | 307, Location /api/a/b |
| /api//items | /api//items | /api/items |
| /api/a/../items | /api/a/../items | /api/items |

The client strips the fragment before sending the request. Encode a literal hash as %23 and a literal question mark inside a path as %3F. If IDs contain encoded slashes, verify that redirects do not split a single ID into two segments. Check authorization and signed URLs against the effective target.

## 5. Fixed responses and headers

GET /api/store/maintenance returns 503, text/plain and exactly `Checkout is temporarily unavailable` on both HTTP versions. NGINX proxies to the app, which adds X-Lab-Origin: app. Envoy generates the response at the gateway without this header. Check the body as well as the status to distinguish maintenance from an unavailable backend.

The Envoy baseline sets X-Lab-Source: envoy. The echo response shows it on /api and /shipping/rates but not /api/reviews/photo. This verifies that a filter stays scoped to its rule.

## Inspect one request yourself

From the repo root, start a forward in one terminal.

```bash
export KUBECONFIG="$PWD/.lab/config"
svc=$(kubectl -n envoy-gateway-system get service -l gateway.envoyproxy.io/owning-gateway-name=lab -o name)
kubectl -n envoy-gateway-system port-forward "$svc" 19443:443
# To compare NGINX, stop this command and reuse the same local port
# kubectl -n ingress-nginx port-forward service/ingress-nginx-controller 19443:443
```

In another terminal from the same directory, run the following. Switch to --http1.1 to compare versions.

```bash
curl -i --http2 --path-as-is --noproxy '*' --cacert .lab/cert.pem \
  --resolve echo.localhost:19443:127.0.0.1 'https://echo.localhost:19443/api/a%2Fb'
```

## 6. FastAPI redirects and rewrites

Select **Rewrites → Legacy customer URL** on the dashboard. The hostname localhost keeps regex matching separate from echo.localhost. The service image builds in Minikube from [the Python demo](../services/store/app.py). The [routing rules](../manifests/slashes.yaml) make the following differences reproducible.

| Request | NGINX → FastAPI | Envoy → FastAPI |
|---|---|---|
| /legacy/customers/ | /customers → 200 | /customers/ → 307 |
| /v1/customers/ | /customers/ → 307 | /customers/ → 307 |
| /customers/ | 307 to /customers | 307 to /customers |
| /api/categories | 307 to /api/categories/ | 307 to /api/categories/ |
| /strict/customers/ | 404 | 404 |
| POST /orders/ | 307 to /orders | 307 to /orders |
| /api/returns/ | 307 to HTTP | 307 to HTTP |

The first row deliberately compares **different rules**. NGINX captures just the path segment while Envoy replaces only the prefix. The second row controls for this difference. Both preserve the final slash and FastAPI supplies the redirect. For a known endpoint, an exact match and ReplaceFullPath to /customers can avoid that extra hop.

The app reports its incoming path, forwarded protocol and effective scheme in X-Lab response headers. The untrusted example deliberately ignores forwarded HTTPS in middleware. Production applications should only accept proxy headers from trusted proxies. The dashboard replays at most one HTTPS redirect to a known demo endpoint. Open Final for the replay body. It never follows the HTTP downgrade.

## 7. Legacy HTTP

With HTTP/1.0 plus a Host header, NGINX accepted /api/ and Envoy returned 426. The requested version is shown in the composer and the response version in each card. They can differ.

## 8. Get user without a rewrite

Use localhost with the FastAPI endpoint registered at /api/get-user/. Neither proxy has a rewrite rule for this path. The Python middleware echoes the raw path in X-Lab-Path even on an application redirect.

| Suffix after get-user | Python directly | NGINX | Envoy |
|---|---|---|---|
| / | 200 | 200 | 200 |
| none | 307 | 307 | 307 |
| // | 404 | 404 | 200 after internal slash merging |
| %2F | 200 | 200 | 307 from Envoy, no Python path header |

The missing-slash response contains the Python header and an absolute HTTPS Location. The encoded slash produces a relative Location on Envoy. Replaying the redirect hides this distinction, so inspect the first response.

## 9. Store API

FastAPI serves stateless store endpoints. These routes use the existing Python catch-all without path rewrites.

| Request | What the customer sees |
|---|---|
| GET /api/products/ | Catalog with prices in INR and stock counts |
| GET /api/products/?q=canvas | Filtered catalog |
| GET /api/products/mug | One product. A missing SKU returns 404 |
| GET /api/products%2Fmug | The encoded link redirects on Envoy by default |
| POST /api/cart | Cart total and delivery charge, or 409 for insufficient stock |
| POST /api/checkout | Demo order confirmation without a charge |
| POST /api/checkout/ | FastAPI sends 307. The dashboard replays the JSON POST once over HTTPS |

Example JSON for the cart and checkout requests

```json
{"items":[{"sku":"mug","quantity":1},{"sku":"tote","quantity":1}]}
```

## 10. Reversible Envoy experiments

Apply solution creates one labeled Kubernetes resource, waits for an actual data-plane response and resends the selected request. Remove solution deletes that resource and retests. Only one experiment can be active across the lab. Remove it before running the baseline suite. Changes persist if you close the browser.

| Scenario | Resource and scope | Expected change |
|---|---|---|
| Regex vs prefix | [Exact HTTPRoute](../manifests/solutions/rewrite.yaml) for /legacy/customers/ | 307 → 200 |
| Encoded product link or slash | [ClientTrafficPolicy](../manifests/solutions/encoded.yaml) on the entire Gateway | Preserve encoded separators, 307 → 200 |
| Double slash | [ClientTrafficPolicy](../manifests/solutions/double.yaml) on the entire Gateway | Preserve repeated slashes. Get user changes from 200 to 404 |
| HTTP/1.0 | [ClientTrafficPolicy](../manifests/solutions/legacy.yaml) on the entire Gateway | Accept legacy HTTP with Host, 426 → 200 |
| Default 1 MiB upload | [BackendTrafficPolicy](../manifests/solutions/limit.yaml) on the baseline HTTPRoute | Reject the oversized request, 200 → 413 |

These are lab compatibility experiments. Assess path authorization, legacy protocol exposure and buffering memory before any production change. Application-generated errors such as insufficient stock should remain visible. If the dashboard is unavailable, use the lab kubeconfig and delete only the active manifest, for example `kubectl --kubeconfig .lab/config -n default delete -f manifests/solutions/encoded.yaml`.
