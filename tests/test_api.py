"""API tests against the real latest snapshot (skipped if none is built)."""
import pytest

from headwaters.country import available_snapshots

pytestmark = pytest.mark.skipif(not available_snapshots(), reason="no snapshot built")


@pytest.fixture(scope="module")
def client():
    from fastapi.testclient import TestClient
    from headwaters.api import app
    return TestClient(app)


def test_meta_and_countries(client):
    m = client.get("/api/meta").json()
    assert m["snapshot"] in m["snapshots"] and "caida_rel2" in m["sources"]
    cs = client.get("/api/countries").json()
    assert any(c["cc"] == "PK" for c in cs) and all(len(c["cc"]) == 2 for c in cs)


@pytest.mark.parametrize("cc", ["PK", "ir", "BT"])
def test_country_ok(client, cc):
    r = client.get(f"/api/country/{cc}")
    assert r.status_code == 200
    v = r.json()
    assert v["nodes"] and v["layers"] and v["cc"] == cc.upper()


@pytest.mark.parametrize("path,code", [
    ("/api/country/XX", 404), ("/api/country/PAK", 400), ("/api/country/P1", 400),
    ("/api/country/PK?stubs=weird", 422), ("/api/country/PK?mode=xyz", 422),
    ("/api/as/4294967295", 404), ("/api/search?q=", 422),
])
def test_bad_inputs(client, path, code):
    assert client.get(path).status_code == code


def test_as_card_and_search(client):
    c = client.get("/api/as/17557?cc=PK").json()
    assert c["asn"] == 17557 and c["providers"] and c["context_cc"] == "PK"
    hits = client.get("/api/search?q=telenor").json()
    assert hits and all("asn" in h for h in hits)
