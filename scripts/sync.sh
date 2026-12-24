#!/usr/bin/env bash
# Copy code and docs from a local checkout to a server (data, .env and builds stay on the server).
# Usage: scripts/sync.sh user@host:path/to/internet-headwaters/     (or set SYNC_DEST)
set -euo pipefail
DEST="${1:-${SYNC_DEST:-}}"
if [ -z "$DEST" ]; then
  echo "usage: scripts/sync.sh user@host:path/   (or set SYNC_DEST)" >&2
  exit 2
fi
SRC="$(cd "$(dirname "$0")/.." && pwd)/"
rsync -a --exclude data/ --exclude .env --exclude .venv/ --exclude node_modules/ \
  --exclude frontend/dist/ --exclude frontend/test-results/ --exclude __pycache__/ --exclude .git/ \
  --exclude .pytest_cache/ "$SRC" "$DEST"
echo "synced to $DEST"
