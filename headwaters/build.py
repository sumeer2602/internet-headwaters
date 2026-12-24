"""Build one snapshot database from raw files.

The snapshot is named after the day it was built (UTC) and written to
data/snapshots/<YYYYMMDD>.sqlite. CAIDA files are monthly, the other sources are fresher, so a
weekly build gets new ipinfo, PeeringDB, RouteViews and APNIC data even when CAIDA has not moved.
Each source uses its latest raw file on disk; the dates of all of them are kept in the meta table.

Usage:
    python -m headwaters.build                # build from the latest raw files
    python -m headwaters.build --rel 20261201 # pick a CAIDA date (must be on disk)
"""
from __future__ import annotations

import argparse
import bz2
import csv
import gzip
import json
import sqlite3
import sys
import time
from collections import Counter, defaultdict
from pathlib import Path

from . import astypes
from .config import RAW, SNAPSHOTS
from .fetch import latest_on_disk

csv.field_size_limit(10_000_000)


def _open(path: Path):
    if path.suffix == ".bz2":
        return bz2.open(path, "rt", encoding="utf-8", errors="replace")
    if path.suffix == ".gz":
        return gzip.open(path, "rt", encoding="utf-8", errors="replace")
    return path.open("r", encoding="utf-8", errors="replace")


def _asn(value) -> int | None:
    s = str(value or "").strip().upper()
    if s.startswith("AS"):
        s = s[2:]
    return int(s) if s.isdigit() else None


def _v4_size(network: str) -> int:
    """Addresses in an IPv4 CIDR, 0 for IPv6 or garbage."""
    if ":" in network or "/" not in network:
        return 0
    try:
        return 1 << (32 - int(network.rsplit("/", 1)[1]))
    except ValueError:
        return 0


# ---------------------------------------------------------------- parsers

def parse_rel2(path):
    rels = []
    for line in _open(path):
        if line.startswith("#"):
            continue
        p = line.rstrip("\n").split("|")
        if len(p) < 3:
            continue
        a, b = _asn(p[0]), _asn(p[1])
        if a is None or b is None:
            continue
        rels.append((a, b, int(p[2]), p[3] if len(p) > 3 else ""))
    return rels


def parse_ppdc(path):
    cone = {}
    for line in _open(path):
        if line.startswith("#"):
            continue
        toks = line.split()
        if toks and toks[0].isdigit():
            cone[int(toks[0])] = len(set(toks))  # includes the AS itself
    return cone


def parse_as2org(path):
    orgs, as2org, fmt = {}, {}, None
    for line in _open(path):
        if line.startswith("# format:"):
            fmt = "org" if line.startswith("# format:org_id") else "aut"
            continue
        if line.startswith("#"):
            continue
        p = line.rstrip("\n").split("|")
        if fmt == "org" and len(p) >= 4:
            orgs[p[0]] = (p[2], p[3])
        elif fmt == "aut" and len(p) >= 4:
            a = _asn(p[0])
            if a is not None:
                as2org[a] = (p[3], p[2])
    return orgs, as2org


def parse_pfx2as(path):
    v4, npfx = Counter(), Counter()
    for line in _open(path):
        p = line.split()
        if len(p) < 3:
            continue
        size = 1 << (32 - int(p[1]))
        for tok in p[2].replace(",", "_").split("_"):
            a = _asn(tok)
            if a is not None:
                v4[a] += size
                npfx[a] += 1
    return v4, npfx


def parse_ipinfo_lite(path):
    geo = defaultdict(Counter)        # asn -> cc -> v4 addresses
    names, cc_names = {}, {}
    with _open(path) as fh:
        for row in csv.DictReader(fh):
            a = _asn(row.get("asn"))
            cc = (row.get("country_code") or "").upper()
            if cc and cc not in cc_names:
                cc_names[cc] = row.get("country") or cc
            if a is None:
                continue
            if a not in names:
                names[a] = (row.get("as_name") or "", row.get("as_domain") or "")
            size = _v4_size(row.get("network") or "")
            if size and cc:
                geo[a][cc] += size
    return geo, names, cc_names


def parse_ipinfo_asn(path):
    types, ccs, names = defaultdict(Counter), defaultdict(Counter), {}
    with _open(path) as fh:
        for row in csv.DictReader(fh):
            a = _asn(row.get("asn"))
            if a is None:
                continue
            if row.get("type"):
                types[a][row["type"]] += 1
            if row.get("country"):
                ccs[a][row["country"].upper()] += 1
            if a not in names:
                names[a] = (row.get("name") or "", row.get("domain") or "")
    return ({a: c.most_common(1)[0][0] for a, c in types.items()},
            {a: c.most_common(1)[0][0] for a, c in ccs.items()}, names)


