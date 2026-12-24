"""Weekly refresh: fetch new data, build a snapshot, check it, put it live, prune old files.

    python -m headwaters.refresh              # what the weekly cron runs (scripts/refresh.sh)
    python -m headwaters.refresh --force      # build even if no source changed
    python -m headwaters.refresh --no-fetch   # rebuild from what is on disk

Steps
 1. Fetch every source. A failed source is logged; the build uses its last good file.
 2. Stop here if every source file is the same as in the live snapshot (nothing to do).
 3. Build into data/staging/ (invisible to the app).
 4. Validate (headwaters.checks): every country in both modes, floors, and the change since the
    live snapshot. A snapshot that fails goes to data/rejected/ and the live one stays.
 5. Move it into data/snapshots/. The running app notices within a minute, precomputes the
    default views and swaps with no restart. Wait for /api/health to report it; restart the
    service only if it does not.
 6. Prune: keep the newest KEEP_SNAPSHOTS snapshots and, per source, the newest KEEP_RAW raw
    folders plus any folder a kept snapshot was built from.
 7. Write data/refresh-status.json (read by monitoring) and one line to data/refresh.log.
Exit codes: 0 ok or nothing to do, 1 validation failed, 2 build or swap failed.
"""
from __future__ import annotations

import argparse
import fcntl
import json
import os
import shutil
import sqlite3
import subprocess
import sys
import time
import traceback
import urllib.request
from pathlib import Path

from . import fetch as fetch_mod
from .build import build
from .checks import validate
from .config import DATA, RAW, ROOT, SNAPSHOTS
from .country import Snapshot, available_snapshots

KEEP_SNAPSHOTS = int(os.environ.get("HEADWATERS_KEEP_SNAPSHOTS", "6"))
KEEP_RAW = int(os.environ.get("HEADWATERS_KEEP_RAW", "6"))
HEALTH_URL = os.environ.get("HEADWATERS_HEALTH_URL", "http://127.0.0.1:8100/api/health")
SERVICE = os.environ.get("HEADWATERS_SERVICE", ROOT.name)
STAGING = DATA / "staging"
REJECTED = DATA / "rejected"
STATUS = DATA / "refresh-status.json"
LOG = DATA / "refresh.log"
BUILD_SOURCES = ("caida_rel2", "caida_ppdc", "caida_as2org", "pfx2as", "ipinfo_lite", "ipinfo_asn",
                 "peeringdb_net", "peeringdb_netixlan", "asdb", "state_owned", "apnic_aspop")


def now() -> str:
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())


def say(msg: str) -> None:
    print(f"[{now()}] {msg}", flush=True)


def snapshot_sources(path: Path) -> dict:
    db = sqlite3.connect(path)
    try:
        row = db.execute("SELECT value FROM meta WHERE key='sources'").fetchone()
        return json.loads(row[0]) if row else {}
    finally:
        db.close()


def on_disk_sources() -> dict:
    out = {}
    for s in BUILD_SOURCES:
        p = fetch_mod.latest_on_disk(s)
        out[s] = str(p.relative_to(RAW)) if p else None
    return out


def next_name(live: list[str]) -> str:
    base = time.strftime("%Y%m%d", time.gmtime())
    name, i = base, 0
    while name in live or (STAGING / f"{name}.sqlite").exists():
        i += 1
        name = f"{base}{chr(ord('a') + i - 1)}"      # second build on the same day: 20261228a
    return name


def fetch_all() -> dict:
    result = {}
    for s in fetch_mod.SOURCES:
        before = fetch_mod.latest_on_disk(s)
        try:
            p = fetch_mod.fetch(s)
            result[s] = {"status": "new" if p != before else "same", "file": str(p.relative_to(RAW))}
        except Exception as exc:  # noqa: BLE001
            result[s] = {"status": "failed", "error": str(exc)[:300],
                         "file": str(before.relative_to(RAW)) if before else None}
            say(f"fetch {s} failed: {exc}")
    return result


def wait_for_live(name: str, timeout: float = 240) -> bool:
    end = time.time() + timeout
    while time.time() < end:
        try:
            with urllib.request.urlopen(HEALTH_URL, timeout=10) as r:
                if json.load(r).get("snapshot") == name:
                    return True
        except Exception:  # noqa: BLE001  (the app may be busy warming)
            pass
        time.sleep(10)
    return False


def restart_service() -> None:
    env = dict(os.environ, XDG_RUNTIME_DIR=os.environ.get("XDG_RUNTIME_DIR", f"/run/user/{os.getuid()}"))
    subprocess.run(["systemctl", "--user", "restart", SERVICE], check=False, env=env)


