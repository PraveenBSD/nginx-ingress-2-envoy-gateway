#!/usr/bin/env bash
# Launch Jupyter locally. The notebook itself provisions the Kubernetes lab.
set -euo pipefail
cd "$(dirname "$0")"
python3 -c 'import sys; sys.exit(sys.version_info < (3, 10))' || {
  echo "Install Python 3.10 or newer, including venv and pip." >&2
  exit 1
}
if [[ ! -x .venv/bin/python ]]; then
  python3 -m venv .venv || python3 -m venv --without-pip .venv
fi
if .venv/bin/python -m pip --version >/dev/null 2>&1; then
  .venv/bin/python -m pip install -r requirements-notebook.txt
elif python3 -m pip --help 2>/dev/null | grep -q -- '--python'; then
  python3 -m pip --python .venv/bin/python install -r requirements-notebook.txt
else
  echo "Install the venv and pip packages for your Python version and recreate .venv." >&2
  exit 1
fi
export PATH="$PWD/.venv/bin:$PATH"
if [[ ${1:-} == --install-only ]]; then
  python -m jupyterlab --version
  exit 0
fi
exec python -m jupyterlab --ip=127.0.0.1 notebooks/00-start-here.ipynb
