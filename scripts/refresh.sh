#!/usr/bin/env bash
# Monthly refresh: download new raw data, build a new snapshot, restart the service.
# Old raw files and snapshots are kept. Logs to data/refresh.log.
set -uo pipefail
export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"   # so systemctl --user works from cron
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
# The unit is named after the folder (internet-headwaters after the rename, as-topology before it).
SERVICE="$(basename "$ROOT")"
mkdir -p data
{
  echo "=== refresh $(date -u +%Y-%m-%dT%H:%M:%SZ)"
  .venv/bin/python -m headwaters.fetch || echo "some fetches failed; building with what is on disk"
  .venv/bin/python -m headwaters.build && systemctl --user restart "$SERVICE" && echo "restarted $SERVICE"
} >> data/refresh.log 2>&1
