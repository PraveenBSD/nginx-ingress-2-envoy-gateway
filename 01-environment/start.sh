#!/usr/bin/env bash
source "$(dirname "$0")/../common.sh"
if minikube status -p "$PROFILE" >/dev/null 2>&1 && k get nodes >/dev/null 2>&1; then
  echo "Reusing running $PROFILE"
  exit 0
fi
minikube start -p "$PROFILE" --driver=docker --cpus=3 --memory=4000 --kubernetes-version=v1.30.0
