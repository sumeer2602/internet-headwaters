"""Smoke check: load the latest snapshot and build several country views with timings.

Usage: python scripts/smoke.py [CC ...]
"""
import sys
import time

from headwaters.country import Snapshot

t = time.time()
s = Snapshot.load()
print(f"loaded {s.name} in {time.time() - t:.1f}s, {len(s.info)} ASes")
for cc in sys.argv[1:] or ["PK", "IR", "US", "BT", "DE"]:
    t = time.time()
    v = s.country_view(cc)
    dt = time.time() - t
    st = v["stats"]
    print(f"{cc}: {dt:.2f}s  nodes={st['n_nodes']} edges={st['n_edges']} dom={st['n_domestic']} "
          f"gw={st['n_gateways']} transit={st['n_transit']} stubs={st['n_stubs']} bundles={st['n_bundles']}"
          f"/{st['n_bundled']} foreign_up={st['n_foreign_upstreams']} depth={st['max_depth']} detached={st['n_detached']}")
    print("   layers:", [(l["name"], l["count"], l["rows"]) for l in v["layers"]])
    gws = sorted((n for n in v["nodes"] if n["layer"] == "gateway"), key=lambda n: -n["share"])[:6]
    print("   top gateways:", [(n["asn"], n["name"][:28], round(n["share"], 3), n["type"]) for n in gws])
    fu = sorted((n for n in v["nodes"] if n["layer"] == "foreign"), key=lambda n: -(n["n_dom_customers"] or 0))[:6]
    print("   top foreign:", [(n["asn"], n["name"][:22], n["n_dom_customers"]) for n in fu])
