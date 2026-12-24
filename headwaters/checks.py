"""Invariants a country view must hold, and the gate a new snapshot must pass before it goes live.

Used by the weekly refresh (python -m headwaters.checks <dir> <name>) and by tests/test_exhaustive.py.
"""
from __future__ import annotations

import argparse
import json
import math
import sys
from collections import defaultdict
from pathlib import Path

from .config import SNAPSHOTS
from .country import Snapshot, available_snapshots

# Floors for a healthy global snapshot (Dec 2026: ~78k ASes in rel2, ~520k links, 240 countries).
MIN_ASES = 60_000
MIN_LINKS = 400_000
MIN_COUNTRIES = 200
# Largest allowed swing against the previous live snapshot.
MAX_LINK_CHANGE = 0.15
MAX_COUNTRY_CHANGE = 0.35
BIG_COUNTRIES = ["US", "BR", "RU", "DE", "IN", "GB", "PL", "UA", "CN", "ID", "AU", "CA", "FR", "JP", "PK", "IR"]


def check_view(v: dict) -> list[str]:
    """Return a list of broken invariants (empty when the view is fine)."""
    bad: list[str] = []
    cc = v.get("cc")

    def fail(msg):
        bad.append(f"{cc}: {msg}")

    ids = [n["id"] for n in v["nodes"]]
    if len(ids) != len(set(ids)):
        fail("duplicate node ids")
    idset = set(ids)
    for e in v["edges"]:
        if e["source"] not in idset or e["target"] not in idset:
            fail(f"edge to a missing node {e['source']}->{e['target']}")
            break
        if e["source"] == e["target"] or e["w"] < 1 or e["rel"] not in ("p2c", "p2p"):
            fail(f"bad edge {e}")
            break
    keys = [layer["key"] for layer in v["layers"]]
    if len(keys) != len(set(keys)):
        fail("duplicate layers")
    ys = [layer["y"] for layer in v["layers"]]
    if ys != sorted(ys):
        fail("layers out of order")
    for n in v["nodes"]:
        if n["layer"] not in keys:
            fail(f"node {n['id']} in unknown layer {n['layer']}")
            break
        if not all(math.isfinite(n[k]) for k in ("x", "y", "size", "share")) or n["size"] <= 0:
            fail(f"node {n['id']} has a bad position or size")
            break
        if n["users"] < 0 or n["v4"] < 0:
            fail(f"node {n['id']} has negative counts")
            break
    bundled = {m for n in v["nodes"] if n["kind"] == "bundle" for m in n["members"]}
    if bundled & {n["asn"] for n in v["nodes"] if n["kind"] == "as"}:
        fail("an AS is both bundled and shown on its own")
    if v["stats"]["n_nodes"] != len(v["nodes"]) or v["stats"]["n_edges"] != len(v["edges"]):
        fail("stats do not match the graph")

    f = v["flow"]
    if f["links"]:
        col = {n["id"]: n["col"] for n in f["nodes"]}
        out_col: dict = defaultdict(float)
        inflow: dict = defaultdict(float)
        outflow: dict = defaultdict(float)
        for link in f["links"]:
            if link["value"] <= 0 or link["source"] not in col or link["target"] not in col:
                fail(f"bad flow link {link}")
                break
            if col[link["target"]] != col[link["source"]] + 1:
                fail(f"flow link skips a column {link}")
                break
            out_col[col[link["source"]]] += link["value"]
            outflow[link["source"]] += link["value"]
            inflow[link["target"]] += link["value"]
        total = f["total"]
        for c, s in out_col.items():
            if not math.isclose(s, total, rel_tol=1e-6):
                fail(f"flow column {c} sums to {s}, not {total}")
        for n in f["nodes"]:
            if n["col"] in (1, 2) and not math.isclose(inflow[n["id"]], outflow[n["id"]], rel_tol=1e-6, abs_tol=1e-9):
                fail(f"flow not conserved at {n['id']}")
                break
        b = v["brief"]
        if not (0 <= b["top3_share"] <= 1 + 1e-9) or sum(e["share"] for e in b["exits"]) > 1 + 1e-9:
            fail("brief shares out of range")
    try:
        json.dumps(v, allow_nan=False)
    except ValueError as exc:
        fail(f"not strict JSON: {exc}")
    return bad


