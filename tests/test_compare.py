"""Tests for the two country comparison flow."""
from collections import defaultdict

import pytest

from headwaters.country import Snapshot
from tests.test_country import _info


def make2():
    """AA and BB both buy from 100 (shared). 101 serves only AA, 103 only BB.
    AA's stub 40 buys transit from BB's gateway 50: direct dependence of AA on BB."""
    rels = [  # (provider, customer)
        (100, 10), (101, 10), (10, 11),   # AA: gateway 10 under shared 100 and AA-only 101
        (50, 40),                         # AA stub 40 under BB's 50
        (100, 50), (103, 50), (50, 51),   # BB: gateway 50 under shared 100 and BB-only 103
    ]
    info = {a: _info(a, "AA") for a in (10, 11, 40)}
    info.update({a: _info(a, "BB") for a in (50, 51)})
    info.update({a: _info(a, "ZZ") for a in (100, 101, 103)})
    info[50]["state_owned"] = "majority"
    providers, customers = {}, {}
    for p, c in rels:
        providers.setdefault(c, []).append(p)
        customers.setdefault(p, []).append(c)
    users = {10: {"AA": (100, 0)}, 11: {"AA": (400, 0)}, 40: {"AA": (500, 0)},
             50: {"BB": (1000, 0)}, 51: {"BB": (3000, 0)}}
    geo = {a: {info[a]["geo_cc"]: 256} for a in info}
    s = Snapshot("test", {}, info, providers, customers, {}, geo, users, {"AA": "Aland", "BB": "Bland", "ZZ": "Zland"})
    s._index()
    return s


def mid(c):
    return {m["asn"]: m for m in c["middle"] if m["asn"] is not None}


def test_shares_groups_and_cross_dependence():
    c = make2().compare("aa", "bb")
    assert c["a"]["cc"] == "AA" and c["b"]["cc"] == "BB" and c["n_shared"] == 1
    m = mid(c)
    # AA: 500 users (10 and 11) split 50/50 between 100 and 101; 500 users (40) leave through BB's 50.
    assert m[100]["group"] == "shared" and m[100]["a_share"] == pytest.approx(0.25) and m[100]["b_share"] == pytest.approx(0.5)
    assert m[101]["group"] == "a_only" and m[101]["a_share"] == pytest.approx(0.25) and m[101]["b_share"] == 0
    assert m[103]["group"] == "b_only" and m[103]["b_share"] == pytest.approx(0.5)
    assert m[50]["group"] == "a_only" and m[50]["home"] == "b" and m[50]["state_owned"]
    assert c["a"]["via_other_share"] == pytest.approx(0.5)
    assert c["b"]["via_other_share"] == 0
    assert c["a"]["shared_share"] == pytest.approx(0.25) and c["b"]["shared_share"] == pytest.approx(0.5)
    assert c["b"]["state_owned_exit_share"] == pytest.approx(1.0)
    # Middle order: A only, then shared, then B only.
    order = [x["group"] for x in c["middle"]]
    assert order == sorted(order, key=["a_only", "shared", "b_only", "other", "none"].index)


def test_each_side_conserves_its_weight():
    c = make2().compare("AA", "BB")
    for k in "ab":
        out_x, in_m = defaultdict(float), defaultdict(float)
        for link in c["links"]:
            if link["side"] == k:
                out_x[link["source"]] += link["value"]
                in_m[link["target"]] += link["value"]
        assert sum(out_x.values()) == pytest.approx(1.0)
        for x in c["exits"][k]:
            assert out_x[x["id"]] == pytest.approx(x["share"])
        for m in c["middle"]:
            assert in_m.get(m["id"], 0.0) == pytest.approx(m[f"{k}_share"])
        assert all(link["source"].startswith(f"{k}x:") for link in c["links"] if link["side"] == k)


def test_symmetry_when_swapped():
    s = make2()
    ab, ba = s.compare("AA", "BB"), s.compare("BB", "AA")
    assert ab["a"] == ba["b"] and ab["b"] == ba["a"]
    m1, m2 = mid(ab), mid(ba)
    for asn in m1:
        assert m1[asn]["a_share"] == pytest.approx(m2[asn]["b_share"])


def test_caps_group_the_rest_into_other():
    s = make2()
    c = s.compare("AA", "BB", top_exits=1, top_shared=0, top_only=0)
    ids = {m["id"] for m in c["middle"]}
    assert ids == {"u:other"}
    other = c["middle"][0]
    assert other["a_share"] == pytest.approx(1.0) and other["b_share"] == pytest.approx(1.0)
    assert [x["id"] for x in c["exits"]["a"]][-1] == "ax:other"
    assert sum(x["share"] for x in c["exits"]["a"]) == pytest.approx(1.0)


def test_country_without_weights_is_empty_not_an_error():
    s = make2()
    for a in (50, 51):
        s.users.pop(a)
        s.geo.pop(a)
    c = s.compare("AA", "BB")
    assert c["b"]["total"] == 0 and c["exits"]["b"] == []
    assert all(link["side"] == "a" for link in c["links"])
