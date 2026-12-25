#!/usr/bin/env bash
source "$(dirname "$0")/forward.sh"
forward default echo 18080:80
python3 scripts/compare.py | tee .lab/results.txt
