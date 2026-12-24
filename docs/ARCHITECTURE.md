# Architecture

## Overview

```
                    weekly (cron)                                   per request
 ┌──────────┐   ┌─────────────┐   ┌──────────────┐   ┌───────────────────────────┐   ┌──────────────┐
 │ sources  │──▶│ fetch.py    │──▶│ build.py     │──▶│ api.py + country.py       │──▶│ frontend     │
 │ (8 public│   │ data/raw/   │   │ data/        │   │ snapshot in memory,       │   │ React, Sigma │
 │ datasets)│   │ <src>/<dt>/ │   │ snapshots/   │   │ precomputed country views │   │ d3-sankey    │
 └──────────┘   └─────────────┘   │ <date>.sqlite│   └───────────────────────────┘   └──────────────┘
                                  └──────┬───────┘              ▲
                                         │ checks.py passes     │ hot swap, no restart
                                         └──────────────────────┘
```

The heavy work happens once per snapshot. The API loads the newest snapshot into plain Python
dictionaries, builds every country's default view, and keeps them gzipped in memory. A request for
a default view is a dictionary lookup. Other combinations of settings are computed on demand and
cached. The browser receives positions already laid out and only draws.

## Frameworks and why

| Layer | Choice | Why |
|---|---|---|
| Backend language | Python 3.10+ | The measurement community's language; easy to read for contributors |
| HTTP | [FastAPI](https://fastapi.tiangolo.com) on [uvicorn](https://www.uvicorn.org) | Typed parameters with validation for free, OpenAPI docs at `/api/docs` |
| Storage | SQLite, one file per snapshot | No server to run; a snapshot is a single file you can copy, inspect or diff |
| Graph engine | Plain dicts and lists in `country.py` | The graph (about 750k links) fits in memory; a view takes milliseconds to a second; no heavy dependency |
| Downloads | requests | Simple, streamed downloads |
| Frontend | [React 18](https://react.dev), TypeScript (strict), [Vite 5](https://vitejs.dev) | Common, fast builds, typed contracts with the API |
| Graph drawing | [Sigma.js 3](https://www.sigmajs.org) (WebGL) with [graphology](https://graphology.github.io) | Draws the US view (about 4,700 nodes and 28,000 links) smoothly in a browser |
| Flow drawing | [d3-sankey](https://github.com/d3/d3-sankey) | Standard Sankey layout, rendered as SVG so it exports cleanly |
| Exports | `@sigma/export-image`, hand written CSV, GraphML and SVG | No server work for exports |
| Tests | pytest, vitest with Testing Library and jsdom, Playwright | Unit, component and real browser tests |

There is no database server, no queue and no build step on the server besides `npm run build`.

## Code map

### Backend (`headwaters/`)

| Module | Role |
|---|---|
| `config.py` | Paths (`HEADWATERS_ROOT`, `HEADWATERS_DATA`) and `.env` loading |
| `fetch.py` | One resolver per source returns `(url, date, filename)`; `fetch()` streams it to `data/raw/<source>/<date>/`; `latest_on_disk()` |
| `build.py` | Parsers for each raw format, the type vote per AS, writes the snapshot SQLite file atomically |
| `astypes.py` | Maps each source's labels to the seven types and runs the vote |
| `country.py` | `Snapshot`: loads a snapshot, `country_view()`, `as_card()`, `search()`, the flow model and the layout |
| `checks.py` | `check_view()` invariants and `validate()`, the gate for a new snapshot |
| `refresh.py` | The weekly pipeline: fetch, build to staging, validate, move live, wait for the swap, prune, status file |
| `api.py` | FastAPI app: routes, the live snapshot and its hot swap, precomputed views, rate limits, security headers, static frontend |

### Frontend (`frontend/src/`)

| File | Role |
|---|---|
| `main.tsx`, `App.tsx` | Entry point; app state, data loading, URL sync, resizable side panel, keyboard |
| `state.ts` | Pure functions for URL state, active filters, Clear filters and panel width (unit tested) |
| `api.ts` | Typed API client with retry on network drops |
| `types.ts` | Types shared with the API responses |
| `components/TopBar.tsx` | Country picker, View menu, Clear filters, search, export menu |
| `components/Summary.tsx` | Left panel: Brief, Types, Gateways, Upstreams tabs, data sources, attribution |
| `components/BriefText.tsx` | The plain language brief |
| `components/GraphView.tsx` | The Sigma hierarchy: colours, sizes, labels, hover and focus, layer gutter, bundled edges, zoom |
| `components/Flow.tsx` | The Sankey flow view |
| `components/CompareFlow.tsx` | The comparison flow of two countries |
| `compareLayout.ts` | Layout of the comparison flow: boxes, ribbons, shared scale (unit tested) |
| `components/AsCard.tsx` | The AS card drawer |
| `bundling.ts` | Edge bundling geometry |
| `rulers.ts` | Layer bands and their rulers (one band per layer, tiling the drawing) |
| `font.ts` | The font stack shared by the page, canvas labels and SVG export |
| `colors.ts`, `names.ts` | Colour schemes, number formats, short operator names |
| `export.ts` | PNG, SVG, CSV, GraphML and JSON exports |

## Snapshot schema

One SQLite file per snapshot, `data/snapshots/<YYYYMMDD>.sqlite` (a second build on the same day
gets a letter: `20261224a`).

| Table | Columns |
|---|---|
| `meta` | `snapshot`, `caida_date`, `built_at`, `sources` (JSON: source key to the raw file used) |
| `asn` | One row per AS: `asn`, `name`, `domain`, `org_id`, `org_name`, `reg_cc`, `geo_cc`, `geo_share`, `v4_geo`, `v4_announced`, `n_prefixes`, `cone`, `type`, `type_disagree`, `type_ipinfo`, `type_peeringdb`, `type_asdb`, raw source labels, `pdb_traffic`, `pdb_scope`, `website`, `n_ixps`, `state_owned`, `so_owner_cc`, `so_quote`, `so_url`, `so_conglomerate` |
| `rel` | `a`, `b`, `rel` (`-1`: a is provider of b; `0`: peers), `src` |
| `geo` | `asn`, `cc`, `v4`: IPv4 addresses of the AS geolocated to each country |
| `users` | `asn`, `cc`, `users`, `pct_cc` from APNIC |
| `country` | `cc`, `name` |

You can open a snapshot with any SQLite client, for example:

```sql
SELECT asn, name, type, state_owned FROM asn WHERE geo_cc = 'PK' ORDER BY cone DESC LIMIT 10;
```

## API

All endpoints are `GET`, return JSON and are documented live at `/api/docs`.

| Endpoint | Parameters | Returns |
|---|---|---|
| `/api/health` | | `ok`, live `snapshot`, `built_at`, `age_days`, `caida_date`, `views_ready` |
| `/api/whereami` | | `cc`: the visitor's country, or `null` (see [visitor country](#visitor-country)) |
| `/api/meta` | | Snapshot name, the raw file per source |
| `/api/countries` | `mode=geo\|reg` | Countries with their number of ASes |
| `/api/country/{CC}` | `mode=geo\|reg`, `stubs=bundle\|all\|none`, `p2p=true\|false`, `size_by=users\|v4` | The country view (below) |
| `/api/compare` | `a`, `b` (two different country codes), `mode`, `size_by` | The comparison flow: `a` and `b` summaries (exit concentration, state owned exits, `via_other_share`, `shared_share`), `exits` per side, `middle` upstreams with `a_share`, `b_share`, `group` and `home`, and `links` per side |
| `/api/as/{asn}` | `cc` (context country), `mode` | The AS card: every `asn` column, `geo_top`, `users` per country, `providers`, `customers`, `peers` (each with `domestic`), `siblings` |
| `/api/search` | `q` (1 to 80 characters) | Up to 20 ASes by number or name, largest cone first |

A country view has:

- `nodes`: `id`, `kind` (`as` or `bundle`), `asn`, `name`, `layer` (`foreign`, `gateway`, `backbone<N>`,
  `edge`), `type`, `users`, `v4`, `cone`, `foreign`, `flags`, `x`, `y`, `size`, `share`; bundles add
  `members`, `member_briefs`, `primary`, `type_mix`, `n_state_owned`.
- `edges`: `source`, `target`, `rel` (`p2c` or `p2p`), `w` (AS links merged into it).
- `layers`: `key`, `name`, `y`, `rows`, `count`.
- `stats`: counts of domestic ASes, gateways, transit, stubs, foreign upstreams (drawn and hidden),
  bundles, nodes, links, users, addresses, maximum depth.
- `flow`: `metric`, `total`, `nodes` (`id`, `col` 0 to 3, `asn`, `name`, `cc`, `type`) and `links`
  (`source`, `target`, `value`).
- `brief`: `exits`, `n_exits`, `top3_share`, `foreign_top`, `foreign_cc`, `no_foreign_share`,
  `state_owned_exit_share`.

Status codes: `400` for a malformed country code, `404` for an unknown country, AS or route, `422` for
invalid parameters, `429` when a client goes over its limits (with `Retry-After`), `503` while no
snapshot exists.

## Serving model

- **One process, one worker.** The snapshot takes about 450 MB in memory and the precomputed
  views about 65 MB. One worker keeps limits and caches consistent. Throughput comes from the
  precomputed views, not from more processes.
- **Precomputed views.** For every country and both modes, the default view is serialised once and
  gzipped (about 20 s per snapshot). These are served directly with `Content-Encoding: gzip`.
- **On demand views.** Other settings and comparisons are computed with at most two at a time, cached (512 views,
  least recently used first out), and limited to 30 new computations per client per minute.
- **Rate limit.** 600 API requests per client per minute. Behind a trusted proxy the client is taken
  from `CF-Connecting-IP`; the header is ignored from any other address.
- **Hot swap.** A watcher thread checks `data/snapshots/` every minute. When a newer file appears it
  loads it, precomputes its views, then swaps it in. Requests keep being served from the old snapshot
  until the swap.
- **Headers.** `Content-Security-Policy`, `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`,
  `Permissions-Policy` and HSTS on every response. Hashed assets are cached for a year, pages are
  revalidated, API answers are cacheable for 15 minutes.
- **Only the live snapshot** is served unless `HEADWATERS_ALLOW_OLD=1`, because loading another one
  costs memory and seconds.

## Frontend state

Everything that defines a view lives in the URL, so links can be shared and the back button works:

| Parameter | Values | Default |
|---|---|---|
| `cc` | two letter country code | the visitor's country, else `PK` |
| `mode` | `reg` (registered country) | geolocated |
| `stubs` | `all`, `none` | bundled |
| `p2p` | `0` hides domestic peering | shown |
| `size` | `v4` (addresses) | users |
| `color` | `layer` | type |
| `view` | `flow` | hierarchy |
| `bundle` | `1` turns on edge bundling | off |
| `vs` | a second country code: the Flow view becomes a comparison | none |
| `as` | an AS number: opens its card | none |

The side panel width is stored per browser in `localStorage`.

### Visitor country

When the URL names no country, the app asks `/api/whereami` and opens on the answer. On a site behind
Cloudflare, every request carries a `CF-IPCountry` header with Cloudflare's guess of the visitor's
country. The API reads it only when the request comes from a trusted proxy
(`HEADWATERS_TRUSTED_PROXIES`), ignores unknown (`XX`) and Tor (`T1`) values, and answers `null` for
countries without networks in the snapshot. The answer is marked `no-store` and nothing is logged or
kept. The app waits at most 1.5 s for it and falls back to Pakistan. Without Cloudflare (local runs,
a private network) the header is absent, so the fallback applies. Once the app has chosen, the
country goes into the URL, so a shared link shows everyone the same view.

## Performance (December 2026 snapshot, one 8 core server)

| Step | Time |
|---|---|
| Fetch all sources | about 1 to 2 minutes, network bound |
| Build a snapshot | about 25 s |
| Validate a snapshot | about 15 s |
| Load and precompute all views | about 20 s |
| Default country view, any country | under 0.1 s (precomputed) |
| United States view with custom settings, first time | about 1 s |
| US hierarchy drawn in the browser | about 1.5 s on a laptop |
