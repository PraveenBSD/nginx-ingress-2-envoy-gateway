#!/usr/bin/env bash
source "$(dirname "$0")/common.sh"
openssl req -x509 -newkey rsa:2048 -nodes -days 7 -subj /CN=echo.localhost \
  -addext subjectAltName=DNS:echo.localhost,DNS:localhost -keyout .lab/key.pem -out .lab/cert.pem 2>.lab/openssl.log
k create secret tls lab-tls --cert=.lab/cert.pem --key=.lab/key.pem --dry-run=client -o yaml | k apply -f -
k create configmap echo --from-file=services/echo.py --dry-run=client -o yaml | k apply -f -
k apply -f manifests/service.yaml
k rollout restart deployment/echo
k rollout status deployment/echo --timeout=4m
minikube -p "$PROFILE" image build -t slash-demo:v1 services/store
k apply -f manifests/python.yaml
k rollout restart deployment/slash-demo
k rollout status deployment/slash-demo --timeout=4m