def validate(candidate: Snapshot, previous: Snapshot | None = None) -> tuple[list[str], dict]:
    """Check a whole snapshot. Returns (problems, summary). No problems means it may go live."""
    problems: list[str] = []
    n_links = sum(len(v) for v in candidate.customers.values()) + sum(len(v) for v in candidate.peers.values()) // 2
    countries = {mode: candidate.country_list(mode) for mode in ("geo", "reg")}
    sizes = {c["cc"]: c["n_as"] for c in countries["geo"]}
    summary = {"snapshot": candidate.name, "ases": len(candidate.info), "links": n_links,
               "countries": len(countries["geo"]), "sources": candidate.meta.get("sources", {})}
    if len(candidate.info) < MIN_ASES:
        problems.append(f"only {len(candidate.info)} ASes (floor {MIN_ASES})")
    if n_links < MIN_LINKS:
        problems.append(f"only {n_links} links (floor {MIN_LINKS})")
    if len(countries["geo"]) < MIN_COUNTRIES:
        problems.append(f"only {len(countries['geo'])} countries (floor {MIN_COUNTRIES})")

    def guarded(cc, **kw):
        try:
            return check_view(candidate.country_view(cc, **kw))
        except Exception as exc:  # noqa: BLE001  (a crash is a problem to report, not a reason to stop)
            return [f"{cc} {kw}: crashed: {type(exc).__name__}: {exc}"]

    for mode, cs in countries.items():
        for c in cs:
            problems += guarded(c["cc"], mode=mode)
    for cc in ("PK", "US", "BT"):
        for stubs in ("all", "none"):
            for p2p in (True, False):
                problems += guarded(cc, stubs=stubs, p2p=p2p, size_by="v4")
    for asn in (3356, 174, 17557, 15169):
        try:
            if candidate.as_card(asn) is None:
                problems.append(f"AS{asn} missing")
        except Exception as exc:  # noqa: BLE001
            problems.append(f"AS{asn} card crashed: {exc}")

    if previous is not None:
        p_links = sum(len(v) for v in previous.customers.values()) + sum(len(v) for v in previous.peers.values()) // 2
        change = abs(n_links - p_links) / max(p_links, 1)
        summary["link_change"] = round(change, 4)
        if change > MAX_LINK_CHANGE:
            problems.append(f"links changed by {change:.0%} since {previous.name} ({p_links} -> {n_links})")
        p_sizes = {c["cc"]: c["n_as"] for c in previous.country_list("geo")}
        for cc in BIG_COUNTRIES:
            a, b = p_sizes.get(cc, 0), sizes.get(cc, 0)
            if a and abs(b - a) / a > MAX_COUNTRY_CHANGE:
                problems.append(f"{cc} went from {a} to {b} ASes since {previous.name}")
    summary["problems"] = len(problems)
    return problems, summary


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="Validate a snapshot before it goes live.")
    ap.add_argument("dir", type=Path, help="folder holding the candidate .sqlite")
    ap.add_argument("name", help="snapshot name (file stem)")
    ap.add_argument("--live", type=Path, default=SNAPSHOTS, help="folder of live snapshots to compare against")
    ap.add_argument("--json", type=Path, help="write the summary and problems here")
    args = ap.parse_args(argv)
    cand = Snapshot.load(args.name, root=args.dir)
    live = [n for n in available_snapshots(args.live) if n != args.name]
    prev = Snapshot.load(live[-1], root=args.live) if live else None
    problems, summary = validate(cand, prev)
    summary["problem_list"] = problems[:50]
    if args.json:
        args.json.write_text(json.dumps(summary, indent=2))
    for p in problems[:50]:
        print(f"[problem] {p}")
    print(json.dumps({k: v for k, v in summary.items() if k not in ("sources", "problem_list")}))
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
