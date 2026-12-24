"""HTTP API and static frontend.

Run: uvicorn headwaters.api:app --host 127.0.0.1 --port 8100

Built to be safe for anonymous public traffic (the reference instance is https://internet-headwaters.sumeer.net):
- Every country's default view is built and gzipped once per snapshot, so normal browsing never computes.
- Other combinations are computed at most two at a time and are rate limited per client.
- Only the live snapshot is served. Old ones can be opened with HEADWATERS_ALLOW_OLD=1 (local use).
- A new snapshot file in data/snapshots is picked up within a minute, warmed, then swapped in. No restart.
"""
from __future__ import annotations

import gzip
import json
import os
import threading
import time
from collections import OrderedDict
from pathlib import Path

from fastapi import FastAPI, HTTPException, Query, Request
from fastapi import Path as ApiPath
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles

from .config import ROOT
from .country import Snapshot, available_snapshots

ALLOW_OLD = os.environ.get("HEADWATERS_ALLOW_OLD") == "1"
WATCH_SECONDS = float(os.environ.get("HEADWATERS_WATCH_SECONDS", "60"))
TRUSTED_PROXIES = {p.strip() for p in os.environ.get("HEADWATERS_TRUSTED_PROXIES", "127.0.0.1").split(",") if p.strip()}
# Per client: requests to /api per minute, and views that have to be computed per minute.
API_PER_MIN = int(os.environ.get("HEADWATERS_API_PER_MIN", "600"))
COMPUTE_PER_MIN = int(os.environ.get("HEADWATERS_COMPUTE_PER_MIN", "30"))
DEFAULTS = ("bundle", True, "users")

app = FastAPI(title="Internet Headwaters", version="0.2.0", docs_url="/api/docs", redoc_url=None,
              openapi_url="/api/openapi.json")
app.add_middleware(GZipMiddleware, minimum_size=2048)


# ------------------------------------------------------------------ snapshots

class Live:
    """The snapshot being served, its precomputed default views, and the swap logic."""

    def __init__(self) -> None:
        self.lock = threading.Lock()
        self.snap: Snapshot | None = None
        self.hot: dict[tuple[str, str], tuple[bytes, bytes, int]] = {}   # (cc, mode) -> (json, gzip, n_nodes)
        self.loading = threading.Lock()
        self.swapped_at = 0.0

    def current(self) -> Snapshot:
        s = self.snap
        if s is not None:
            return s
        self.refresh()
        if self.snap is None:
            raise HTTPException(503, "no snapshot built yet")
        return self.snap

    def refresh(self) -> bool:
        """Load the newest snapshot if it is not the live one. Returns True when it swapped."""
        names = available_snapshots()
        if not names or (self.snap is not None and self.snap.name == names[-1]):
            return False
        if not self.loading.acquire(blocking=self.snap is None):
            return False
        try:
            if self.snap is not None and self.snap.name == names[-1]:
                return False
            new = Snapshot.load(names[-1])
            hot = warm(new)
            with self.lock:
                self.snap, self.hot, self.swapped_at = new, hot, time.time()
            views.clear()
            _old.clear()
            print(f"[headwaters] serving snapshot {new.name} ({len(hot)} views precomputed)", flush=True)
            return True
        finally:
            self.loading.release()


def encode(v: dict) -> bytes:
    return json.dumps(v, separators=(",", ":"), allow_nan=False).encode()


def warm(s: Snapshot) -> dict:
    hot = {}
    for mode in ("geo", "reg"):
        for c in s.country_list(mode):
            v = s.country_view(c["cc"], mode=mode)
            body = encode(v)
            hot[(c["cc"], mode)] = (body, gzip.compress(body, 6), len(v["nodes"]))
    return hot


live = Live()
_old: "OrderedDict[str, Snapshot]" = OrderedDict()     # old snapshots, only when HEADWATERS_ALLOW_OLD=1
_old_lock = threading.Lock()


def snap(name: str | None = None) -> Snapshot:
    cur = live.current()
    if not name or name == cur.name:
        return cur
    if name not in available_snapshots():
        raise HTTPException(404, f"unknown snapshot {name}")
    if not ALLOW_OLD:
        raise HTTPException(404, f"only the live snapshot {cur.name} is served here")
    with _old_lock:
        if name not in _old:
            if len(_old) >= 1:
                _old.popitem(last=False)
            _old[name] = Snapshot.load(name)
        return _old[name]


def _watch() -> None:
    while True:
        try:
            live.refresh()
        except Exception as exc:  # noqa: BLE001  (keep serving the old snapshot)
            print(f"[headwaters] snapshot reload failed: {exc}", flush=True)
        time.sleep(WATCH_SECONDS)


@app.on_event("startup")
def _start() -> None:
    threading.Thread(target=_watch, daemon=True, name="snapshot-watch").start()


