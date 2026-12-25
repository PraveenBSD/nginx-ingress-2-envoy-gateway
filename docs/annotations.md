# ingress-nginx annotation migration guide

This inventory covers the 129 distinct names written with the `nginx.ingress.kubernetes.io/` prefix in the [controller v1.12.6 annotation guide](https://github.com/kubernetes/ingress-nginx/blob/controller-v1.12.6/docs/user-guide/nginx-configuration/annotations.md), including examples outside its table. It does not enumerate parser internals, third-party annotations or ConfigMap keys. Check your controller version and custom prefix.

Use the browser’s Find command with the annotation suffix. Entries give migration starting points for [Envoy Gateway v1.6](https://gateway.envoyproxy.io/v1.6/api/extension_types/) and [Gateway API](https://gateway-api.sigs.k8s.io/reference/spec/). Some require application changes. Check installed CRDs and policy status before sending traffic.

## What you can run

| Notebook | Evidence |
|---|---|
| [03 · Routes](../notebooks/01-build-the-lab/03-ingress-to-httproute.ipynb) and [08 · Fixes](../notebooks/03-policies-and-fixes/08-test-compatibility-fixes.ipynb) | Regex and prefix rewrites, exact replacement, encoded and repeated slashes |
| [06 · Uploads](../notebooks/02-compare-requests/06-http-versions-uploads-and-fixed-responses.ipynb) | Body limits, HTTP versions and fixed responses |
| [07 · Policies](../notebooks/03-policies-and-fixes/07-ingress-annotations-to-envoy-policies.ipynb) | CORS preflight and GET, local rate rejection, cookie replay and a slow backend |
| [07a · Canary](../notebooks/03-policies-and-fixes/07a-canary-routing.ipynb) | Two versions, exact and regex headers, cookie priority and weighted traffic |

Only the specific cases above have runnable examples. The remaining entries are design guidance. For controller-wide `use-http2` and `proxy-set-headers`, see the [ConfigMap reference](https://github.com/kubernetes/ingress-nginx/blob/controller-v1.12.6/docs/user-guide/nginx-configuration/configmap.md). Downstream ALPN and HTTPRoute RequestHeaderModifier address different parts of that configuration.


## What we observed in Phase 07

| Request | ingress-nginx | Envoy Gateway | What to check |
|---|---|---|---|
| Shop origin preflight | 204 | 200 | Both responses allowed the shop origin. |
| Other origin preflight | 501 from the demo backend | 200 | Neither response allowed that origin. A browser checks the headers. The 501 comes from the store lacking an OPTIONS handler. |
| Six quick coupon checks | Two 200s then 503s | Two 200s then 429s | Timing affects counts. The examples use different windows and client scopes. |
| Cart cookie replay | Same pod on replay | Same pod on replay | Verify each proxy sets SHOP. Cross-proxy cookie compatibility and pod failure are outside this test. |
| Two-second delivery estimate | 504 near one second | 504 near one second | The backend sends no early bytes. Try a streaming backend before equating idle and total deadlines. |

If interrupted, run the cleanup cell in Phase 07. It deletes only the policy examples and temporary two-replica store. Phase 09 checks the original baseline separately.

## Browser access and identity

| Annotation suffix | Migration approach and caveat |
|---|---|
| `enable-cors` | SecurityPolicy.cors on the HTTPRoute. Check OPTIONS and the actual request. |
| `cors-allow-origin` | cors.allowOrigins. Validate exact origins and wildcard behavior with credentials. |
| `cors-allow-credentials` | cors.allowCredentials. Avoid blanket origin access with credentials. |
| `cors-allow-headers`, `cors-allow-methods` | cors.allowHeaders and allowMethods govern the preflight. |
| `cors-expose-headers` | cors.exposeHeaders governs which response headers browser code can read. |
| `cors-max-age` | cors.maxAge uses a duration such as 600s. |
| `auth-type`, `auth-secret`, `auth-secret-type` | SecurityPolicy.basicAuth for basic credentials. Convert the Secret format and review hash support. Delegate other schemes to an identity provider. |
| `auth-realm` | Check the challenge header. Use external auth for custom realm handling. |
| `auth-url`, `auth-method` | SecurityPolicy.extAuth. Adapt the service to Envoy’s HTTP or gRPC authorization contract. |
| `auth-proxy-set-headers`, `auth-response-headers` | Explicitly allowlist headers sent to external auth and returned upstream. Strip spoofable identity fields. |
| `auth-cache-key`, `auth-cache-duration` | Move authorization caching to the auth service. Include tenant identity and revocation behavior. |
| `auth-keepalive`, `auth-keepalive-requests`, `auth-keepalive-share-vars`, `auth-keepalive-timeout` | Review auth backend connection pooling. NGINX connection and variable settings do not transfer directly. |
| `auth-request-redirect`, `auth-signin`, `auth-signin-redirect-param` | Use SecurityPolicy.oidc or an auth service for browser sign-in and return URLs. Validate redirect destinations. |
| `auth-always-set-cookie` | Test Set-Cookie propagation on denial and success in the auth integration. |
| `auth-snippet`, `enable-global-auth`, `satisfy` | Review effective auth policy inheritance and compose access rules explicitly. Preserve deny cases before rollout. |
| `whitelist-source-range`, `denylist-source-range` | SecurityPolicy.authorization with client CIDRs. Configure trusted client IP detection first. |

## Traffic budgets and timeouts

| Annotation suffix | Migration approach and caveat |
|---|---|
| `limit-rps`, `limit-rpm`, `limit-burst-multiplier` | BackendTrafficPolicy.rateLimit.local or global. Choose a client key, window and replica scope. A token bucket differs from NGINX burst handling. |
| `limit-whitelist` | Model a trusted CIDR exception in the rate limit design. Test forwarded IP trust and rule ordering. |
| `limit-connections` | Review downstream connection limits. An upstream circuit breaker does not implement a per-client connection quota. |
| `limit-rate`, `limit-rate-after` | Response bandwidth shaping needs separate design. Request quotas do not throttle bytes per second. |
| `proxy-body-size` | BackendTrafficPolicy.requestBuffer.limit. Convert 64k to 64Ki. Test 65,536 and 65,537 bytes and review memory costs. |
| `client-body-buffer-size`, `proxy-request-buffering` | Review requestBuffer and streaming. A memory or disk buffering threshold differs from an acceptance limit. |
| `proxy-buffering`, `proxy-buffer-size`, `proxy-buffers-number`, `proxy-max-temp-file-size` | Review response flow control, header limits and streaming. No direct NGINX response buffer or temporary file layout. |
| `proxy-connect-timeout` | BackendTrafficPolicy.timeout.tcp.connectTimeout. Test connection establishment separately from first byte. |
| `proxy-read-timeout`, `proxy-send-timeout` | Compare idle gaps with HTTPRoute timeouts.request and backendRequest. A total deadline differs from a gap between reads or writes. |
| `proxy-next-upstream`, `proxy-next-upstream-timeout`, `proxy-next-upstream-tries` | BackendTrafficPolicy.retry with an overall deadline. Verify retry conditions, attempt counting and duplicate POST risk. |

## Cookies and upstream selection

| Annotation suffix | Migration approach and caveat |
|---|---|
| `affinity`, `session-cookie-name` | BackendTrafficPolicy.loadBalancer.consistentHash.cookie.name with Cookie hashing. Compare replica identity on replay. |
| `session-cookie-max-age`, `session-cookie-expires` | Review cookie.ttl and actual Set-Cookie expiry. Max-Age and Expires can differ. |
| `session-cookie-path`, `session-cookie-domain`, `session-cookie-samesite`, `session-cookie-secure` | Review cookie.attributes and browser acceptance. Check scope, TLS and SameSite with a real browser. |
| `session-cookie-conditional-samesite-none` | Browser-dependent attributes require application or extension logic. |
| `session-cookie-change-on-failure`, `affinity-mode`, `affinity-canary-behavior` | Test failure, endpoint churn and canary stickiness. Hashing may rebalance different users. |
| `proxy-cookie-domain`, `proxy-cookie-path` | Change upstream Set-Cookie attributes in the app or a cookie-aware extension. Affinity settings only affect the proxy’s own cookie. |
| `load-balance` | BackendTrafficPolicy.loadBalancer. Compare RoundRobin, LeastRequest and consistent hashing with real traffic. |
| `upstream-hash-by` | Select a supported consistentHash key such as a header, source IP or cookie. Replace NGINX variable expressions explicitly. |
| `upstream-hash-by-subset`, `upstream-hash-by-subset-size` | Revisit subset selection and remapping. Hash table size is a different setting. |
| `service-upstream` | Verify endpoint discovery, Service routing and failover. Referencing a Service does not guarantee traffic traverses its ClusterIP. |

## Routing and HTTP behavior

| Annotation suffix | Migration approach and caveat |
|---|---|
| `rewrite-target`, `use-regex` | HTTPRoute URLRewrite for full paths and prefixes. Review HTTPRouteFilter for regex rewrites. Check capture groups and case sensitivity. |
| `app-root` | Match the exact root path and use RequestRedirect to the application entry path. |
| `ssl-redirect`, `force-ssl-redirect` | Create an HTTP listener and RequestRedirect to HTTPS. Check POST preservation and TLS termination. |
| `preserve-trailing-slash` | Test redirect Location separately from upstream URL rewriting. Use explicit path rules where required. |
| `permanent-redirect`, `permanent-redirect-code`, `temporal-redirect`, `temporal-redirect-code` | Use HTTPRoute RequestRedirect. Verify supported response codes in the installed CRDs and replay POSTs. |
| `from-to-www-redirect`, `server-alias` | Declare hostnames and certificate coverage. Redirect the alias explicitly if the browser URL should change. |
| `proxy-redirect-from`, `proxy-redirect-to` | Rewrite dynamic upstream Location or Refresh in the application or an extension. A request redirect bypasses the backend. |
| `upstream-vhost` | Use URLRewrite.hostname and check backend TLS SNI separately. |
| `x-forwarded-prefix` | RequestHeaderModifier.set for a fixed trusted prefix. Remove spoofed values. |
| `custom-headers` | ResponseHeaderModifier to set, add or remove named response headers. |
| `connection-proxy-header` | Review protocol upgrades and hop-by-hop handling. Avoid copying Connection across HTTP versions. |
| `backend-protocol`, `proxy-http-version` | Use Service appProtocol where applicable, BackendTLSPolicy for TLS and GRPCRoute for gRPC. Confirm the actual upstream protocol. |
| `http2-push-preload` | Review Link preload behavior at the application. HTTP/2 negotiation alone does not enable server push. |
| `default-backend`, `custom-http-errors` | Use a fallback HTTPRoute for unmatched paths. Review BackendTrafficPolicy.responseOverride for upstream errors. Check gateway-generated errors separately. |
| `canary`, `canary-weight`, `canary-weight-total` | Use weighted backendRefs. In ingress-nginx v1.12.6 totals below 100 still use 100. Convert the effective ratio and sample both proxies. |
| `canary-by-header`, `canary-by-header-value`, `canary-by-header-pattern` | Match headers on a higher priority rule. Check regex support and precedence against weighted traffic. |
| `canary-by-cookie` | Use a carefully scoped Cookie match or app-assigned cohort header. Test multiple cookie orderings and boundaries. |
| `mirror-target` | HTTPRoute RequestMirror with a backend reference. Keep side effects and sensitive data away from shadow systems. |
| `mirror-host`, `mirror-request-body` | Verify shadow authority and body behavior. Redaction or selective replay can require a separate service. |

## TLS, observability and extensions

| Annotation suffix | Migration approach and caveat |
|---|---|
| `auth-tls-secret`, `auth-tls-verify-client` | ClientTrafficPolicy TLS client validation with trusted CA references. Review listener scope and optional certificates. |
| `auth-tls-verify-depth`, `auth-tls-match-cn` | Review chain constraints and authenticated identity authorization. CN matching is not equivalent to SAN validation. |
| `auth-tls-error-page` | TLS rejection may precede HTTP. Test the handshake before designing an error page. |
| `auth-tls-pass-certificate-to-upstream` | Review trusted client certificate forwarding. Sanitize incoming certificate headers and restrict backend access. |
| `proxy-ssl-secret`, `proxy-ssl-verify`, `proxy-ssl-name`, `proxy-ssl-server-name` | BackendTLSPolicy for CA and hostname verification. Configure upstream client identity separately for mutual TLS. Verify SNI and certificate names. |
| `proxy-ssl-verify-depth`, `proxy-ssl-ciphers`, `proxy-ssl-protocols` | Review upstream TLS validation and transport options. Do not substitute listener TLS settings. |
| `ssl-ciphers`, `ssl-prefer-server-ciphers` | Review ClientTrafficPolicy TLS versions and ciphers. Verify negotiated results with representative clients. |
| `ssl-passthrough` | TLS listener with passthrough and TLSRoute where supported. HTTP policies cannot inspect encrypted payloads. |
| `enable-access-log` | EnvoyProxy telemetry access logs. Review scope and avoid logging sensitive headers. |
| `enable-opentelemetry`, `opentelemetry-trust-incoming-span` | Review EnvoyProxy telemetry tracing, exporter, sampling and incoming context trust separately. |
| `enable-rewrite-log` | Inspect original and forwarded paths in access logs and backend traces. |
| `enable-modsecurity`, `enable-owasp-core-rules`, `modsecurity-snippet`, `modsecurity-transaction-id` | Plan a WAF integration and test rule coverage, exclusions and audit correlation. ModSecurity directives cannot be pasted into Envoy. |
| `configuration-snippet`, `server-snippet`, `stream-snippet` | Break directives into individual behaviors. Map each to a route, policy, application or reviewed extension. No general NGINX snippet interpreter. |
