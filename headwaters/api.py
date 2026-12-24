"""HTTP API and static frontend.

Run: uvicorn headwaters.api:app --host 127.0.0.1 --port 8100
"""
from __future__ import annotations

import json
import os
import threading
from functools import lru_cache
from pathlib import Path

from fastapi import FastAPI, HTTPException, Query
from fastapi import Path as ApiPath
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles

from .config import ROOT
from .country import Snapshot, available_snapshots

app = FastAPI(title="Internet Headwaters", version="0.1.0")
app.add_middleware(GZipMiddleware, minimum_size=2048)


@app.on_event("startup")
def _preload() -> None:
    # Load the newest snapshot in the background so the first visitor does not wait for it.
    def warm():
        try:
            snap()
        except Exception:  # noqa: BLE001  (no snapshot yet: the API answers 503 until one is built)
            pass
    threading.Thread(target=warm, daemon=True).start()

_lock = threading.Lock()
_snaps: dict[str, Snapshot] = {}
MAX_LOADED = 2


def snap(name: str | None = None) -> Snapshot:
    names = available_snapshots()
    if not names:
        raise HTTPException(503, "no snapshot built yet")
    name = name or names[-1]
    if name not in names:
        raise HTTPException(404, f"unknown snapshot {name}")
    with _lock:
        if name not in _snaps:
            if len(_snaps) >= MAX_LOADED:
                _snaps.pop(next(iter(_snaps)))
                _view.cache_clear()
            _snaps[name] = Snapshot.load(name)
        return _snaps[name]


@lru_cache(maxsize=256)
def _view(name: str, cc: str, mode: str, stubs: str, p2p: bool, size_by: str) -> tuple[bytes, int]:
    """Country view serialised once. FastAPI's default encoder walks big dicts slowly (seconds for the US)."""
    v = snap(name).country_view(cc, mode=mode, stubs=stubs, p2p=p2p, size_by=size_by)
    return json.dumps(v, separators=(",", ":"), allow_nan=False).encode(), len(v["nodes"])


@app.get("/api/meta")
def meta(snapshot: str | None = None):
    s = snap(snapshot)
    return {"snapshot": s.name, "snapshots": available_snapshots(), **s.meta}


@app.get("/api/countries")
def countries(snapshot: str | None = None, mode: str = Query("geo", pattern="^(geo|reg)$")):
    return snap(snapshot).country_list(mode)


@app.get("/api/country/{cc}")
def country(cc: str, snapshot: str | None = None,
            mode: str = Query("geo", pattern="^(geo|reg)$"),
            stubs: str = Query("bundle", pattern="^(bundle|all|none)$"),
            p2p: bool = True,
            size_by: str = Query("users", pattern="^(users|v4)$")):
    if len(cc) != 2 or not (cc.isascii() and cc.isalpha()):
        raise HTTPException(400, "country must be a two letter code")
    s = snap(snapshot)
    body, n_nodes = _view(s.name, cc.upper(), mode, stubs, p2p, size_by)
    if not n_nodes:
        raise HTTPException(404, f"no ASes found for {cc.upper()}")
    return Response(content=body, media_type="application/json")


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
        f = DIST / path
        if path and f.is_file() and DIST in f.resolve().parents:
            return FileResponse(f)
        return FileResponse(DIST / "index.html")
