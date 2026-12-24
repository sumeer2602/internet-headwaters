#!/usr/bin/env bash
# Weekly refresh, meant for cron (the reference instance runs it Mondays at 06:30). The logic lives in headwaters/refresh.py:
# fetch, build into data/staging, validate, put live with a hot swap, prune, write data/refresh-status.json.
# Output of the last run: data/refresh-run.log (all runs: data/refresh-history.log). One line per run: data/refresh.log.
set -uo pipefail
export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"   # so systemctl --user works from cron
unset PYTHONPATH
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
mkdir -p data
# The unit is named after the folder (internet-headwaters after the rename, as-topology before it).
export HEADWATERS_SERVICE="${HEADWATERS_SERVICE:-$(basename "$ROOT")}"
nice -n 10 .venv/bin/python -m headwaters.refresh "$@" > data/refresh-run.log 2>&1
code=$?
cat data/refresh-run.log >> data/refresh-history.log
exit $code
