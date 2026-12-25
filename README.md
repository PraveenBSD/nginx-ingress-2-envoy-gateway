# nginx-ingress-2-envoy-gateway

Run the same requests through community ingress-nginx and Envoy Gateway on a single Minikube node. See which requests reach the application, which responses change, and where to set explicit limits before moving traffic.

**Local comparison only.** The legacy controller is retired and these versions are for reproducibility. Use an isolated disposable profile. Do not expose it publicly, use real credentials or install these manifests in a shared cluster. This guide does not target the F5 NGINX controller.

## Run it

On Linux with Docker running, install Minikube, kubectl, Helm 3, Bash, Python 3.9+, OpenSSL and curl with HTTP/2. Reserve 3 CPUs, 4 GB RAM, outbound registry access and localhost ports 18080, 18443 and 19443. The first run downloads several images.

```bash
./run.sh
# After setup, replay only the requests
./04-scenarios/test.sh
```

A nonzero exit means setup failed or a response differed from the recorded contract. Read the first FAIL line in the terminal or .lab/results.txt. Each assertion checks one real request. All checks use a dedicated kubeconfig in .lab and a seven-day self-signed certificate. Running the full script rotates the certificate. The port forwards close automatically.

| Phase | What to do |
|---|---|
| [01 · Test environment](01-environment/) | Start the cluster and inspect the echo Service |
| [02 · Migration](02-migration/) | Compare Ingress, Gateway and HTTPRoute resources and plan cutover |
| [03 · Annotation equivalents](03-annotations/) | Decide what belongs in a route, a policy or the app |
| [04 · Scenarios](04-scenarios/) | Read observed differences and replay checks |

## Inspect and clean up

```bash
export KUBECONFIG="$PWD/.lab/config"
kubectl get ingress,gateway,httproute,backendtrafficpolicy
kubectl describe gateway lab
kubectl get pods -A
kubectl logs deployment/echo --tail=20
# Release CPU and RAM. Run ./run.sh to resume.
minikube stop -p ingress-envoy-lab
# Optional permanent cleanup of this lab only
minikube delete -p ingress-envoy-lab
```

If Helm times out, inspect pod events with `kubectl get events -A --sort-by=.lastTimestamp`. For a port conflict, stop the conflicting listener or change the ports in both test.sh and compare.py. If a route fails, check Accepted and ResolvedRefs on the HTTPRoute before changing DNS.

[Ingress retirement](https://kubernetes.io/blog/2025/11/11/ingress-nginx-retirement/) · [Envoy Gateway compatibility](https://gateway.envoyproxy.io/news/releases/matrix/)
