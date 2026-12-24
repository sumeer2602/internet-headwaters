"""Paths and settings. Everything is relative to the repo root unless overridden by env."""
import os
from pathlib import Path

ROOT = Path(os.environ.get("HEADWATERS_ROOT", Path(__file__).resolve().parent.parent))
DATA = Path(os.environ.get("HEADWATERS_DATA", ROOT / "data"))
RAW = DATA / "raw"
SNAPSHOTS = DATA / "snapshots"


def load_env(path: Path = ROOT / ".env") -> None:
    """Load KEY=VALUE lines from .env into os.environ without overriding existing values."""
    if not path.exists():
        return
    for line in path.read_text().splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, val = line.split("=", 1)
        os.environ.setdefault(key.strip(), val.strip().strip('"').strip("'"))


load_env()