def parse_peeringdb_net(path):
    out = {}
    for n in json.load(_open(path))["data"]:
        a = _asn(n.get("asn"))
        if a is not None:
            out[a] = n
    return out


def parse_netixlan(path):
    ixps = defaultdict(set)
    for r in json.load(_open(path))["data"]:
        a = _asn(r.get("asn"))
        if a is not None and r.get("ix_id"):
            ixps[a].add(r["ix_id"])
    return ixps


def parse_asdb(path):
    out = {}
    with _open(path) as fh:
        rd = csv.reader(fh)
        next(rd, None)
        for row in rd:
            a = _asn(row[0]) if row else None
            if a is None:
                continue
            cats = [(row[i], row[i + 1] if i + 1 < len(row) else "") for i in range(1, len(row), 2) if row[i]]
            out[a] = cats
    return out


def parse_state_owned(path):
    out = {}
    with _open(path) as fh:
        for row in csv.DictReader(fh):
            a = _asn(row.get("asn"))
            if a is not None:
                out[a] = row
    return out


def parse_apnic(path):
    rows = json.load(_open(path))["Data"]
    return [(int(r["AS"]), r["CC"].upper(), int(r["Users"]), float(r["Percent of CC Pop"])) for r in rows]


# ---------------------------------------------------------------- build

SCHEMA = """
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE asn (
  asn INTEGER PRIMARY KEY, name TEXT, domain TEXT, org_id TEXT, org_name TEXT,
  reg_cc TEXT, geo_cc TEXT, geo_share REAL, v4_geo INTEGER,
  v4_announced INTEGER, n_prefixes INTEGER, cone INTEGER,
  type TEXT, type_disagree INTEGER, type_ipinfo TEXT, type_peeringdb TEXT, type_asdb TEXT,
  ipinfo_type_raw TEXT, peeringdb_types_raw TEXT, asdb_raw TEXT,
  pdb_traffic TEXT, pdb_scope TEXT, website TEXT, n_ixps INTEGER,
  state_owned TEXT, so_owner_cc TEXT, so_quote TEXT, so_url TEXT, so_conglomerate TEXT
);
CREATE TABLE rel (a INTEGER, b INTEGER, rel INTEGER, src TEXT);
CREATE TABLE geo (asn INTEGER, cc TEXT, v4 INTEGER);
CREATE TABLE users (asn INTEGER, cc TEXT, users INTEGER, pct_cc REAL);
CREATE TABLE country (cc TEXT PRIMARY KEY, name TEXT);
"""


