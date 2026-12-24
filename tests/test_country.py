"""Tests for the country view on a small synthetic topology."""
import pytest

from headwaters.country import AS_FIELDS, Snapshot


def _info(asn, cc, reg=None, **kw):
    d = {f: None for f in AS_FIELDS}
    d.update(asn=asn, name=f"AS{asn} net", geo_cc=cc, reg_cc=reg or cc, cone=1, type="access")
    d.update(kw)
    return d


def make():
    # Country AA. Foreign 100 feeds gateway 10; foreign 101 feeds stub 12 only.
    rels = [  # (provider, customer)
        (100, 10), (10, 11), (10, 12), (101, 12), (11, 13), (11, 14),
        (15, 16),                      # domestic root 15 with no providers
        (18, 19), (19, 18), (19, 20),  # provider cycle with no gateway: detached transit
        (102, 30),                     # foreign 102 feeds a tiny stub only
    ]
    peers = [(10, 15), (15, 200)]
    info = {a: _info(a, "AA") for a in (10, 11, 12, 13, 14, 15, 16, 18, 19, 20, 30)}
    info.update({a: _info(a, "ZZ") for a in (100, 101, 102, 200)})
    info[12]["state_owned"] = "majority"
    info[13]["reg_cc"] = "ZZ"
    providers, customers, peer_map = {}, {}, {}
    for p, c in rels:
        providers.setdefault(c, []).append(p)
        customers.setdefault(p, []).append(c)
    for a, b in peers:
        peer_map.setdefault(a, []).append(b)
        peer_map.setdefault(b, []).append(a)
    users = {10: {"AA": (500, 5.0)}, 12: {"AA": (9000, 90.0)}, 13: {"AA": (1, 0.0)}, 14: {"AA": (1, 0.0)}}
    geo = {a: {"AA": 256} for a in info if info[a]["geo_cc"] == "AA"}
    for a in (10, 11, 12):
        geo[a] = {"AA": 1_000_000}   # big ASes, so the small stubs fall below the bundling threshold
    s = Snapshot("test", {}, info, providers, customers, peer_map, geo, users, {"AA": "Testland"})
    s._index()
    return s


def by_id(view):
    return {n["id"]: n for n in view["nodes"]}


def test_layers_and_roles():
    v = make().country_view("AA")
    n = by_id(v)
    assert n["100"]["layer"] == "foreign" and n["100"]["foreign"] is True
    assert n["100"]["n_dom_customers"] == 1
    assert n["10"]["layer"] == "gateway"
    assert n["15"]["layer"] == "gateway"          # root without providers
    assert n["11"]["layer"] == "backbone1"
    assert n["12"]["layer"] == "edge"
    assert "direct_foreign_transit" in n["12"]["flags"]
    assert "state_owned" in n["12"]["flags"]


def test_bundles_small_stubs_but_not_big_ones():
    v = make().country_view("AA")
    n = by_id(v)
    assert "b11" in n and n["b11"]["members"] == [13, 14]
    assert "13" not in n and "12" in n            # 12 has 90% of users, never bundled
    # Edge from provider 11 to its bundle is aggregated.
    e = [x for x in v["edges"] if x["source"] == "11" and x["target"] == "b11"]
    assert e and e[0]["w"] == 2


def test_all_stubs_mode_and_none_mode():
    s = make()
    n_all = by_id(s.country_view("AA", stubs="all"))
    assert "13" in n_all and "14" in n_all and not any(k.startswith("b") for k in n_all)
    n_none = by_id(s.country_view("AA", stubs="none"))
    assert "12" in n_none and "13" not in n_none


def test_detached_transit_flagged():
    n = by_id(make().country_view("AA"))
    assert "detached" in n["18"]["flags"] and "detached" in n["19"]["flags"]


def test_foreign_upstream_of_one_tiny_stub_is_hidden():
    v = make().country_view("AA")
    n = by_id(v)
    assert "102" not in n
    assert v["stats"]["n_foreign_hidden"] >= 1


def test_p2p_toggle_and_foreign_peers_not_drawn():
    s = make()
    with_p2p = s.country_view("AA", p2p=True)["edges"]
    without = s.country_view("AA", p2p=False)["edges"]
    assert any(e["rel"] == "p2p" for e in with_p2p)
    assert not any(e["rel"] == "p2p" for e in without)
    assert not any(e["target"] == "200" or e["source"] == "200" for e in with_p2p)


def test_layout_positions_and_layers():
    v = make().country_view("AA")
    assert all("x" in n and "y" in n and n["size"] > 0 for n in v["nodes"])
    ys = [l["y"] for l in v["layers"]]
    assert ys == sorted(ys) and v["layers"][0]["key"] == "foreign" and v["layers"][-1]["key"] == "edge"


def test_unknown_country_and_reg_mode():
    s = make()
    assert s.country_view("QQ")["nodes"] == []
    assert s.country_view("aa")["cc"] == "AA"      # case insensitive
    # In registered mode AS13 (registered ZZ) leaves AA.
    assert 13 not in s.domestic("AA", "reg") and 13 in s.domestic("AA", "geo")


def test_as_card_split_and_missing():
    s = make()
    c = s.as_card(10, "AA")
    assert [p["asn"] for p in c["providers"]] == [100] and c["providers"][0]["domestic"] is False
    assert {x["asn"] for x in c["customers"]} == {11, 12}
    assert s.as_card(99999) is None


def test_search():
    s = make()
    assert s.search("AS10")[0]["asn"] == 10
    assert s.search("10")[0]["asn"] == 10
    assert s.search("zzzz-nothing") == []


@pytest.mark.parametrize("q", ["", " "])
def test_search_blank(q):
    assert make().search(q) == []
