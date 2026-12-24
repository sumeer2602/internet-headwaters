"""Behaviour that matters once the app is public: headers, limits, caching, snapshot swaps."""
import gzip
import json
import shutil

import pytest
from fastapi.testclient import TestClient

from headwaters import api
from headwaters.country import available_snapshots

pytestmark = pytest.mark.skipif(not available_snapshots(), reason="no snapshot built")


@pytest.fixture(scope="module")
def client():
    return TestClient(api.app)


def test_health(client):
    h = client.get("/api/health").json()
    assert h["ok"] and h["snapshot"] == available_snapshots()[-1]
    assert h["views_ready"] > 400


def test_security_headers_on_pages_and_api(client):
    for path in ("/", "/api/meta", "/api/country/PK"):
        r = client.get(path)
        assert r.headers["x-content-type-options"] == "nosniff"
        assert r.headers["x-frame-options"] == "DENY"
        assert "frame-ancestors 'none'" in r.headers["content-security-policy"]
        assert "script-src 'self'" in r.headers["content-security-policy"]
    assert client.get("/").headers["cache-control"] == "no-cache"
    assert "max-age=900" in client.get("/api/country/PK").headers["cache-control"]


def test_assets_are_immutable(client):
    html = client.get("/").text
    asset = html.split('src="')[1].split('"')[0]
    r = client.get(asset)
    assert r.status_code == 200 and "immutable" in r.headers["cache-control"]


def test_default_views_are_precomputed_and_gzipped(client):
    r = client.get("/api/country/US", headers={"Accept-Encoding": "gzip"})
    assert r.status_code == 200 and r.headers["content-encoding"] == "gzip"
    assert r.json()["cc"] == "US"
    plain = client.get("/api/country/US", headers={"Accept-Encoding": "identity"})
    assert "content-encoding" not in plain.headers and plain.json()["cc"] == "US"
    body, gz, n = api.live.hot[("US", "geo")]
    assert gzip.decompress(gz) == body and n > 3000
    assert ("PK", "reg") in api.live.hot


def test_compute_limit_per_client_and_cache_hits_are_free(client, monkeypatch):
    monkeypatch.setattr(api, "COMPUTE_PER_MIN", 3)
    api.buckets.counts.clear()
    api.views.clear()
    codes = [client.get(f"/api/country/{cc}?stubs=all").status_code for cc in ("BT", "MV", "NP", "LK")]
    assert codes == [200, 200, 200, 429]
    # Already computed views do not count.
    assert all(client.get("/api/country/BT?stubs=all").status_code == 200 for _ in range(5))
    # Another client behind Cloudflare has its own budget.
    r = client.get("/api/country/LK?stubs=all", headers={"CF-Connecting-IP": "203.0.113.9"})
    assert r.status_code in (200, 429)  # TestClient's host is "testclient", not a trusted proxy
    api.buckets.counts.clear()


def test_cf_header_trusted_only_from_the_tunnel(monkeypatch):
    monkeypatch.setattr(api, "TRUSTED_PROXIES", {"127.0.0.1", "100.66.150.1"})

    class Req:
        def __init__(self, host, hdr):
            self.client = type("C", (), {"host": host})()
            self.headers = hdr
    assert api.client_id(Req("100.66.150.1", {"cf-connecting-ip": "198.51.100.7"})) == "198.51.100.7"
    assert api.client_id(Req("100.101.1.2", {"cf-connecting-ip": "198.51.100.7"})) == "100.101.1.2"
    assert api.client_id(Req("100.66.150.1", {})) == "100.66.150.1"


def test_whereami_uses_the_cloudflare_country_only_from_a_trusted_proxy(client, monkeypatch):
    # TestClient connects as host "testclient": untrusted by default, so the header is ignored.
    r = client.get("/api/whereami", headers={"CF-IPCountry": "IR"})
    assert r.json() == {"cc": None}
    assert "no-store" in r.headers["cache-control"]
    monkeypatch.setattr(api, "TRUSTED_PROXIES", {"testclient"})
    ask = lambda h: client.get("/api/whereami", headers=h).json()["cc"]
    assert ask({"CF-IPCountry": "IR"}) == "IR"
    assert ask({"CF-IPCountry": "pk"}) == "PK"           # case does not matter
    assert ask({}) is None                                # no header (tailnet, local)
    for bad in ("XX", "T1", "ZZ", "USA", "1A", "", "../", "<s>"):
        assert ask({"CF-IPCountry": bad}) is None, bad   # unknown, Tor, not in the snapshot, junk
    r = client.get("/api/whereami", headers={"CF-IPCountry": "IR"})
    assert "no-store" in r.headers["cache-control"] and "public" not in r.headers["cache-control"]


