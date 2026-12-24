"""Load a snapshot into memory and compute country views.

Concepts (see docs/METHODOLOGY.md):
- Domestic AS: geolocated majority country (mode="geo", default) or registered country (mode="reg").
- Layers: foreign upstreams, gateways, backbone (by p2c depth below the gateways), edge (stubs).
- Stub bundles: small stubs are grouped under their primary provider so big countries stay readable.
"""
from __future__ import annotations

import json
import math
import sqlite3
from collections import defaultdict, deque
from dataclasses import dataclass, field
from pathlib import Path

from .config import SNAPSHOTS

ROW_CAP = 90           # max nodes per drawn row before a layer wraps
X_GAP = 1.0            # horizontal gap between nodes
ROW_GAP = 1.6          # vertical gap between wrapped rows of one layer
LAYER_GAP = 4.0        # vertical gap between layers
SIGNIFICANT_SHARE = 0.005   # stubs above 0.5% of country users or addresses are never bundled

AS_FIELDS = ("asn", "name", "domain", "org_id", "org_name", "reg_cc", "geo_cc", "geo_share", "v4_geo",
             "v4_announced", "n_prefixes", "cone", "type", "type_disagree", "type_ipinfo",
             "type_peeringdb", "type_asdb", "ipinfo_type_raw", "peeringdb_types_raw", "asdb_raw",
             "pdb_traffic", "pdb_scope", "website", "n_ixps", "state_owned", "so_owner_cc",
             "so_quote", "so_url", "so_conglomerate")


def available_snapshots(root: Path = SNAPSHOTS) -> list[str]:
    return sorted(p.stem for p in root.glob("*.sqlite"))