def build(rel_date: str | None = None, out_dir: Path = SNAPSHOTS, name: str | None = None) -> Path:
    t0 = time.time()
    src = {s: latest_on_disk(s, rel_date if s.startswith("caida") else None)
           for s in ("caida_rel2", "caida_ppdc", "caida_as2org", "pfx2as", "ipinfo_lite", "ipinfo_asn",
                     "peeringdb_net", "peeringdb_netixlan", "asdb", "state_owned", "apnic_aspop")}
    missing = [s for s, p in src.items() if p is None]
    if src["caida_rel2"] is None:
        raise SystemExit("no CAIDA as-rel2 file on disk; run python -m headwaters.fetch first")
    if missing:
        print(f"[warn] missing sources, building without them: {missing}")
    rel = src["caida_rel2"].parent.name
    snap = name or time.strftime("%Y%m%d", time.gmtime())

    def log(msg):
        print(f"[{time.time() - t0:6.1f}s] {msg}", flush=True)

    rels = parse_rel2(src["caida_rel2"]); log(f"rel2 {len(rels)} links")
    cone = parse_ppdc(src["caida_ppdc"]) if src["caida_ppdc"] else {}; log(f"ppdc {len(cone)}")
    orgs, as2org = parse_as2org(src["caida_as2org"]) if src["caida_as2org"] else ({}, {}); log(f"as2org {len(as2org)}")
    v4ann, npfx = parse_pfx2as(src["pfx2as"]) if src["pfx2as"] else (Counter(), Counter()); log(f"pfx2as {len(v4ann)}")
    geo, lite_names, cc_names = parse_ipinfo_lite(src["ipinfo_lite"]) if src["ipinfo_lite"] else ({}, {}, {}); log(f"ipinfo_lite {len(geo)}")
    ip_type, ip_cc, ip_names = parse_ipinfo_asn(src["ipinfo_asn"]) if src["ipinfo_asn"] else ({}, {}, {}); log(f"ipinfo_asn {len(ip_type)}")
    pdb = parse_peeringdb_net(src["peeringdb_net"]) if src["peeringdb_net"] else {}; log(f"peeringdb {len(pdb)}")
    ixps = parse_netixlan(src["peeringdb_netixlan"]) if src["peeringdb_netixlan"] else {}
    asdb = parse_asdb(src["asdb"]) if src["asdb"] else {}; log(f"asdb {len(asdb)}")
    so = parse_state_owned(src["state_owned"]) if src["state_owned"] else {}; log(f"state owned {len(so)}")
    users = parse_apnic(src["apnic_aspop"]) if src["apnic_aspop"] else []; log(f"apnic {len(users)}")

    universe = set(as2org) | set(geo) | set(ip_type) | set(pdb) | set(cone)
    for a, b, _, _ in rels:
        universe.add(a); universe.add(b)

    rows = []
    for a in universe:
        org_id, aut_name = as2org.get(a, (None, None))
        org_name, org_cc = orgs.get(org_id, (None, None)) if org_id else (None, None)
        g = geo.get(a)
        if g:
            total = sum(g.values())
            geo_cc, top = g.most_common(1)[0]
            share = top / total
        else:
            total, geo_cc, share = 0, None, None
        reg_cc = (org_cc or ip_cc.get(a) or "").upper() or None
        name = (lite_names.get(a) or ip_names.get(a) or ("", ""))[0] or aut_name or (pdb.get(a) or {}).get("name") or ""
        domain = (lite_names.get(a) or ip_names.get(a) or ("", ""))[1]
        p = pdb.get(a) or {}
        pdb_types = p.get("info_types") or ([p["info_type"]] if p.get("info_type") else [])
        votes = {"peeringdb": astypes.from_peeringdb(pdb_types),
                 "ipinfo": astypes.from_ipinfo(ip_type.get(a)),
                 "asdb": astypes.from_asdb(asdb.get(a, []))}
        final, disagree = astypes.vote(votes)
        s = so.get(a)
        rows.append((
            a, name, domain, org_id, org_name, reg_cc, geo_cc or reg_cc, share, total,
            v4ann.get(a, 0), npfx.get(a, 0), cone.get(a, 1),
            final, int(disagree), votes["ipinfo"], votes["peeringdb"], votes["asdb"],
            ip_type.get(a), json.dumps(pdb_types) if pdb_types else None,
            json.dumps(asdb[a]) if a in asdb else None,
            p.get("info_traffic") or None, p.get("info_scope") or None, p.get("website") or None,
            len(ixps.get(a, ())),
            "majority" if s else None, (s or {}).get("ownership_cc"), (s or {}).get("quote"),
            (s or {}).get("url"), (s or {}).get("conglomerate"),
        ))
    log(f"assembled {len(rows)} ASes")

    out_dir.mkdir(parents=True, exist_ok=True)
    out = out_dir / f"{snap}.sqlite"
    tmp = out.with_suffix(".tmp")
    tmp.unlink(missing_ok=True)
    db = sqlite3.connect(tmp)
    db.executescript(SCHEMA)
    db.executemany(f"INSERT INTO asn VALUES ({','.join('?' * len(rows[0]))})", rows)
    db.executemany("INSERT INTO rel VALUES (?,?,?,?)", rels)
    db.executemany("INSERT INTO geo VALUES (?,?,?)", ((a, cc, n) for a, c in geo.items() for cc, n in c.items()))
    db.executemany("INSERT INTO users VALUES (?,?,?,?)", users)
    db.executemany("INSERT INTO country VALUES (?,?)", cc_names.items())
    sources = {s: (str(p.relative_to(RAW)) if p else None) for s, p in src.items()}
    db.executemany("INSERT INTO meta VALUES (?,?)", [
        ("snapshot", snap), ("caida_date", rel), ("built_at", time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())),
        ("sources", json.dumps(sources)),
    ])
    db.executescript("""
        CREATE INDEX rel_a ON rel(a); CREATE INDEX rel_b ON rel(b);
        CREATE INDEX geo_asn ON geo(asn); CREATE INDEX geo_cc ON geo(cc);
        CREATE INDEX users_asn ON users(asn); CREATE INDEX asn_org ON asn(org_id);
    """)
    db.commit()
    db.close()
    tmp.replace(out)
    log(f"wrote {out} ({out.stat().st_size / 1e6:.0f} MB)")
    return out


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--rel", help="CAIDA as-rel2 date YYYYMMDD (default: latest on disk)")
    ap.add_argument("--name", help="snapshot name (default: today's UTC date YYYYMMDD)")
    ap.add_argument("--out", type=Path, default=SNAPSHOTS, help="output folder (default: data/snapshots)")
    args = ap.parse_args(argv)
    args.out.mkdir(parents=True, exist_ok=True)
    build(args.rel, args.out, args.name)
    return 0


if __name__ == "__main__":
    sys.exit(main())
