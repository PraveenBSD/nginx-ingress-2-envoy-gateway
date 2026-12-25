#!/usr/bin/env bash
source "$(dirname "$0")/common.sh"
k apply -f manifests/ingress.yaml
k apply -f manifests/gateway.yaml
k apply -f manifests/routes.yaml
k apply -f manifests/slashes.yaml
k wait --for=condition=Programmed gateway/lab --timeout=5m
for route in baseline limited fixed python; do
  for condition in Accepted ResolvedRefs; do
    k wait --for="jsonpath={.status.parents[0].conditions[?(@.type=='$condition')].status}=True" \
      "httproute/$route" --timeout=90s
  done
done
k wait --for="jsonpath={.status.ancestors[0].conditions[?(@.type=='Accepted')].status}=True" \
  backendtrafficpolicy/body-limit --timeout=90s
