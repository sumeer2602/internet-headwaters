"""Download raw datasets into data/raw/<source>/<date>/<file>.

Files are dated and never overwritten, so any snapshot can be rebuilt later.

Usage:
    python -m headwaters.fetch                 # fetch latest of every source
    python -m headwaters.fetch caida_rel2 asdb # fetch only some sources
    python -m headwaters.fetch --list          # show what is on disk
"""
from __future__ import annotations

import argparse
import datetime as dt
import os
import re
import sys
from pathlib import Path

import requests

from .config import RAW

CAIDA = "https://publicdata.caida.org/datasets"
UA = {"User-Agent": "internet-headwaters research tool (UBC)"}
TIMEOUT = 120


def _today() -> str:
    return dt.datetime.now(dt.timezone.utc).strftime("%Y%m%d")


def _latest_in_listing(url: str, pattern: str) -> str:
    """Return the lexically latest file name matching pattern in an HTML directory listing."""
    resp = requests.get(url, headers=UA, timeout=TIMEOUT)
    resp.raise_for_status()
    names = sorted(set(re.findall(pattern, resp.text)))
    if not names:
        raise RuntimeError(f"no file matching {pattern} at {url}")
    return names[-1]


# Each resolver returns (url, date, filename).
def _caida_rel2():
    base = f"{CAIDA}/as-relationships/serial-2/"
    name = _latest_in_listing(base, r"\d{8}\.as-rel2\.txt\.bz2")
    return base + name, name[:8], name


def _caida_ppdc():
    base = f"{CAIDA}/as-relationships/serial-1/"
    name = _latest_in_listing(base, r"\d{8}\.ppdc-ases\.txt\.bz2")
    return base + name, name[:8], name


def _caida_as2org():
    base = f"{CAIDA}/as-organizations/"
    name = _latest_in_listing(base, r"\d{8}\.as-org2info\.txt\.gz")
    return base + name, name[:8], name


def _pfx2as():
    now = dt.datetime.now(dt.timezone.utc)
    # Try this month, then last month (early in a month the folder may be empty).
    for months_back in (0, 1):
        y, m = now.year, now.month - months_back
        if m == 0:
            y, m = y - 1, 12
        base = f"{CAIDA}/routing/routeviews-prefix2as/{y}/{m:02d}/"
        try:
            name = _latest_in_listing(base, r"routeviews-rv2-\d{8}-\d{4}\.pfx2as\.gz")
            return base + name, name[15:23], name
        except Exception:  # noqa: BLE001
            continue
    raise RuntimeError("no pfx2as file found for this or last month")


def _ipinfo(kind: str):
    token = os.environ.get("IPINFO_TOKEN")
    if not token:
        raise RuntimeError("IPINFO_TOKEN missing; put it in .env")
    return f"https://ipinfo.io/data/{kind}.csv.gz?token={token}", _today(), f"{kind}.csv.gz"


def _peeringdb(obj: str, fields: str):
    return (f"https://www.peeringdb.com/api/{obj}?depth=0&fields={fields}", _today(), f"{obj}.json")


def _asdb():
    # Public historical snapshots; the "current" download needs an account.
    name = "2026-03_categorized_ases.csv"
    return f"https://asdb.stanford.edu/static-website/data/{name}", name[:7].replace("-", "") + "01", name


def _state_owned():
    base = "https://raw.githubusercontent.com/estcarisimo/state-owned-ases/main/data/exports/state-owned-ases/"
    return base + "state_owned_ases.csv", "20201101", "state_owned_ases.csv"


def _apnic_aspop():
    return "https://stats.labs.apnic.net/cgi-bin/aspop?f=j", _today(), "aspop.json"


SOURCES = {
    "caida_rel2": _caida_rel2,
    "caida_ppdc": _caida_ppdc,
    "caida_as2org": _caida_as2org,
    "pfx2as": _pfx2as,
    "ipinfo_lite": lambda: _ipinfo("ipinfo_lite"),
    "ipinfo_asn": lambda: _ipinfo("ipinfo_asn"),
    "peeringdb_net": lambda: _peeringdb("net", "asn,name,org_id,info_type,info_types,info_traffic,info_scope,website"),
    "peeringdb_netixlan": lambda: _peeringdb("netixlan", "asn,ix_id,ixlan_id,speed"),
    "peeringdb_ix": lambda: _peeringdb("ix", "id,name,name_long,city,country"),
    "asdb": _asdb,
    "state_owned": _state_owned,
    "apnic_aspop": _apnic_aspop,
}


def fetch(source: str, force: bool = False) -> Path:
    url, date, filename = SOURCES[source]()
    dest = RAW / source / date / filename
    if dest.exists() and not force:
        print(f"[skip] {source} {date} already on disk")
        return dest
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_suffix(dest.suffix + ".part")
    safe_url = re.sub(r"token=[^&]+", "token=***", url)
    print(f"[get ] {source} {date} <- {safe_url}")
    with requests.get(url, headers=UA, timeout=TIMEOUT, stream=True) as resp:
        resp.raise_for_status()
        with tmp.open("wb") as fh:
            for chunk in resp.iter_content(1 << 20):
                fh.write(chunk)
    if tmp.stat().st_size == 0:
        tmp.unlink()
        raise RuntimeError(f"{source}: empty download")
    tmp.rename(dest)
    print(f"[ok  ] {source} {dest.stat().st_size / 1e6:.1f} MB")
    return dest


def latest_on_disk(source: str, on_or_before: str | None = None) -> Path | None:
    """Latest raw file for a source, optionally not newer than a YYYYMMDD date."""
    root = RAW / source
    if not root.exists():
        return None
    dates = sorted(d.name for d in root.iterdir() if d.is_dir() and any(d.iterdir()))
    if on_or_before:
        dates = [d for d in dates if d <= on_or_before]
    if not dates:
        return None
    files = [f for f in (root / dates[-1]).iterdir() if not f.name.endswith(".part")]
    return files[0] if files else None


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("sources", nargs="*", help=f"subset of: {', '.join(SOURCES)}")
    ap.add_argument("--force", action="store_true", help="re-download even if the dated file exists")
    ap.add_argument("--list", action="store_true", help="list raw files on disk and exit")
    args = ap.parse_args(argv)

    if args.list:
        for s in SOURCES:
            p = latest_on_disk(s)
            print(f"{s:20s} {p.relative_to(RAW) if p else '-'}")
        return 0

    unknown = [s for s in args.sources if s not in SOURCES]
    if unknown:
        ap.error(f"unknown source(s): {unknown}")
    failed = []
    for s in args.sources or SOURCES:
        try:
            fetch(s, force=args.force)
        except Exception as exc:  # noqa: BLE001
            print(f"[fail] {s}: {exc}", file=sys.stderr)
            failed.append(s)
    if failed:
        print(f"failed: {failed}", file=sys.stderr)
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
