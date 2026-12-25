#!/usr/bin/env bash
source "$(dirname "$0")/../common.sh"
k -n envoy-gateway-system wait --for=condition=Ready pod \
  -l gateway.envoyproxy.io/owning-gateway-name=lab --timeout=4m
proxy=$(k -n envoy-gateway-system get services \
  -l gateway.envoyproxy.io/owning-gateway-name=lab -o jsonpath='{.items[0].metadata.name}')
pids=()
cleanup() {
  for pid in "${pids[@]}"; do kill "$pid" 2>/dev/null || true; done
}
trap cleanup EXIT
forward() {
  local namespace=$1 service=$2 ports=$3 log=".lab/$2.log"
  kubectl --context "$PROFILE" -n "$namespace" port-forward --address 127.0.0.1 \
    "service/$service" "$ports" >"$log" 2>&1 &
  pids+=("$!")
  for i in {1..50}; do
    grep -q 'Forwarding from' "$log" && return
    sleep .2
  done
  cat "$log" >&2
  exit 1
}
forward default echo 18080:80
forward ingress-nginx ingress-nginx-controller 18443:443
forward envoy-gateway-system "$proxy" 19443:443
python3 04-scenarios/compare.py | tee .lab/results.txt
