# nginx-ingress-2-envoy-gateway

Run the same requests through community ingress-nginx and Envoy Gateway on a single Minikube node. See which requests reach the application, which responses change, and where to set explicit limits before moving traffic.

**Local comparison only.** The legacy controller is retired and these versions are for reproducibility. Use an isolated disposable profile. Do not expose it publicly, use real credentials or install these manifests in a shared cluster. This guide does not target the F5 NGINX controller.

## Start here · Local Jupyter workshop

[Open the workshop index](notebooks/00-start-here.ipynb) for a walkthrough of a store API migration. GitHub previews the instructions. Execute cells on your laptop in JupyterLab or VS Code. No hosted lab or dashboard process is required.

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

The launcher creates an isolated .venv, installs notebook dependencies and opens the workshop index in local JupyterLab. If the browser does not open, use the local URL printed in your terminal. Choose the Python 3 kernel from this environment. Keep that terminal running. To use VS Code instead, run `bash start-notebook.sh --install-only`, open the cloned folder, select .venv/bin/python as the notebook kernel and open the index in notebooks/00-start-here.ipynb.

**Inside each phase notebook** review the setup cells and press Shift+Enter to step through them or use Run All. The workshop starts or reuses the ingress-envoy-lab profile, installs controllers, builds the store, provisions TLS and routes, sends real requests, tries five temporary fixes, restores the baseline and runs 97 checks. Do not run another copy at the same time. Setup replaces the certificate and updates deployments in this named profile.

The final cleanup commands are commented out so you can keep experimenting. Stop the lab when finished with `minikube stop -p ingress-envoy-lab`. Stop Jupyter with Ctrl+C. Rerun the launcher to resume.

## Notebook exercises

| Phase | Exercise |
|---|---|
| [01](notebooks/01-minikube/01-start-minikube.ipynb) | Prepare your laptop and start Minikube |
| [02](notebooks/02-controllers/02-deploy-the-store.ipynb) | Install controllers and deploy the store |
| [03](notebooks/03-migration/03-ingress-to-httproute.ipynb) | Map Ingress to Gateway API |
| [04](notebooks/04-store-api/04-products-and-carts.ipynb) | Check product and cart behavior |
| [05](notebooks/05-redirects/05-trace-redirects.ipynb) | Trace redirects and URL changes |
| [06](notebooks/06-protocols-and-limits/06-protocols-and-limits.ipynb) | Test HTTP versions, uploads and fixed responses |
| [07](notebooks/07-solutions/07-test-compatibility-fixes.ipynb) | Apply and undo five compatibility changes |
| [08](notebooks/08-verification/08-verify-and-clean-up.ipynb) | Verify the baseline and finish |

Open the numbered folders under `notebooks/` in order. Each contains one notebook with its own imports, exercises, checkpoint and navigation links. Run All executes the current phase. The notebooks share the Minikube cluster, so you can close each kernel when you finish.

## Further reading

[Environment](docs/environment.md) · [Migration](docs/migration.md) · [Annotation equivalents](docs/annotations.md) · [Scenario results](docs/scenarios.md) · [Optional CLI and dashboard](docs/tools.md)
