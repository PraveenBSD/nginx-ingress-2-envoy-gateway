#!/usr/bin/env bash
source "$(dirname "$0")/common.sh"
accepted="jsonpath={.status.parents[0].conditions[?(@.type=='Accepted')].status}=True"
k wait --for="$accepted" "httproute/$1" --timeout=45s
if [[ -n ${2:-} ]]; then
  k wait --for="${accepted/parents/ancestors}" "$2/$1" --timeout=45s
fi
# Allow both proxies to load changes after the control plane reports acceptance.
sleep 10
if [[ $1 == shop-cookie ]]; then
  # An accepted policy can precede the proxy's actual cookie configuration.
  source scripts/forward.sh
  for attempt in {1..35}; do
    headers=$(curl -sS --max-time 4 --noproxy '*' --cacert .lab/cert.pem \
      --resolve echo.localhost:19443:127.0.0.1 -H 'Host: echo.localhost' \
      -D - -o /dev/null https://echo.localhost:19443/api/cart/session) || true
    if grep -qi '^set-cookie: SHOP=' <<< "$headers"; then
      echo 'Envoy is issuing the SHOP cookie.'
      exit 0
    fi
    sleep 1
  done
  echo 'Cookie configuration not ready. Inspect shop-cookie and retry.' >&2
  exit 1
fi
