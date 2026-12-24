"""Tests for the flow model (where a country's users leave for the rest of the internet)."""
from collections import defaultdict

import pytest

from tests.test_country import make


def test_exit_shares_follow_equal_split():
    v = make().country_view("AA")
    b = v["brief"]
    total = 500 + 9000 + 1 + 1
    shares = {e["asn"]: e["share"] for e in b["exits"]}
    # AS12 splits evenly between domestic provider 10 and foreign 101.
    assert shares[12] == pytest.approx(4500 / total)
    assert shares[10] == pytest.approx((500 + 4500 + 2) / total)
    assert b["top3_share"] == pytest.approx(1.0)
    assert {f["asn"] for f in b["foreign_top"]} == {100, 101}
    assert b["foreign_cc"][0]["cc"] == "ZZ"
    assert b["exits"][0]["asn"] == 10


def test_flow_conserves_weight_at_every_column():
    f = make().country_view("AA")["flow"]
    col = {n["id"]: n["col"] for n in f["nodes"]}
    out_by_col = defaultdict(float)
    for link in f["links"]:
        out_by_col[col[link["source"]]] += link["value"]
    assert set(out_by_col) == {0, 1, 2}
    for c in (0, 1, 2):
        assert out_by_col[c] == pytest.approx(f["total"])
    # Inflow equals outflow for every middle node.
    inflow, outflow = defaultdict(float), defaultdict(float)
    for link in f["links"]:
        outflow[link["source"]] += link["value"]
        inflow[link["target"]] += link["value"]
    for n in f["nodes"]:
        if n["col"] in (1, 2):
            assert inflow[n["id"]] == pytest.approx(outflow[n["id"]])


def test_cycle_and_root_do_not_crash_and_report_no_foreign():
    s = make()
    # Give the provider cycle (18, 19) and root 15 users, so they appear in the flow.
    s.users[19] = {"AA": (1000, 10.0)}
    s.users[15] = {"AA": (1000, 10.0)}
    b = s.country_view("AA")["brief"]
    assert b["no_foreign_share"] > 0


def test_country_without_weights_has_empty_flow():
    s = make()
    s.users.clear()
    s.geo.clear()
    v = s.country_view("AA")
    assert v["flow"]["links"] == [] and v["brief"] == {}
