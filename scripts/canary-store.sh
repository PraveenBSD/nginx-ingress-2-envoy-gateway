#!/usr/bin/env bash
source "$(dirname "$0")/common.sh"
k apply -f manifests/canary-store.yaml
for version in stable preview; do
  k rollout status deployment/catalog-$version --timeout=3m
done
