#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
for tool in minikube docker kubectl helm openssl curl python3; do
  command -v "$tool" >/dev/null || { echo "Missing $tool"; exit 1; }
done
curl -V | grep -qw HTTP2 || { echo 'Install curl with HTTP/2 support'; exit 1; }
bash 01-environment/start.sh
bash 01-environment/controllers.sh
bash 01-environment/backend.sh
bash 02-migration/apply.sh
bash 04-scenarios/test.sh
