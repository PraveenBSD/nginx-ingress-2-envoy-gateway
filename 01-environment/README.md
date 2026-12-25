# 01 · Build the baseline

Run these commands from the repository root, in order, or use the top-level runner for all phases.

```bash
./01-environment/start.sh
./01-environment/controllers.sh
./01-environment/backend.sh
export KUBECONFIG="$PWD/.lab/config"
kubectl get endpoints echo
kubectl port-forward service/echo 18080:80
```

In a second terminal, run `curl 'http://127.0.0.1:18080/api?x=1'`. Expect a JSON target of /api?x=1, HTTP/1.1, zero body bytes and a null source. Stop the forward with Ctrl+C before running the suite.

The echo app records the request line before URL decoding. It only handles GET and known-length POST bodies. Do not use it to draw conclusions about chunked uploads, streaming or gRPC. The TLS frontends use echo.localhost via curl --resolve, so DNS and /etc/hosts stay untouched. ClusterIP services keep the demo off external load balancers.

Tested with Minikube 1.33.1, Kubernetes 1.30.0, Helm 3.18.4, ingress-nginx chart 4.12.6 (controller 1.12.6), Envoy Gateway 1.6.5 (Envoy 1.36.5) and curl 8.18.0. The lab disables the legacy admission webhook and leaves snippets disabled. Keep the generated .lab directory private.
