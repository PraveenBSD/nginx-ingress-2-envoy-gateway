#!/usr/bin/env bash
set -euo pipefail
ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
cd "$ROOT"
mkdir -p .lab
export KUBECONFIG="$ROOT/.lab/config"
PROFILE=ingress-envoy-lab
k() { kubectl --context "$PROFILE" "$@"; }