# ------------------------------------------------------------------ limits and headers

class Buckets:
    """Fixed window counters per client per minute. Small and good enough for one process."""

    def __init__(self) -> None:
        self.lock = threading.Lock()
        self.window = 0
        self.counts: dict[tuple[str, str], int] = {}

    def hit(self, client: str, kind: str, limit: int) -> bool:
        now = int(time.time() // 60)
        with self.lock:
            if now != self.window:
                self.window, self.counts = now, {}
            k = (client, kind)
            self.counts[k] = self.counts.get(k, 0) + 1
            return self.counts[k] <= limit


buckets = Buckets()
compute_slots = threading.BoundedSemaphore(2)


def client_id(request: Request) -> str:
    host = request.client.host if request.client else "?"
    if host in TRUSTED_PROXIES:
        return request.headers.get("cf-connecting-ip") or host
    return host


# Cloudflare can inject its Web Analytics beacon on proxied hosts; allow it so the page logs no CSP errors.
CSP = ("default-src 'self'; script-src 'self' https://static.cloudflareinsights.com; style-src 'self' 'unsafe-inline'; "
       "img-src 'self' data: blob:; connect-src 'self' https://cloudflareinsights.com; font-src 'self' data:; "
       "worker-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'")


@app.middleware("http")
async def guard(request: Request, call_next):
    path = request.url.path
    if path.startswith("/api/") and not buckets.hit(client_id(request), "api", API_PER_MIN):
        resp: Response = JSONResponse({"detail": "too many requests, try again in a minute"}, status_code=429,
                                      headers={"Retry-After": "60"})
    else:
        resp = await call_next(request)
    h = resp.headers
    h.setdefault("X-Content-Type-Options", "nosniff")
    h.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    h.setdefault("X-Frame-Options", "DENY")
    h.setdefault("Permissions-Policy", "camera=(), microphone=(), geolocation=(), interest-cohort=()")
    h.setdefault("Strict-Transport-Security", "max-age=31536000")
    if path.startswith("/api/docs"):
        pass  # the Swagger page loads its own scripts from a CDN
    else:
        h.setdefault("Content-Security-Policy", CSP)
    if path.startswith("/assets/"):
        h.setdefault("Cache-Control", "public, max-age=31536000, immutable")
    elif path.startswith("/api/") and resp.status_code == 200:
        h.setdefault("Cache-Control", "public, max-age=900")
    elif not path.startswith("/api/"):
        h.setdefault("Cache-Control", "no-cache")
    return resp


# ------------------------------------------------------------------ routes

class ViewCache:
    """LRU of serialised non default views. Unlike functools.lru_cache it can say what it holds,
    so cache hits skip the rate limit."""

    def __init__(self, size: int = 512) -> None:
        self.size = size
        self.lock = threading.Lock()
        self.d: "OrderedDict[tuple, tuple[bytes, int]]" = OrderedDict()

    def get(self, key):
        with self.lock:
            if key in self.d:
                self.d.move_to_end(key)
                return self.d[key]
        return None

    def put(self, key, value) -> None:
        with self.lock:
            self.d[key] = value
            self.d.move_to_end(key)
            while len(self.d) > self.size:
                self.d.popitem(last=False)

    def clear(self) -> None:
        with self.lock:
            self.d.clear()


views = ViewCache()


@app.get("/api/health")
def health():
    s = live.current()
    built = s.meta.get("built_at", "")
    try:
        age = (time.time() - time.mktime(time.strptime(built, "%Y-%m-%dT%H:%M:%SZ")) + time.timezone) / 86400
    except ValueError:
        age = None
    return {"ok": True, "snapshot": s.name, "built_at": built, "age_days": round(age, 2) if age is not None else None,
            "caida_date": s.meta.get("caida_date"), "views_ready": len(live.hot)}


@app.get("/api/whereami")
def whereami(request: Request):
    """The visitor's country, so the app can open on it. Cloudflare sets CF-IPCountry on every proxied
    request; it is trusted only from a configured proxy, and nothing about the visitor is stored."""
    cc = None
    host = request.client.host if request.client else "?"
    if host in TRUSTED_PROXIES:
        raw = (request.headers.get("cf-ipcountry") or "").strip().upper()
        # XX: unknown, T1: Tor. Only offer countries that have networks in the live snapshot.
        if len(raw) == 2 and raw.isalpha() and raw not in ("XX", "T1"):
            s = live.current()
            if _known_cc.get("name") != s.name:
                _known_cc.update(name=s.name, ccs={c["cc"] for c in s.country_list("geo")})
            cc = raw if raw in _known_cc["ccs"] else None
    return JSONResponse({"cc": cc}, headers={"Cache-Control": "private, no-store", "Vary": "CF-IPCountry"})


_known_cc: dict = {}


@app.get("/api/meta")
def meta(snapshot: str | None = None):
    s = snap(snapshot)
    names = available_snapshots() if ALLOW_OLD else [s.name]
    return {"snapshot": s.name, "snapshots": names, **s.meta}


@app.get("/api/countries")
def countries(snapshot: str | None = None, mode: str = Query("geo", pattern="^(geo|reg)$")):
    return snap(snapshot).country_list(mode)


@app.get("/api/country/{cc}")
def country(request: Request, cc: str, snapshot: str | None = None,
            mode: str = Query("geo", pattern="^(geo|reg)$"),
            stubs: str = Query("bundle", pattern="^(bundle|all|none)$"),
            p2p: bool = True,
            size_by: str = Query("users", pattern="^(users|v4)$")):
    if len(cc) != 2 or not (cc.isascii() and cc.isalpha()):
        raise HTTPException(400, "country must be a two letter code")
    cc = cc.upper()
    s = snap(snapshot)
    if (stubs, p2p, size_by) == DEFAULTS and s is live.snap:
        hit = live.hot.get((cc, mode))
        if hit is None:
            raise HTTPException(404, f"no ASes found for {cc}")
        body, gz, _ = hit
        if "gzip" in request.headers.get("accept-encoding", ""):
            return Response(gz, media_type="application/json", headers={"Content-Encoding": "gzip", "Vary": "Accept-Encoding"})
        return Response(body, media_type="application/json")
    key = (s.name, cc, mode, stubs, p2p, size_by)
    hit = views.get(key)
    if hit is None:
        if not buckets.hit(client_id(request), "compute", COMPUTE_PER_MIN):
            raise HTTPException(429, "too many custom views, try again in a minute")
        if not compute_slots.acquire(timeout=30):
            raise HTTPException(503, "busy, try again shortly")
        try:
            hit = views.get(key)
            if hit is None:
                v = s.country_view(cc, mode=mode, stubs=stubs, p2p=p2p, size_by=size_by)
                hit = (encode(v), len(v["nodes"]))
                views.put(key, hit)
        finally:
            compute_slots.release()
    body, n_nodes = hit
    if not n_nodes:
        raise HTTPException(404, f"no ASes found for {cc}")
    return Response(body, media_type="application/json")


@app.get("/api/compare")
def compare(request: Request, a: str = Query(..., min_length=2, max_length=2), b: str = Query(..., min_length=2, max_length=2),
            snapshot: str | None = None, mode: str = Query("geo", pattern="^(geo|reg)$"),
            size_by: str = Query("users", pattern="^(users|v4)$")):
    """Comparison flow of two countries. Computed on demand, cached, and limited like custom views."""
    for cc in (a, b):
        if not (cc.isascii() and cc.isalpha()):
            raise HTTPException(400, "countries must be two letter codes")
    a, b = a.upper(), b.upper()
    if a == b:
        raise HTTPException(400, "pick two different countries")
    s = snap(snapshot)
    for cc in (a, b):
        if not s.domestic(cc, mode):
            raise HTTPException(404, f"no ASes found for {cc}")
    key = (s.name, "compare", a, b, mode, size_by)
    hit = views.get(key)
    if hit is None:
        if not buckets.hit(client_id(request), "compute", COMPUTE_PER_MIN):
            raise HTTPException(429, "too many custom views, try again in a minute")
        if not compute_slots.acquire(timeout=30):
            raise HTTPException(503, "busy, try again shortly")
        try:
            hit = views.get(key)
            if hit is None:
                v = s.compare(a, b, mode=mode, size_by=size_by)
                hit = (encode(v), len(v["links"]))
                views.put(key, hit)
        finally:
            compute_slots.release()
    return Response(hit[0], media_type="application/json")


@app.get("/api/as/{asn}")
def as_card(asn: int = ApiPath(..., ge=0, le=4_294_967_295, description="32 bit AS number"),
            cc: str | None = Query(None, max_length=2), snapshot: str | None = None,
            mode: str = Query("geo", pattern="^(geo|reg)$")):
    card = snap(snapshot).as_card(asn, cc, mode)
    if card is None:
        raise HTTPException(404, f"AS{asn} not in snapshot")
    return card


@app.get("/api/search")
def search(q: str = Query(..., min_length=1, max_length=80), snapshot: str | None = None):
    return snap(snapshot).search(q)


DIST = Path(os.environ.get("HEADWATERS_FRONTEND", ROOT / "frontend" / "dist"))
if DIST.exists():
    app.mount("/assets", StaticFiles(directory=DIST / "assets"), name="assets")

    @app.get("/{path:path}", include_in_schema=False)
    def spa(path: str):
        if path.startswith("api/"):
            raise HTTPException(404, "no such API route")
        f = DIST / path
        if path and f.is_file() and DIST in f.resolve().parents:
            return FileResponse(f)
        return FileResponse(DIST / "index.html")
