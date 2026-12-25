#!/usr/bin/env bash
source "$(dirname "$0")/common.sh"
k apply -f manifests/policy-store.yaml
k rollout status deployment/policy-store --timeout=3m
