#!/usr/bin/env bash
# Push the local edit mirror to workstation (code and docs only; data and .env stay on workstation).
set -euo pipefail
SRC="$(cd "$(dirname "$0")/.." && pwd)/"
rsync -a --exclude data/ --exclude .env --exclude .venv/ --exclude node_modules/ \
  --exclude frontend/dist/ --exclude __pycache__/ --exclude .git/ --exclude .pytest_cache/ \
  "$SRC" workstation:research/internet-headwaters/
echo "synced to workstation:~/research/internet-headwaters"
