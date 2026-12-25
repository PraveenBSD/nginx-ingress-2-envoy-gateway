# Move one hostname in parallel

1. Inventory the old Ingress paths, class, TLS secret, rewrite rules and defaults inherited from the controller ConfigMap. Capture real client status, Location, content type and upstream target. Mark which APIs depend on encoded slashes or large uploads.
2. Read [ingress.yaml](../manifests/ingress.yaml). Two resources scope the upload limit to /api/reviews/photo. Both use echo.localhost. The application answers /api/store/maintenance.
3. Read [gateway.yaml](../manifests/gateway.yaml). GatewayClass selects the controller. The Gateway owns the HTTPS listener and reuses the certificate. The local EnvoyProxy config requests a ClusterIP. The lab deliberately compares HTTPS only.
4. Read [routes.yaml](../manifests/routes.yaml). HTTPRoutes attach via parentRefs. The limited route is separate because the buffer policy targets an entire route. The fixed route has no backend. The baseline adds X-Lab-Source to make the Envoy path visible.
5. Run `./scripts/apply.sh` then `./scripts/test.sh`. The runner requires a programmed Gateway, accepted routes with resolved references and an accepted policy. Verify the actual responses as well. A valid manifest alone cannot prove matching behavior.
6. Before a real cutover, test certificates, redirects, auth, client IPs, timeouts and traffic volumes with a separate staging address. For strict legacy upload parity add a 1Mi policy on the baseline too. Decide whether to preserve or reject unusual paths before authorization. Check clients that do not follow redirects.
7. Shift traffic gradually at your existing load balancer or weighted DNS. Compare status rates, latency and backend logs. Keep the old endpoint ready. If errors rise, restore its weight, allow DNS caches to expire and investigate before retrying. The lab makes no external traffic changes.

[Next: annotation mapping](annotations.md)
