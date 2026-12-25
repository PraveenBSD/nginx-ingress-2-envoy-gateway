# 03 · Translate intent before syntax

These keys use the nginx.ingress.kubernetes.io/ prefix. Start with the live Ingress and controller ConfigMap. Check the scope of every setting when several paths share a hostname.

| Legacy behavior | Gateway approach | Scope and evidence |
|---|---|---|
| proxy-body-size: "64k" | BackendTrafficPolicy requestBuffer.limit: 64Ki | Tested on /upload. Buffers the body in memory. Keep streaming routes separate. |
| proxy-set-headers (controller ConfigMap) | RequestHeaderModifier set | Tested on the Envoy baseline. Overwrites the named header before proxying. |
| A fixed response from an app or a return snippet | HTTPRouteFilter directResponse via ExtensionRef | Tested against the app on /fixed. The extension belongs to Envoy Gateway. |
| use-http2 (controller ConfigMap) | HTTPS listener with ALPN, inspect ClientTrafficPolicy for protocol settings | Both negotiate h2 here. Upstream protocol is a separate choice. |
| ssl-redirect / force-ssl-redirect | HTTP listener plus a RequestRedirect filter selecting https and a status code | Design example only. Check method preservation for POST. |
| rewrite-target | URLRewrite with ReplacePrefixMatch or ReplaceFullPath | Design example only. Prefix replacement requires PathPrefix. Regex captures need a separate review. |
| use-regex | Prefer Exact or PathPrefix, otherwise check RegularExpression support and RE2 syntax | Design example only. Retest case sensitivity and host-wide effects. |
| proxy-read-timeout / proxy-send-timeout | Review HTTPRoute timeouts.request and backendRequest, plus idle timeouts | Design example only. A total deadline cannot reproduce a timeout between reads. |
| backend-protocol | Select appProtocol on the Service port for h2c where supported. Use BackendTLSPolicy for upstream TLS validation. | Design example only. Check the actual backend before enabling h2c. |
| configuration-snippet / server-snippet | Extract each redirect, header change or response into a filter or the application | No portable arbitrary NGINX configuration field. |

## Example: remove a prefix

For a PathPrefix match on /old, this rule fragment sends /old/items to /items. Add it to a dedicated rule and test /old and /old/ separately before migrating a rewrite-target annotation.

```yaml
filters:
  - type: URLRewrite
    urlRewrite:
      path:
        type: ReplacePrefixMatch
        replacePrefixMatch: /
```

[Ingress annotations](https://kubernetes.github.io/ingress-nginx/user-guide/nginx-configuration/annotations/) · [Controller defaults](https://kubernetes.github.io/ingress-nginx/user-guide/nginx-configuration/configmap/) · [Request buffering](https://gateway.envoyproxy.io/v1.6/tasks/traffic/request-buffering/) · [Gateway redirects and rewrites](https://gateway-api.sigs.k8s.io/guides/http-redirect-rewrite/)
