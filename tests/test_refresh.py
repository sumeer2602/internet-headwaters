"""End to end test of the weekly refresh on a copy of the raw data (about 4 minutes).

Runs python -m headwaters.refresh in a subprocess with HEADWATERS_DATA pointing at a temp folder.
Skipped when no raw data is on disk (for example on a laptop with only a snapshot).
"""
import bz2
import json
import os
import shutil
import sqlite3
import subprocess
import sys
from pathlib import Path

import pytest

from headwaters.config import RAW, ROOT

pytestmark = pytest.mark.skipif(not (RAW / "caida_rel2").exists(), reason="no raw data on disk")


@pytest.fixture(scope="module")
def data(tmp_path_factory):
    d = tmp_path_factory.mktemp("hwdata")
    shutil.copytree(RAW, d / "raw")
    (d / "snapshots").mkdir()
    return d


def refresh(data: Path, *args, **env):
    e = dict(os.environ, HEADWATERS_DATA=str(data), **env)
    e.pop("PYTHONPATH", None)
    r = subprocess.run([sys.executable, "-m", "headwaters.refresh", "--no-fetch", "--no-wait", *args],
                       cwd=ROOT, env=e, capture_output=True, text=True, timeout=900)
    status = json.loads((data / "refresh-status.json").read_text())
    return r.returncode, status, r.stdout + r.stderr


def snaps(data):
    return sorted(p.stem for p in (data / "snapshots").glob("*.sqlite"))


def test_1_first_build_goes_live(data):
    code, st, out = refresh(data)
    assert code == 0, out
    assert st["result"] == "updated" and st["ok"]
    assert st["validation"]["problems"] == 0 and st["validation"]["countries"] > 200
    assert snaps(data) == [st["snapshot"]]
    db = sqlite3.connect(data / "snapshots" / f"{st['snapshot']}.sqlite")
    meta = dict(db.execute("SELECT key, value FROM meta"))
    assert meta["snapshot"] == st["snapshot"] and len(meta["caida_date"]) == 8
    assert not list((data / "staging").glob("*.sqlite"))


def test_2_nothing_new_means_no_build(data):
    before = snaps(data)
    code, st, out = refresh(data)
    assert code == 0 and st["result"] == "unchanged", out
    assert snaps(data) == before


def test_3_forced_rebuild_on_the_same_day_gets_a_suffix_and_compares(data):
    first = snaps(data)[-1]
    code, st, out = refresh(data, "--force")
    assert code == 0 and st["result"] == "updated", out
    assert st["snapshot"] == first + "a"
    assert st["validation"]["link_change"] == 0
    assert snaps(data) == [first, first + "a"]


def test_4_a_broken_download_is_rejected_and_the_live_snapshot_stays(data):
    live_before = snaps(data)
    src = sorted((data / "raw" / "caida_rel2").iterdir())[-1]
    f = next(src.iterdir())
    bad_dir = data / "raw" / "caida_rel2" / "29991231"
    bad_dir.mkdir()
    with bz2.open(f, "rt") as fin, bz2.open(bad_dir / "29991231.as-rel2.txt.bz2", "wt") as fout:
        for i, line in enumerate(fin):
            if i > 20000:
                break
            fout.write(line)
    try:
        code, st, out = refresh(data)
        assert code == 1, out
        assert st["result"] == "rejected" and not st["ok"]
        assert any("links" in p for p in st["validation"]["problem_list"])
        assert snaps(data) == live_before
        assert list((data / "rejected").glob("*.sqlite"))
    finally:
        shutil.rmtree(bad_dir)


def test_5_prune_keeps_the_newest(data):
    code, st, out = refresh(data, "--force", HEADWATERS_KEEP_SNAPSHOTS="2")
    assert code == 0, out
    assert len(snaps(data)) == 2 and snaps(data)[-1] == st["snapshot"]
    assert st["pruned"]["snapshots"]
    log = (data / "refresh.log").read_text().splitlines()
    assert len(log) == 5 and "result=rejected" in log[3]


def test_6_a_second_run_waits_for_the_lock(data):
    import fcntl
    with open(data / "refresh.lock", "w") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        e = dict(os.environ, HEADWATERS_DATA=str(data))
        e.pop("PYTHONPATH", None)
        r = subprocess.run([sys.executable, "-m", "headwaters.refresh", "--no-fetch", "--no-wait"],
                           cwd=ROOT, env=e, capture_output=True, text=True, timeout=60)
    assert r.returncode == 0 and "another refresh is running" in r.stdout
