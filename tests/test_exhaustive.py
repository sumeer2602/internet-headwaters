"""Exhaustive checks against the real snapshot: every country, every parameter combination.

These are slower (about a minute). They catch crashes and broken invariants that only show
up on real data: odd countries, cycles, ASes with no data, huge countries.
Skipped when no snapshot is built.
"""
import json
import random
from concurrent.futures import ThreadPoolExecutor

import pytest

from headwaters.checks import check_view as _check, validate
from headwaters.country import Snapshot, available_snapshots

pytestmark = pytest.mark.skipif(not available_snapshots(), reason="no snapshot built")


@pytest.fixture(scope="module")
def snap():
    return Snapshot.load()


def check_view(v: dict) -> None:
    problems = _check(v)
    assert not problems, problems[:5]


@pytest.mark.parametrize("mode", ["geo", "reg"])
def test_every_country_builds_and_holds_invariants(snap, mode):
    countries = snap.country_list(mode)
    assert len(countries) > 200
    for c in countries:
        check_view(snap.country_view(c["cc"], mode=mode))


SAMPLE = ["PK", "IR", "US", "BT", "DE", "CN", "RU", "IN", "BR", "TV", "VA", "KP", "SG"]


@pytest.mark.parametrize("cc", SAMPLE)
def test_all_parameter_combinations(snap, cc):
    for mode in ("geo", "reg"):
        for stubs in ("bundle", "all", "none"):
            for p2p in (True, False):
                for size_by in ("users", "v4"):
                    v = snap.country_view(cc, mode=mode, stubs=stubs, p2p=p2p, size_by=size_by)
                    if not v["nodes"]:
                        continue
                    check_view(v)
                    if stubs == "all":
                        assert not any(n["kind"] == "bundle" for n in v["nodes"])
                    if not p2p:
                        assert not any(e["rel"] == "p2p" for e in v["edges"])


@pytest.mark.parametrize("cc", ["PK", "BT", "IR"])
def test_as_card_for_every_node(snap, cc):
    v = snap.country_view(cc)
    asns = {n["asn"] for n in v["nodes"] if n["asn"]}
    asns |= {m for n in v["nodes"] if n["kind"] == "bundle" for m in n["members"]}
    for a in asns:
        card = snap.as_card(a, cc)
        assert card is not None and card["asn"] == a
        json.dumps(card, allow_nan=False)
        for k in ("providers", "customers", "peers"):
            assert len(card[k]) == len(getattr(snap, k).get(a, []))


def test_as_card_random_asns_and_weird_context(snap):
    rng = random.Random(7)
    sample = rng.sample(sorted(snap.info), 400)
    for a in sample:
        for cc in (None, "PK", "XX", "zz"):
            card = snap.as_card(a, cc)
            assert card is not None
            json.dumps(card, allow_nan=False)
    for bad in (0, -1, 2**32, 4_294_967_295, 23456):
        assert snap.as_card(bad) is None or snap.as_card(bad)["asn"] == bad


def test_search_fuzz(snap):
    rng = random.Random(3)
    alphabet = "abcdefghijklmnopqrstuvwxyz0123456789 .-_*+?()[]{}|\\^$'\"%üé日本"
    for _ in range(300):
        q = "".join(rng.choice(alphabet) for _ in range(rng.randint(1, 20)))
        hits = snap.search(q)
        assert len(hits) <= 20
        assert len({h["asn"] for h in hits}) == len(hits)
    assert snap.search("AS17557")[0]["asn"] == 17557
    assert snap.search("as17557")[0]["asn"] == 17557
    assert snap.search("Telenor")


def test_unknown_and_lowercase_countries(snap):
    assert snap.country_view("QQ")["nodes"] == []
    assert snap.country_view("pk")["cc"] == "PK"


# ---------------------------------------------------------------- HTTP level

@pytest.fixture(scope="module")
def client():
    from fastapi.testclient import TestClient
    from headwaters.api import app
    return TestClient(app)


@pytest.mark.parametrize("path,code", [
    ("/api/country/pk", 200), ("/api/country/PK?mode=reg&stubs=none&p2p=false&size_by=v4", 200),
    ("/api/country/P%20K", 400), ("/api/country/%F0%9F%87%B5", 400), ("/api/country/", 404), ("/api/country/%C3%A9%C3%A9", 400),
    ("/api/country/PK?size_by=xyz", 422), ("/api/country/PK?p2p=maybe", 422),
    ("/api/country/PK?snapshot=19990101", 404), ("/api/meta?snapshot=nope", 404),
    ("/api/as/-5", 422), ("/api/as/abc", 422), ("/api/as/99999999999999999999", 422), ("/api/as/4294967296", 422),
    ("/api/as/4294967295", 404), ("/api/as/17557?cc=PAK", 422),
    ("/api/search?q=" + "a" * 81, 422), ("/api/search?q=%00", 200),
    ("/api/countries?mode=bad", 422),
])
def test_http_edge_cases(client, path, code):
    assert client.get(path).status_code == code


@pytest.mark.parametrize("path", ["/../../etc/passwd", "/%2e%2e/%2e%2e/etc/passwd", "/..%2f..%2fetc%2fpasswd",
                                  "/assets/../../.env", "/.env", "/data/snapshots/x.sqlite", "/headwaters/api.py"])
def test_static_route_never_leaks_files(client, path):
    r = client.get(path)
    assert r.status_code in (200, 404)
    assert "IPINFO_TOKEN" not in r.text and "root:" not in r.text and "import" not in r.text[:200]


def test_spa_routes_and_assets(client):
    r = client.get("/")
    assert r.status_code == 200 and "Internet Headwaters" in r.text
    assert client.get("/logo.svg").status_code == 200
    assert client.get("/some/deep/link?cc=PK").status_code == 200


def test_parallel_requests(client):
    paths = [f"/api/country/{cc}" for cc in ["PK", "IR", "BT", "DE", "CN"] * 4] + [f"/api/as/{a}" for a in (17557, 9541, 3356)] * 4
    with ThreadPoolExecutor(8) as ex:
        codes = list(ex.map(lambda p: client.get(p).status_code, paths))
    assert set(codes) == {200}


def test_live_snapshot_passes_the_refresh_gate(snap):
    problems, summary = validate(snap, previous=snap)
    assert problems == []
    assert summary["link_change"] == 0 and summary["countries"] > 200


def test_gate_rejects_a_broken_snapshot(snap):
    import copy
    broken = copy.copy(snap)
    broken.info = dict(list(snap.info.items())[:1000])
    broken.customers = {a: v[:1] for a, v in list(snap.customers.items())[:500]}
    broken.peers = {}
    problems, _ = validate(broken, previous=snap)
    text = " ".join(problems)
    assert "ASes (floor" in text and "links (floor" in text and "links changed" in text
