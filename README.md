# Internet Headwaters

Country level AS topology explorer. Pick a country and see how its networks are
arranged in layers: foreign upstreams, gateways, the domestic backbone and the
edge. Each network shows its type (access ISP, transit, hosting, education,
government, enterprise), its users and address space, whether a state owns it,
and where its sources disagree.

Status: phase 1 (hierarchy view, AS card, exports) runs on workstation.
Plan and design: `docs/DESIGN.md`.

## Layout

| Path | What it is |
|---|---|
| `headwaters/config.py` | Paths (`data/raw`, `data/snapshots`) and `.env` loading |
| `headwaters/fetch.py` | Downloads raw datasets into `data/raw/<source>/<date>/`, never overwrites |
| `headwaters/build.py` | Builds one snapshot `data/snapshots/<CAIDA date>.sqlite` from raw files |
| `headwaters/astypes.py` | Maps PeeringDB, ipinfo and ASdb labels to one type vocabulary and votes |
| `headwaters/country.py` | Loads a snapshot in memory; country layers, stub bundles, layout, AS card |
| `headwaters/api.py` | FastAPI app: JSON API plus the built frontend |
| `frontend/` | React + Vite + Sigma.js (WebGL) app |
| `tests/` | pytest: synthetic topology, type mapping, API against the real snapshot |
| `scripts/smoke.py` | Builds several countries and prints counts and timings |
| `scripts/refresh.sh` | Monthly job: fetch, build, restart the service |
| `scripts/sync.sh` | Pushes code from an edit mirror to workstation (not needed when editing on workstation) |
| `deploy/internet-headwaters.service` | systemd user unit (uvicorn on 127.0.0.1:8100) |
| `data/` | Raw downloads, snapshots, refresh log (git ignored) |
| `.env` | `IPINFO_TOKEN=...` (git ignored) |

## Setup (workstation)

```bash
cd ~/research/internet-headwaters
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
echo "IPINFO_TOKEN=<token>" > .env && chmod 600 .env
.venv/bin/python -m headwaters.fetch          # about 85 MB
.venv/bin/python -m headwaters.build          # about 25 s, writes data/snapshots/<date>.sqlite
(cd frontend && npm install && npm run build)
```

## Run

As a service (already installed, survives logout because linger is on):

```bash
systemctl --user status internet-headwaters
systemctl --user restart internet-headwaters     # after a new build or code change
journalctl --user -u internet-headwaters -f
```

By hand: `.venv/bin/uvicorn headwaters.api:app --host 100.66.150.1 --port 8100`.
Frontend dev server with hot reload: `cd frontend && npm run dev` (proxy target in `vite.config.ts`).

Open from any tailnet device: http://100.66.150.1:8100 (bound to the tailscale IP only,
so it is not reachable on workstation's public address).

## Data refresh

`scripts/refresh.sh` runs from crontab on the 5th of each month at 09:00 ET
(CAIDA publishes monthly). Manual: `.venv/bin/python -m headwaters.fetch` then
`.venv/bin/python -m headwaters.build`, then restart. List what is on disk:
`.venv/bin/python -m headwaters.fetch --list`.

## Tests

Backend (pytest, about 2 minutes; the exhaustive file builds every country in both modes):

```bash
.venv/bin/python -m pytest -q                         # all 80 tests
.venv/bin/python -m pytest -q --ignore tests/test_exhaustive.py   # quick run, a few seconds
PYTHONPATH=. .venv/bin/python scripts/smoke.py PK IR US BT DE
```

| File | What it covers |
|---|---|
| `tests/test_country.py` | Layers, bundles, stub modes, hidden upstreams, layout, AS card, search on a synthetic topology |
| `tests/test_flow.py` | Flow model: equal split shares, conservation, cycles, empty countries |
| `tests/test_astypes.py` | Type mapping from PeeringDB, ipinfo, ASdb and the vote |
| `tests/test_api.py` | API on the real snapshot, bad inputs |
| `tests/test_exhaustive.py` | Every country, every parameter combination, every AS card in three countries, search fuzzing, path traversal, parallel requests |

Frontend (from `frontend/`):

```bash
npm test                 # vitest: 44 unit and component tests (jsdom)
npx playwright install chromium   # once per machine
npm run e2e              # playwright: 18 end to end tests, starts its own server on 8111
BASE_URL=http://100.66.150.1:8100 npm run e2e   # same tests against the live deployment
```

Unit tests (`frontend/tests/unit/`) cover URL state, filters, panel width, name shortening, number
formats, CSV and GraphML export (round trip, hostile names, XML control characters), edge bundling
geometry, and every component (brief, panel tabs, top bar menus, search, AS card, flow).
End to end tests (`frontend/e2e/app.spec.ts`) click through every control in a real browser and fail
on any console error: country picker, every View option, Clear filters, search, node clicks and hover,
stub bundles, panel tabs and type highlight, flow view, every export, edge bundling, panel drag and
reset, zoom and pan, deep links, a bad country, rapid switching, load time, and 13, 14 and 16 inch layouts.

## Using the app

- Top bar: country, **View** menu (geolocated or registered country, stub bundling, node size, colour, peering links,
  bundled provider links), **Clear filters** (resets view settings, type highlight and selection; keeps the country), search, export.
- Canvas: **Hierarchy** (layered graph) or **Flow** (Sankey: foreign countries, foreign upstreams, exit networks,
  domestic networks). The flow is a model: each network's users are split equally across its providers.
  **Edge bundling** (button on the canvas) draws provider links as curves that share a trunk per provider.
- Colour by **Type** shows what a network is (access ISP, transit, hosting, education, government, enterprise).
  Colour by **Layer** shows where it sits (foreign upstream, gateway, backbone depth, edge).
- Left panel tabs: Brief (plain language summary and stats), Types (click to highlight), Gateways, Upstreams.
  Drag its right edge to resize (remembered per browser), double click the edge to reset, « to hide.
- URL keeps the state (`?cc=PK&view=flow&as=17557`), so links can be shared.

## API

| Endpoint | Returns |
|---|---|
| `GET /api/meta` | Snapshot name, list of snapshots, raw file per source |
| `GET /api/countries?mode=geo\|reg` | Countries with their number of ASes |
| `GET /api/country/{CC}?mode=geo\|reg&stubs=bundle\|all\|none&p2p=true&size_by=users\|v4` | Nodes with layout, edges, layers, stats, plus `brief` (exit networks and their shares, main foreign upstreams and countries) and `flow` (Sankey nodes and links) |
| `GET /api/as/{asn}?cc=PK&mode=geo` | AS card: types per source, geolocation, users, neighbours split domestic and foreign, siblings, state ownership |
| `GET /api/search?q=` | ASN or name search |

## Data sources

CAIDA AS relationships (serial-2), customer cones (serial-1 ppdc), AS to
organisation; RouteViews prefix to AS (via CAIDA); ipinfo lite (geolocated
country per network) and ipinfo ASN (type); PeeringDB (type, IXPs); Stanford
ASdb (2026-03 public snapshot); state owned ASes (Carisimo et al., IMC 2021,
archived); APNIC AS population (users). See `docs/DESIGN.md` for limits.