def prune(keep_snapshots: int = KEEP_SNAPSHOTS, keep_raw: int = KEEP_RAW) -> dict:
    removed = {"snapshots": [], "raw": [], "staging": []}
    names = available_snapshots()
    for n in names[:-keep_snapshots] if len(names) > keep_snapshots else []:
        (SNAPSHOTS / f"{n}.sqlite").unlink(missing_ok=True)
        removed["snapshots"].append(n)
    kept = available_snapshots()
    needed: set[str] = set()
    for n in kept:
        for rel in snapshot_sources(SNAPSHOTS / f"{n}.sqlite").values():
            if rel:
                needed.add(str(Path(rel).parent))          # <source>/<date>
    for src in sorted(p for p in RAW.iterdir() if p.is_dir()) if RAW.exists() else []:
        dates = sorted(d for d in src.iterdir() if d.is_dir())
        for d in dates[:-keep_raw] if len(dates) > keep_raw else []:
            if f"{src.name}/{d.name}" not in needed:
                shutil.rmtree(d)
                removed["raw"].append(f"{src.name}/{d.name}")
    for folder in (STAGING, REJECTED):
        olds = sorted(folder.glob("*.sqlite")) if folder.exists() else []
        for f in olds[:-2] if len(olds) > 2 else []:
            f.unlink()
            removed["staging"].append(f.name)
    return removed


def run(force: bool = False, do_fetch: bool = True, wait: bool = True) -> int:
    status: dict = {"started": now(), "ok": False, "result": None}
    code = 2
    try:
        status["fetch"] = fetch_all() if do_fetch else {}
        status["fetch_failed"] = [s for s, r in status["fetch"].items() if r["status"] == "failed"]
        live = available_snapshots()
        status["previous"] = live[-1] if live else None
        disk = on_disk_sources()
        if live and not force and snapshot_sources(SNAPSHOTS / f"{live[-1]}.sqlite") == disk:
            say(f"no source changed since {live[-1]}; nothing to build")
            status.update(ok=True, result="unchanged", snapshot=live[-1])
            status["pruned"] = prune()
            return 0

        STAGING.mkdir(parents=True, exist_ok=True)
        name = next_name(live)
        say(f"building {name}")
        t0 = time.time()
        path = build(None, STAGING, name)
        status["build_seconds"] = round(time.time() - t0, 1)

        say("validating")
        cand = Snapshot.load(name, root=STAGING)
        prev = Snapshot.load(live[-1]) if live else None
        problems, summary = validate(cand, prev)
        del cand, prev
        status["validation"] = {**{k: v for k, v in summary.items() if k != "sources"}, "problem_list": problems[:30]}
        if problems:
            REJECTED.mkdir(parents=True, exist_ok=True)
            shutil.move(str(path), REJECTED / path.name)
            say(f"rejected {name}: {len(problems)} problems, first: {problems[0]}")
            status.update(result="rejected", snapshot=status["previous"])
            code = 1
            return code

        os.replace(path, SNAPSHOTS / path.name)
        say(f"{name} is in place; waiting for the app to swap")
        status["snapshot"] = name
        if wait:
            if wait_for_live(name):
                status["swap"] = "hot"
            else:
                say("app did not swap by itself; restarting the service")
                restart_service()
                status["swap"] = "restart" if wait_for_live(name, timeout=180) else "failed"
            if status["swap"] == "failed":
                status["result"] = "swap_failed"
                return 2
        else:
            status["swap"] = "skipped"
        status["pruned"] = prune()
        status.update(ok=True, result="updated")
        code = 0
        return code
    except Exception as exc:  # noqa: BLE001
        status["error"] = f"{type(exc).__name__}: {exc}"
        status["traceback"] = traceback.format_exc()[-2000:]
        say(f"refresh failed: {status['error']}")
        status["result"] = "error"
        return 2
    finally:
        status["finished"] = now()
        if status.get("fetch_failed") and status["ok"]:
            status["warning"] = f"fetch failed for {status['fetch_failed']}; used older files"
        DATA.mkdir(parents=True, exist_ok=True)
        tmp = STATUS.with_suffix(".tmp")
        tmp.write_text(json.dumps(status, indent=2))
        tmp.replace(STATUS)
        with LOG.open("a") as f:
            f.write(f"{status['finished']} result={status['result']} snapshot={status.get('snapshot')} "
                    f"fetch_failed={status.get('fetch_failed', [])} swap={status.get('swap', '-')}\n")


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--force", action="store_true", help="build even if no source changed")
    ap.add_argument("--no-fetch", action="store_true", help="skip downloads, build from disk")
    ap.add_argument("--no-wait", action="store_true", help="do not wait for the app to swap")
    args = ap.parse_args(argv)
    DATA.mkdir(parents=True, exist_ok=True)
    with open(DATA / "refresh.lock", "w") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            say("another refresh is running")
            return 0
        return run(force=args.force, do_fetch=not args.no_fetch, wait=not args.no_wait)


if __name__ == "__main__":
    sys.exit(main())