@dataclass
class Snapshot:
    name: str
    meta: dict
    info: dict[int, dict]
    providers: dict[int, list[int]]
    customers: dict[int, list[int]]
    peers: dict[int, list[int]]
    geo: dict[int, dict[str, int]]
    users: dict[int, dict[str, tuple[int, float]]]
    countries: dict[str, str]
    by_geo: dict[str, set[int]] = field(default_factory=dict)
    by_reg: dict[str, set[int]] = field(default_factory=dict)
    orgs: dict[str, list[int]] = field(default_factory=dict)

    # ------------------------------------------------------------ loading
    @classmethod
    def load(cls, name: str | None = None, root: Path = SNAPSHOTS) -> "Snapshot":
        snaps = available_snapshots(root)
        if not snaps:
            raise FileNotFoundError(f"no snapshots in {root}; run python -m headwaters.build")
        name = name or snaps[-1]
        db = sqlite3.connect(root / f"{name}.sqlite")
        meta = {k: v for k, v in db.execute("SELECT key, value FROM meta")}
        meta["sources"] = json.loads(meta.get("sources", "{}"))
        info = {}
        for row in db.execute(f"SELECT {','.join(AS_FIELDS)} FROM asn"):
            info[row[0]] = dict(zip(AS_FIELDS, row))
        providers, customers, peers = defaultdict(list), defaultdict(list), defaultdict(list)
        for a, b, rel in db.execute("SELECT a, b, rel FROM rel"):
            if rel == -1:
                providers[b].append(a)
                customers[a].append(b)
            else:
                peers[a].append(b)
                peers[b].append(a)
        geo = defaultdict(dict)
        for a, cc, v4 in db.execute("SELECT asn, cc, v4 FROM geo"):
            geo[a][cc] = v4
        users = defaultdict(dict)
        for a, cc, u, pct in db.execute("SELECT asn, cc, users, pct_cc FROM users"):
            users[a][cc] = (u, pct)
        countries = {cc: n for cc, n in db.execute("SELECT cc, name FROM country")}
        db.close()
        s = cls(name, meta, info, dict(providers), dict(customers), dict(peers), dict(geo), dict(users), countries)
        s._index()
        return s

    def _index(self) -> None:
        by_geo, by_reg, orgs = defaultdict(set), defaultdict(set), defaultdict(list)
        for a, i in self.info.items():
            if i["geo_cc"]:
                by_geo[i["geo_cc"]].add(a)
            if i["reg_cc"]:
                by_reg[i["reg_cc"]].add(a)
            if i["org_id"]:
                orgs[i["org_id"]].append(a)
        self.by_geo, self.by_reg, self.orgs = dict(by_geo), dict(by_reg), dict(orgs)

    # ------------------------------------------------------------ helpers
    def domestic(self, cc: str, mode: str = "geo") -> set[int]:
        idx = self.by_geo if mode == "geo" else self.by_reg
        # Only ASes that appear in the routing graph are part of the topology.
        return {a for a in idx.get(cc.upper(), set()) if a in self.providers or a in self.customers or a in self.peers}

    def users_in(self, asn: int, cc: str) -> int:
        return self.users.get(asn, {}).get(cc, (0, 0.0))[0]

    def v4_in(self, asn: int, cc: str) -> int:
        return self.geo.get(asn, {}).get(cc, 0)

    def country_list(self, mode: str = "geo") -> list[dict]:
        idx = self.by_geo if mode == "geo" else self.by_reg
        out = []
        for cc, members in idx.items():
            n = sum(1 for a in members if a in self.providers or a in self.customers or a in self.peers)
            if n == 0 or len(cc) != 2:
                continue
            out.append({"cc": cc, "name": self.countries.get(cc, cc), "n_as": n})
        return sorted(out, key=lambda r: r["name"])

    def search(self, q: str, limit: int = 20) -> list[dict]:
        q = q.strip()
        hits = []
        a = q.upper().removeprefix("AS")
        if a.isdigit() and int(a) in self.info:
            hits.append(int(a))
        ql = q.lower()
        if len(ql) >= 2:
            ranked = sorted((i for i in self.info.values() if ql in (i["name"] or "").lower()),
                            key=lambda i: -(i["cone"] or 0))
            hits += [i["asn"] for i in ranked[: limit * 2] if i["asn"] not in hits]
        return [self.brief(x) for x in hits[:limit]]

    def brief(self, asn: int, cc: str | None = None) -> dict:
        i = self.info.get(asn, {})
        d = {"asn": asn, "name": i.get("name") or "", "cc": i.get("geo_cc"), "type": i.get("type"),
             "cone": i.get("cone") or 1}
        if cc:
            d["users"] = self.users_in(asn, cc)
            d["v4"] = self.v4_in(asn, cc)
        return d

    # ------------------------------------------------------------ AS card
    def as_card(self, asn: int, cc: str | None = None, mode: str = "geo") -> dict | None:
        i = self.info.get(asn)
        if i is None:
            return None
        cc = (cc or i["geo_cc"] or "").upper() or None
        dom = self.domestic(cc, mode) if cc else set()

        def split(lst):
            rows = sorted((self.brief(x, cc) for x in lst), key=lambda r: -r["cone"])
            for r in rows:
                r["domestic"] = r["asn"] in dom
            return rows

        g = self.geo.get(asn, {})
        tot = sum(g.values()) or 1
        siblings = [self.brief(x) for x in self.orgs.get(i["org_id"], []) if x != asn] if i["org_id"] else []
        return {
            **i,
            "asdb_raw": json.loads(i["asdb_raw"]) if i["asdb_raw"] else None,
            "peeringdb_types_raw": json.loads(i["peeringdb_types_raw"]) if i["peeringdb_types_raw"] else None,
            "context_cc": cc,
            "domestic": asn in dom,
            "geo_top": [{"cc": c, "share": v / tot, "v4": v} for c, v in sorted(g.items(), key=lambda kv: -kv[1])[:6]],
            "users": [{"cc": c, "users": u, "pct_cc": p} for c, (u, p) in
                      sorted(self.users.get(asn, {}).items(), key=lambda kv: -kv[1][0])[:6]],
            "providers": split(self.providers.get(asn, [])),
            "customers": split(self.customers.get(asn, [])),
            "peers": split(self.peers.get(asn, [])),
            "siblings": sorted(siblings, key=lambda r: -r["cone"])[:50],
            "n_siblings": len(siblings),
        }

    # ------------------------------------------------------------ country view
    def country_view(self, cc: str, mode: str = "geo", stubs: str = "bundle", p2p: bool = True,
                     size_by: str = "users") -> dict:
        cc = cc.upper()
        D = self.domestic(cc, mode)
        if not D:
            return {"cc": cc, "nodes": [], "edges": [], "layers": [], "stats": {"n_domestic": 0}}

        tot_users = sum(self.users_in(a, cc) for a in D) or 1
        tot_v4 = sum(self.v4_in(a, cc) for a in D) or 1

        foreign_up: dict[int, set[int]] = defaultdict(set)   # foreign provider -> domestic customers
        role, depth = {}, {}
        for a in D:
            provs = self.providers.get(a, [])
            fprov = [p for p in provs if p not in D]
            for p in fprov:
                foreign_up[p].add(a)
            has_cust = bool(self.customers.get(a))
            fpeer = any(p not in D for p in self.peers.get(a, []))
            if not has_cust:
                role[a] = "stub"
            elif fprov or (not provs and fpeer):
                role[a] = "gateway"
            elif not provs:
                role[a] = "gateway"           # domestic root with no providers at all
            else:
                role[a] = "transit"

        # Depth of domestic transit ASes below the gateways, over domestic p2c links.
        q = deque()
        for a, r in role.items():
            if r == "gateway":
                depth[a] = 0
                q.append(a)
        while q:
            a = q.popleft()
            for c in self.customers.get(a, []):
                if c in D and role.get(c) == "transit" and c not in depth:
                    depth[c] = depth[a] + 1
                    q.append(c)
        detached = [a for a, r in role.items() if r == "transit" and a not in depth]
        for a in detached:
            depth[a] = 1   # transit with only foreign or unknown reachability; drawn in the first backbone row

        def weight(a):
            return self.users_in(a, cc) / tot_users if size_by == "users" else self.v4_in(a, cc) / tot_v4

        # ---- stub bundling
        stub_list = [a for a, r in role.items() if r == "stub"]
        bundle_of: dict[int, str] = {}
        bundles: dict[str, dict] = {}
        if stubs == "none":
            stub_list = [a for a in stub_list if max(weight(a), self.v4_in(a, cc) / tot_v4) >= SIGNIFICANT_SHARE]
        elif stubs == "bundle":
            by_primary = defaultdict(list)
            for a in stub_list:
                if max(self.users_in(a, cc) / tot_users, self.v4_in(a, cc) / tot_v4) >= SIGNIFICANT_SHARE:
                    continue
                provs = self.providers.get(a, [])
                dprov = [p for p in provs if p in D]
                pool = dprov or provs
                primary = max(pool, key=lambda p: (self.info.get(p, {}).get("cone") or 0, -p)) if pool else None
                by_primary[primary].append(a)
            for primary, members in by_primary.items():
                if len(members) < 2:
                    continue
                bid = f"b{primary or 0}"
                for a in members:
                    bundle_of[a] = bid
                types = defaultdict(int)
                for a in members:
                    types[self.info[a]["type"] or "unknown"] += 1
                bundles[bid] = {"primary": primary, "members": sorted(members), "types": dict(types)}

        # ---- assemble node set
        nodes: dict[str, dict] = {}

        def add_as(a, layer_key, foreign=False):
            i = self.info.get(a, {})
            flags = []
            if i.get("state_owned"):
                flags.append("state_owned")
            if i.get("type_disagree"):
                flags.append("type_disagree")
            if i.get("reg_cc") and i.get("geo_cc") and i["reg_cc"] != i["geo_cc"]:
                flags.append("reg_geo_mismatch")
            if a in detached:
                flags.append("detached")
            if not foreign and role.get(a) == "stub" and any(p not in D for p in self.providers.get(a, [])):
                flags.append("direct_foreign_transit")
            nodes[str(a)] = {
                "id": str(a), "kind": "as", "asn": a, "name": i.get("name") or "", "layer": layer_key,
                "type": i.get("type") or "unknown", "geo_cc": i.get("geo_cc"), "reg_cc": i.get("reg_cc"),
                "org_id": i.get("org_id"), "org_name": i.get("org_name"),
                "users": self.users_in(a, cc), "v4": self.v4_in(a, cc) if not foreign else (i.get("v4_geo") or 0),
                "cone": i.get("cone") or 1, "foreign": foreign, "flags": flags,
                "n_dom_customers": len(foreign_up.get(a, ())) if foreign else None,
            }

        # Keep foreign upstreams that matter: they feed a domestic transit AS, or several
        # domestic ASes, or a non trivial share of the country. The rest are counted, not drawn.
        hidden_foreign = 0
        for p in list(foreign_up):
            custs = foreign_up[p]
            share = sum(max(self.users_in(a, cc) / tot_users, self.v4_in(a, cc) / tot_v4) for a in custs)
            if any(role[a] != "stub" for a in custs) or len(custs) >= 3 or share >= SIGNIFICANT_SHARE:
                add_as(p, "foreign", foreign=True)
            else:
                hidden_foreign += 1
        for a, r in role.items():
            if r == "gateway":
                add_as(a, "gateway")
            elif r == "transit":
                add_as(a, f"backbone{depth[a]}")
        for a in stub_list:
            if a not in bundle_of:
                add_as(a, "edge")
        for bid, b in bundles.items():
            m = b["members"]
            pi = self.info.get(b["primary"], {}) if b["primary"] else {}
            nodes[bid] = {
                "id": bid, "kind": "bundle", "asn": None, "layer": "edge",
                "name": f"{len(m)} stubs under AS{b['primary']}" if b["primary"] else f"{len(m)} stubs without a provider",
                "primary": b["primary"], "primary_name": pi.get("name"), "members": m, "n_members": len(m),
                "member_briefs": sorted((self.brief(a, cc) for a in m), key=lambda r: (-r["users"], -r["v4"])),
                "type": max(b["types"], key=b["types"].get), "type_mix": b["types"],
                "users": sum(self.users_in(a, cc) for a in m), "v4": sum(self.v4_in(a, cc) for a in m),
                "cone": len(m), "foreign": False, "flags": [],
                "n_state_owned": sum(1 for a in m if self.info[a].get("state_owned")),
            }

        def nid(a):
            return bundle_of.get(a, str(a))

        # ---- edges (p2c always, p2p optional), aggregated for bundles
        edges: dict[tuple, dict] = {}
        shown = set(nodes)
        for a in list(D) + list(foreign_up):
            for c in self.customers.get(a, []):
                s, t = nid(a), nid(c)
                if s in shown and t in shown and s != t:
                    e = edges.setdefault((s, t, "p2c"), {"source": s, "target": t, "rel": "p2c", "w": 0})
                    e["w"] += 1
        if p2p:
            for a in D:
                for b in self.peers.get(a, []):
                    if b in D and a < b:
                        s, t = nid(a), nid(b)
                        if s in shown and t in shown and s != t:
                            e = edges.setdefault((s, t, "p2p"), {"source": s, "target": t, "rel": "p2p", "w": 0})
                            e["w"] += 1

        layers = self._layout(nodes, list(edges.values()), size_by, tot_users, tot_v4)
        flow, brief = self._flow_model(cc, D, role, size_by)

        n_gw = sum(1 for r in role.values() if r == "gateway")
        stats = {
            "n_domestic": len(D), "n_gateways": n_gw,
            "n_transit": sum(1 for r in role.values() if r == "transit"), "n_stubs": sum(1 for r in role.values() if r == "stub"),
            "n_foreign_upstreams": len(foreign_up), "n_foreign_hidden": hidden_foreign, "n_detached": len(detached),
            "n_bundles": len(bundles), "n_bundled": len(bundle_of),
            "n_nodes": len(nodes), "n_edges": len(edges),
            "users_total": tot_users if tot_users > 1 else 0, "v4_total": tot_v4 if tot_v4 > 1 else 0,
            "max_depth": max((d for a, d in depth.items() if role[a] == "transit"), default=0),
        }
        return {"cc": cc, "country": self.countries.get(cc, cc), "mode": mode, "snapshot": self.name,
                "nodes": list(nodes.values()), "edges": list(edges.values()), "layers": layers, "stats": stats,
                "flow": flow, "brief": brief}

    # ------------------------------------------------------------ flow model
    def _exit_dist(self, D: set[int], memo: dict, a: int, stack: set) -> dict:
        """Where a domestic AS's traffic leaves the country: {(exit AS, foreign provider or None): fraction}.

        Model: traffic is split equally across each AS's providers, hop by hop, until it reaches
        a foreign provider. An AS with no providers keeps it (exit = itself, foreign = None).
        """
        if a in memo:
            return memo[a]
        provs = self.providers.get(a, [])
        if not provs or a in stack:
            res = {(a, None): 1.0}
            if a not in stack:
                memo[a] = res
            return res
        stack.add(a)
        out: dict = defaultdict(float)
        share = 1.0 / len(provs)
        for p in provs:
            if p not in D:
                out[(a, p)] += share
            else:
                for k, v in self._exit_dist(D, memo, p, stack).items():
                    out[k] += v * share
        stack.discard(a)
        res = {k: v for k, v in out.items() if v >= 1e-4}
        memo[a] = res
        return res

    def _weights(self, cc: str, D: set[int], size_by: str):
        """Weight per domestic AS for the flow model, falling back to addresses when the country has no user data."""
        weight_of = (lambda a: self.users_in(a, cc)) if size_by == "users" else (lambda a: self.v4_in(a, cc))
        metric = size_by
        if sum(weight_of(a) for a in D) == 0:          # no APNIC data for this country
            weight_of, metric = (lambda a: self.v4_in(a, cc)), "v4"
        return weight_of, metric

    def _flow_model(self, cc: str, D: set[int], role: dict, size_by: str, top: int = 8) -> tuple[dict, dict]:
        weight_of, metric = self._weights(cc, D, size_by)
        memo: dict = {}
        # Two partial sums are enough for every column of the flow:
        #   xo[(exit, origin)] and xf[(exit, foreign)]. A full (origin, exit, foreign) table is much bigger.
        xo: dict = defaultdict(float)
        xf: dict = defaultdict(float)
        for o in D:
            w = weight_of(o)
            if w <= 0:
                continue
            for (x, f), frac in self._exit_dist(D, memo, o, set()).items():
                v = w * frac
                xo[(x, o)] += v
                xf[(x, f)] += v
        total = sum(xf.values())
        if total <= 0:
            return {"metric": metric, "nodes": [], "links": [], "total": 0}, {}

        by_origin: dict = defaultdict(float)
        by_exit: dict = defaultdict(float)
        by_foreign: dict = defaultdict(float)
        for (x, o), v in xo.items():
            by_origin[o] += v
        for (x, f), v in xf.items():
            by_exit[x] += v
            by_foreign[f] += v
        by_fcc: dict = defaultdict(float)
        for f, v in by_foreign.items():
            by_fcc[(self.info.get(f, {}).get("geo_cc") or "??") if f is not None else None] += v

        def keep(d, n):
            return {k for k, _ in sorted(d.items(), key=lambda kv: -kv[1])[:n]}
        k_origin, k_exit, k_foreign, k_fcc = keep(by_origin, top + 2), keep(by_exit, top), keep(by_foreign, top), keep(by_fcc, 6)

        def fcc_of(f):
            return (self.info.get(f, {}).get("geo_cc") or "??") if f is not None else None

        nid = {
            "c": lambda c: f"c:{c}" if c in k_fcc else "c:other",
            "f": lambda f: "f:none" if f is None else (f"f:{f}" if f in k_foreign else "f:other"),
            "x": lambda x: f"x:{x}" if x in k_exit else "x:other",
            "o": lambda o: f"o:{o}" if o in k_origin else "o:other",
        }
        links: dict = defaultdict(float)
        for f, v in by_foreign.items():
            links[("c:none" if f is None else nid["c"](fcc_of(f)), nid["f"](f))] += v
        for (x, f), v in xf.items():
            links[(nid["f"](f), nid["x"](x))] += v
        for (x, o), v in xo.items():
            links[(nid["x"](x), nid["o"](o))] += v

        def as_node(prefix, a, col):
            i = self.info.get(a, {})
            return {"id": f"{prefix}:{a}", "col": col, "asn": a, "name": i.get("name") or f"AS{a}",
                    "cc": i.get("geo_cc"), "type": i.get("type") or "unknown",
                    "state_owned": bool(i.get("state_owned"))}
        nodes = {}
        for (s, t) in links:
            for nid_ in (s, t):
                if nid_ in nodes:
                    continue
                kind, key = nid_.split(":", 1)
                col = "cfxo".index(kind)
                if key == "other":
                    label = {"c": "Other countries", "f": "Other foreign upstreams",
                             "x": "Other exits", "o": "Other networks"}[kind]
                    nodes[nid_] = {"id": nid_, "col": col, "asn": None, "name": label, "cc": None, "type": "other"}
                elif key == "none":
                    nodes[nid_] = {"id": nid_, "col": col, "asn": None,
                                   "name": "No upstream (top tier or peering only)" if kind == "f" else "Buys no transit abroad",
                                   "cc": None, "type": "unknown"}
                elif kind == "c":
                    nodes[nid_] = {"id": nid_, "col": col, "asn": None, "name": self.countries.get(key, key),
                                   "cc": key, "type": "foreign_country"}
                else:
                    nodes[nid_] = as_node(kind, int(key), col)
        flow = {"metric": metric, "total": total, "nodes": list(nodes.values()),
                "links": [{"source": s, "target": t, "value": v} for (s, t), v in links.items() if v > 0]}

        exits = sorted(by_exit.items(), key=lambda kv: -kv[1])
        brief = {
            "metric": metric,
            "n_exits": sum(1 for _, v in exits if v / total >= 0.001),
            "exits": [{"asn": x, "name": self.info.get(x, {}).get("name") or "", "share": v / total,
                       "state_owned": bool(self.info.get(x, {}).get("state_owned")), "role": role.get(x)}
                      for x, v in exits[:5]],
            "top3_share": sum(v for _, v in exits[:3]) / total,
            "foreign_top": [{"asn": f, "name": self.info.get(f, {}).get("name") or "", "cc": fcc_of(f), "share": v / total}
                            for f, v in sorted(by_foreign.items(), key=lambda kv: -kv[1]) if f is not None][:5],
            "foreign_cc": [{"cc": c, "name": self.countries.get(c, c), "share": v / total}
                           for c, v in sorted(by_fcc.items(), key=lambda kv: -kv[1]) if c is not None][:5],
            "no_foreign_share": by_foreign.get(None, 0) / total,
            "state_owned_exit_share": sum(v for x, v in exits if self.info.get(x, {}).get("state_owned")) / total,
        }
        return flow, brief

    # ------------------------------------------------------------ comparison
    def _exit_foreign(self, cc: str, mode: str, size_by: str) -> tuple[set[int], dict, float, str]:
        """The flow model for one country, reduced to {(exit AS, foreign upstream or None): weight}."""
        D = self.domestic(cc, mode)
        weight_of, metric = self._weights(cc, D, size_by)
        memo: dict = {}
        xf: dict = defaultdict(float)
        for o in D:
            w = weight_of(o)
            if w <= 0:
                continue
            for (x, f), frac in self._exit_dist(D, memo, o, set()).items():
                xf[(x, f)] += w * frac
        return D, xf, sum(xf.values()), metric

    def compare(self, a: str, b: str, mode: str = "geo", size_by: str = "users",
                top_exits: int = 8, top_shared: int = 8, top_only: int = 5) -> dict:
        """Two countries' flows meeting in one column of foreign upstreams.

        Each side is normalised to its own total, so a share always means "share of this country's
        users (or addresses)". The middle column lists upstreams only A uses, upstreams both use, and
        upstreams only B uses, in that order. An upstream that is itself a network of the other country
        is marked with `home`: that is direct dependence of one country on the other.
        """
        a, b = a.upper(), b.upper()
        side: dict = {}
        for k, cc in (("a", a), ("b", b)):
            D, xf, total, metric = self._exit_foreign(cc, mode, size_by)
            side[k] = {"cc": cc, "D": D, "total": total, "metric": metric,
                       "xf": {key: v / total for key, v in xf.items()} if total > 0 else {}}

        up = {k: defaultdict(float) for k in "ab"}
        ex = {k: defaultdict(float) for k in "ab"}
        for k in "ab":
            for (x, f), s in side[k]["xf"].items():
                up[k][f] += s
                ex[k][x] += s

        shared = {f for f in up["a"] if f is not None and f in up["b"]}
        only = {k: {f for f in up[k] if f is not None and f not in shared} for k in "ab"}

        def ranked(fs, score):
            return sorted(fs, key=lambda f: (-score(f), f))
        keep_shared = ranked(shared, lambda f: up["a"][f] + up["b"][f])[:top_shared]
        keep_only = {k: ranked(only[k], lambda f, k=k: up[k][f])[:top_only] for k in "ab"}
        kept = set(keep_shared) | set(keep_only["a"]) | set(keep_only["b"])

        def mid_id(f):
            return "u:none" if f is None else (f"u:{f}" if f in kept else "u:other")

        def info_node(asn):
            i = self.info.get(asn, {})
            return {"asn": asn, "name": i.get("name") or f"AS{asn}", "cc": i.get("geo_cc"),
                    "type": i.get("type") or "unknown", "state_owned": bool(i.get("state_owned"))}

        middle = []
        for group, fs in (("a_only", keep_only["a"]), ("shared", keep_shared), ("b_only", keep_only["b"])):
            for f in fs:
                home = "b" if f in side["b"]["D"] else "a" if f in side["a"]["D"] else None
                middle.append({"id": mid_id(f), "group": group, "home": home, **info_node(f),
                               "a_share": up["a"].get(f, 0.0), "b_share": up["b"].get(f, 0.0)})
        rest = {k: sum(v for f, v in up[k].items() if f is not None and f not in kept) for k in "ab"}
        if rest["a"] > 0 or rest["b"] > 0:
            middle.append({"id": "u:other", "group": "other", "home": None, "asn": None, "name": "Other foreign upstreams",
                           "cc": None, "type": "other", "state_owned": False, "a_share": rest["a"], "b_share": rest["b"]})
        if up["a"].get(None, 0) > 0 or up["b"].get(None, 0) > 0:
            middle.append({"id": "u:none", "group": "none", "home": None, "asn": None,
                           "name": "No foreign upstream (top tier or peering only)", "cc": None, "type": "unknown",
                           "state_owned": False, "a_share": up["a"].get(None, 0.0), "b_share": up["b"].get(None, 0.0)})

        exits: dict = {}
        links = []
        for k in "ab":
            top = {x for x, _ in sorted(ex[k].items(), key=lambda kv: (-kv[1], kv[0]))[:top_exits]}
            xid = lambda x, k=k: f"{k}x:{x}" if x in top else f"{k}x:other"   # noqa: E731
            exits[k] = [{"id": xid(x), **info_node(x), "share": ex[k][x]} for x in sorted(top, key=lambda x: (-ex[k][x], x))]
            other = sum(v for x, v in ex[k].items() if x not in top)
            if other > 0:
                exits[k].append({"id": f"{k}x:other", "asn": None, "name": "Other exits", "cc": None,
                                 "type": "other", "state_owned": False, "share": other})
            agg: dict = defaultdict(float)
            for (x, f), s in side[k]["xf"].items():
                agg[(xid(x), mid_id(f))] += s
            links += [{"side": k, "source": s, "target": t, "value": v} for (s, t), v in agg.items() if v > 0]

        def summary(k, other):
            xs = sorted(ex[k].values(), reverse=True)
            return {
                "cc": side[k]["cc"], "name": self.countries.get(side[k]["cc"], side[k]["cc"]),
                "metric": side[k]["metric"], "total": side[k]["total"], "n_domestic": len(side[k]["D"]),
                "n_exits": sum(1 for v in xs if v >= 0.001), "top3_share": sum(xs[:3]),
                "state_owned_exit_share": sum(v for x, v in ex[k].items() if self.info.get(x, {}).get("state_owned")),
                "via_other_share": sum(v for f, v in up[k].items() if f is not None and f in side[other]["D"]),
                "shared_share": sum(up[k][f] for f in shared),
                "no_foreign_share": up[k].get(None, 0.0),
                "n_upstreams": sum(1 for f in up[k] if f is not None),
            }
        return {"snapshot": self.name, "mode": mode, "size_by": size_by,
                "a": summary("a", "b"), "b": summary("b", "a"), "n_shared": len(shared),
                "exits": exits, "middle": middle, "links": links}

    # ------------------------------------------------------------ layout
    @staticmethod
    def _layout(nodes: dict, edges: list, size_by: str, tot_users: int, tot_v4: int) -> list[dict]:
        """Layered layout: fixed y per layer, x ordered by barycenter of neighbours above."""
        def layer_rank(key):
            if key == "foreign":
                return 0
            if key == "gateway":
                return 1
            if key.startswith("backbone"):
                return 2 + int(key[8:]) - 1
            return 10_000
        keys = sorted({n["layer"] for n in nodes.values()}, key=layer_rank)
        members = {k: [n for n in nodes.values() if n["layer"] == k] for k in keys}

        ups, downs = defaultdict(list), defaultdict(list)
        for e in edges:
            if e["rel"] == "p2c":
                ups[e["target"]].append(e["source"])
                downs[e["source"]].append(e["target"])

        for n in nodes.values():
            share = (n["users"] / tot_users) if size_by == "users" else (n["v4"] / tot_v4)
            if n["foreign"]:
                share = 0
                base = 3 + 2.2 * math.log10(1 + (n.get("n_dom_customers") or 1))
            else:
                base = 3 + 14 * math.sqrt(max(share, 0))
            n["size"] = round(min(base, 22), 2)
            n["share"] = share

        def importance(n):
            return (n["share"], n["cone"])

        xpos: dict[str, float] = {}

        def row_cap(count):
            return max(ROW_CAP, math.ceil(math.sqrt(count * 8)))

        target_w = max((min(len(v), row_cap(len(v))) for v in members.values()), default=1) * X_GAP

        def units(n):
            # Big networks get more horizontal room so their labels and edges do not collide.
            if n["foreign"]:
                return 1 + 0.25 * math.log2(1 + (n.get("n_dom_customers") or 1))
            return 1 + min(3.0, 30 * n["share"])

        def place(k, order):
            # Very large layers get wider rows, so the drawing stays roughly landscape.
            cap = row_cap(len(order))
            rows = math.ceil(len(order) / cap) or 1
            per_row = math.ceil(len(order) / rows)
            for r in range(rows):
                row = order[r * per_row:(r + 1) * per_row]
                width = len(row)
                spacing = min(max(X_GAP, target_w / max(width, 1)), 5 * X_GAP)
                u = [units(n) for n in row]
                tot = sum(u) or 1
                cum = 0.0
                for n, w in zip(row, u):
                    centre = cum + w / 2
                    cum += w
                    n["x"] = (centre / tot - 0.5) * spacing * width
                    n["row"] = r
                    xpos[n["id"]] = n["x"]
            return rows

        def bary(n, ref):
            xs = [xpos[m] for m in ref.get(n["id"], []) if m in xpos]
            return sum(xs) / len(xs) if xs else None

        # Gateways first, by importance with the biggest in the middle.
        order_first = sorted(members.get("gateway", []), key=importance, reverse=True)
        # middle-out placement
        left, right = [], []
        for idx, n in enumerate(order_first):
            (right if idx % 2 == 0 else left).append(n)
        centred = list(reversed(left)) + right
        rows_of = {}
        if "gateway" in members:
            rows_of["gateway"] = place("gateway", centred)

        # Downward sweep by barycenter of providers, then foreign layer by barycenter of customers.
        for k in keys:
            if k in ("gateway", "foreign"):
                continue
            ordered = sorted(members[k], key=lambda n: (bary(n, ups) if bary(n, ups) is not None else 1e9, -importance(n)[0]))
            rows_of[k] = place(k, ordered)
        if "foreign" in members:
            ordered = sorted(members["foreign"], key=lambda n: (bary(n, downs) if bary(n, downs) is not None else 1e9))
            rows_of["foreign"] = place("foreign", ordered)
        # One upward refinement of the gateway layer using both neighbours.
        if "gateway" in members and len(members["gateway"]) > 2:
            both = defaultdict(list)
            for k2, v in list(ups.items()) + list(downs.items()):
                both[k2].extend(v)
            ordered = sorted(members["gateway"], key=lambda n: (bary(n, both) if bary(n, both) is not None else 0))
            rows_of["gateway"] = place("gateway", ordered)

        # y positions (top = 0, growing downwards; the frontend flips if needed)
        y = 0.0
        out = []
        names = {"foreign": "Foreign upstreams", "gateway": "Gateways", "edge": "Edge (stubs)"}
        for k in keys:
            rows = rows_of.get(k, 1)
            for n in members[k]:
                n["y"] = y + n.pop("row") * ROW_GAP
            label = names.get(k) or f"Backbone, depth {int(k[8:])}"
            out.append({"key": k, "name": label, "y": y, "rows": rows, "count": len(members[k])})
            y += (rows - 1) * ROW_GAP + LAYER_GAP
        # Stretch vertically so the drawing is about 3:2 rather than a thin strip.
        width = max((n["x"] for n in nodes.values()), default=0) - min((n["x"] for n in nodes.values()), default=0)
        height = max(y - LAYER_GAP, 1.0)
        f = max(1.0, 0.62 * width / height)
        for n in nodes.values():
            n["y"] = round(n["y"] * f, 3)
            n["x"] = round(n["x"], 3)
        for layer in out:
            layer["y"] = round(layer["y"] * f, 3)
        return out
