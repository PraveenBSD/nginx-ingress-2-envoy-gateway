#!/usr/bin/env bash
source "$(dirname "$0")/common.sh"
k apply -f manifests/ingress.yaml
k apply -f manifests/gateway.yaml
k apply -f manifests/routes.yaml
k apply -f manifests/slashes.yaml
bash scripts/wait-routes.sh