def test_compare_endpoint(client):
    api.buckets.counts.clear()
    r = client.get("/api/compare?a=af&b=PK")
    assert r.status_code == 200
    c = r.json()
    assert c["a"]["cc"] == "AF" and c["b"]["cc"] == "PK"
    # Afghanistan leans on Pakistani networks; the reverse is close to zero.
    assert c["a"]["via_other_share"] > 0.2 and c["b"]["via_other_share"] < 0.01
    assert any(m["home"] == "b" for m in c["middle"])
    for k in "ab":
        assert sum(x["share"] for x in c["exits"][k]) == pytest.approx(1.0, abs=1e-6)
        assert sum(m[f"{k}_share"] for m in c["middle"]) == pytest.approx(1.0, abs=1e-6)
    assert len(c["middle"]) <= 8 + 5 + 5 + 2 and all(len(c["exits"][k]) <= 9 for k in "ab")
    # Cached: a second request is free and identical.
    assert client.get("/api/compare?a=AF&b=PK").content == r.content
    # The largest pair still answers.
    assert client.get("/api/compare?a=US&b=IN").status_code == 200
    for q, code in [("a=PK&b=PK", 400), ("a=PK&b=Q1", 400), ("a=PK&b=XX", 404), ("a=PK", 422),
                    ("a=PKX&b=AF", 422), ("a=PK&b=AF&mode=zz", 422), ("a=PK&b=AF&size_by=x", 422),
                    ("a=../&b=AF", 422)]:
        assert client.get(f"/api/compare?{q}").status_code == code, q
    api.buckets.counts.clear()


def test_api_rate_limit(client, monkeypatch):
    monkeypatch.setattr(api, "API_PER_MIN", 5)
    api.buckets.counts.clear()
    codes = [client.get("/api/meta").status_code for _ in range(7)]
    assert codes[:5] == [200] * 5 and codes[5:] == [429, 429]
    assert client.get("/api/meta").headers.get("retry-after") == "60"
    assert client.get("/").status_code == 200  # pages are not limited
    api.buckets.counts.clear()


def test_old_snapshots_are_not_served_publicly(client, monkeypatch):
    cur = available_snapshots()[-1]
    assert client.get(f"/api/country/PK?snapshot={cur}").status_code == 200
    monkeypatch.setattr(api, "available_snapshots", lambda: ["20000101", cur])
    r = client.get("/api/meta?snapshot=20000101")
    assert r.status_code == 404 and "only the live snapshot" in r.text
    assert client.get("/api/meta").json()["snapshots"] == [cur]


def test_unknown_api_route_is_404_not_the_app(client):
    r = client.get("/api/nope")
    assert r.status_code == 404 and "<html" not in r.text.lower()


def test_hot_swap_to_a_new_snapshot(tmp_path, monkeypatch):
    """Copy the live snapshot under a newer name and check the app swaps to it without a restart."""
    from headwaters import country as country_mod
    src = country_mod.SNAPSHOTS / f"{available_snapshots()[-1]}.sqlite"
    shutil.copy(src, tmp_path / "20000101.sqlite")
    shutil.copy(src, tmp_path / "20990101.sqlite")
    monkeypatch.setattr(api, "available_snapshots", lambda: country_mod.available_snapshots(tmp_path))
    real_load = country_mod.Snapshot.load
    monkeypatch.setattr(api.Snapshot, "load", classmethod(lambda cls, name=None: real_load(name, root=tmp_path)))
    fresh = api.Live()
    monkeypatch.setattr(api, "live", fresh)
    c = TestClient(api.app)
    assert c.get("/api/health").json()["snapshot"] == "20990101"
    assert fresh.refresh() is False                       # nothing newer
    shutil.copy(src, tmp_path / "20991231.sqlite")
    assert fresh.refresh() is True
    h = c.get("/api/health").json()
    assert h["snapshot"] == "20991231" and h["views_ready"] > 400
    assert json.loads(c.get("/api/country/PK").content)["snapshot"] == "20991231"
