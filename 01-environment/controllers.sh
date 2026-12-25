#!/usr/bin/env bash
source "$(dirname "$0")/../common.sh"
helm upgrade --install nginx ingress-nginx --repo https://kubernetes.github.io/ingress-nginx \
  --version 4.12.6 -n ingress-nginx --create-namespace --kube-context "$PROFILE" \
  --set controller.service.type=ClusterIP --set controller.admissionWebhooks.enabled=false \
  --set fullnameOverride=ingress-nginx --wait --timeout 8m
helm upgrade --install eg oci://docker.io/envoyproxy/gateway-helm --version v1.6.5 \
  -n envoy-gateway-system --create-namespace --kube-context "$PROFILE" --wait --timeout 8m
