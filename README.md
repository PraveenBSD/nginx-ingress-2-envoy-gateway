# nginx-ingress-2-envoy-gateway

Run the same requests through community ingress-nginx and Envoy Gateway on a single Minikube node. See which requests reach the application, which responses change, and where to set explicit limits before moving traffic.

**Local comparison only.** The legacy controller is retired and these versions are for reproducibility. Use an isolated disposable profile. Do not expose it publicly, use real credentials or install these manifests in a shared cluster. This guide does not target the F5 NGINX controller.

## Start here · Local Jupyter workshop

[Open the guided notebook](Gateway-Lab.ipynb) for a walkthrough of a store API migration. GitHub previews the instructions. Execute cells on your laptop in JupyterLab or VS Code. No hosted lab or dashboard process is required.

**Install first** on Linux or a Linux environment with Docker access

- Git, Bash, Python 3.10+ with pip and venv, OpenSSL and curl with HTTP/2 support.
- [Docker](https://docs.docker.com/engine/install/) running as your regular user, [Minikube](https://minikube.sigs.k8s.io/docs/start/), [kubectl](https://kubernetes.io/docs/tasks/tools/) and [Helm 3](https://helm.sh/docs/v3/intro/install/).
- Reserve 3 CPUs, 4 GB RAM and local ports 18080, 18443 and 19443. Allow internet access for packages, container images and charts. The lab was tested on Linux.

**Clone and launch**

```bash
git clone https://github.com/PraveenBSD/nginx-ingress-2-envoy-gateway.git
cd nginx-ingress-2-envoy-gateway
bash start-notebook.sh
```

The launcher creates an isolated .venv, installs notebook dependencies and opens JupyterLab on loopback. If the browser does not open, use the local URL printed in your terminal. Choose the Python 3 kernel from this environment. Keep that terminal running. To use VS Code instead, run `bash start-notebook.sh --install-only`, open the cloned folder, select .venv/bin/python as the notebook kernel and open Gateway-Lab.ipynb.

**Inside the notebook** review the setup cells and press Shift+Enter to step through them or use Run All. The notebook starts or reuses the ingress-envoy-lab profile, installs controllers, builds the store, provisions TLS and routes, sends real requests, tries five temporary fixes, restores the baseline and runs 97 checks. Do not run another copy at the same time. Setup replaces the certificate and updates deployments in this named profile.

The final cleanup commands are commented out so you can keep experimenting. Stop the lab when finished with `minikube stop -p ingress-envoy-lab`. Stop Jupyter with Ctrl+C. Rerun the launcher to resume. The optional CLI and dashboard below use the same lab.

## Run from the command line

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

## Local dashboard

From the repository root run `python3 dashboard/server.py`, then open [localhost:8787](http://localhost:8787). Stop the foreground server with Ctrl+C. The server only binds to IPv4 loopback. Keep it local to a trusted machine, as it can run the lab scripts. No package install or web build is required.

1. **Setup** shows current resources every five seconds. Run full setup to provision Minikube, install controllers, rotate the temporary certificate, deploy both backends, apply routes and run all tests. You can repeat a step individually. The cluster summary needs the Gateway API CRDs installed.
2. **Compare** sends real HTTPS requests to both proxies via temporary port forwards. Select a preset to run it immediately or enter a relative API path. Try /api/products%2Fmug for the redirect, then switch to POST with 1048577 generated bytes on /api/products/mug/image. For the explicit limit use /api/reviews/photo and compare 65536 with 65537. Generated bodies are capped at 2 MiB. The echo application reports byte counts, not body contents.
3. **Tests** runs the 97 checks and filters failures. The setup and test pages display the latest job output. Wait for one action to finish before starting another. Avoid running the CLI suite at the same time.

Timing is the curl transfer time including TLS, excluding port-forward startup. Compare headers individually. The status summary compares code and raw body, so a different source field counts as a difference. Select JSON for order payloads or generated bytes for upload tests. Only enter sample data.

### Inspect scenario YAML

After sending a request, expand **Ingress YAML** or **HTTPRoute & supporting YAML** under the corresponding response. Use the resource selector to inspect the Service, Gateway, GatewayClass, EnvoyProxy and any route-specific policy or filter. **Copy YAML** copies one document at a time. The source filename appears above each snippet.

These are repository examples selected by hostname and path. They show the relevant rule even for a deliberate mismatch such as /shipping/rates/. They do not include live cluster edits, controller-generated configuration or Secret contents.

## Learn with store API requests

Choose **Cart & checkout → Calculate delivery**. The JSON body sends one mug to POST /api/cart. The response shows ₹350 plus ₹75 shipping. Change quantity to 3 and send again. At ₹1,050 shipping is free. The API treats each request independently and never charges a customer.

Try **Products → Encoded product link**. Compare the first responses, expand Solution YAML, apply the policy and inspect the same link again. Remove it to restore the redirect. See the [solution guide](04-scenarios/README.md#10-reversible-envoy-experiments).

The dashboard selects the local TLS listener automatically. Product, cart and customer requests reach FastAPI. Upload, maintenance, exact shipping path and raw path tests use the diagnostic backend to expose proxy behavior. No DNS configuration is required.
