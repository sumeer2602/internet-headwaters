<p align="center">
  <img src="frontend/public/logo.svg" width="72" height="72" alt="Internet Headwaters logo" />
</p>

<h1 align="center">Internet Headwaters</h1>

<p align="center">
  See how a country's networks reach the rest of the internet, layer by layer.<br />
  <a href="https://internet-headwaters.sumeer.net"><b>internet-headwaters.sumeer.net</b></a>
</p>

<p align="center">
  <a href="https://github.com/sumeer2602/internet-headwaters/actions/workflows/ci.yml"><img src="https://github.com/sumeer2602/internet-headwaters/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/code-MIT-blue.svg" alt="MIT licence" /></a>
  <img src="https://img.shields.io/badge/data-refreshed%20weekly-brightgreen.svg" alt="Data refreshed weekly" />
</p>

![Pakistan in the hierarchy view](docs/img/hierarchy-pk.png)

Pick a country. Internet Headwaters draws its autonomous systems (ASes) as a hierarchy:
the foreign networks it buys transit from, the domestic gateways that connect to them, the
backbone below, and the edge networks that serve users. Every network shows what kind of
organisation runs it, how many users and addresses it has, whether a state owns it, and where
its data sources disagree. A second view turns the same graph into a flow from foreign countries
down to domestic networks, so you can see in one picture how the country reaches the world.

It is built from public data: CAIDA AS relationships, RouteViews, IPinfo Lite, PeeringDB,
Stanford ASdb, APNIC user estimates and a dataset of state owned ASes. The data refreshes every week.

## Why this tool

Researchers who study censorship, performance or measurement in a country first need to know how
that country's internet is built. Which networks connect it to the outside world? How many are
there, and who owns them? Where do the users sit? Today this takes days of stitching datasets
together by hand.

Good tools exist, but each shows one slice. bgp.he.net, bgp.tools and Cloudflare Radar show one AS
at a time. CAIDA AS Rank and IHR give rankings and scores. ASdb gives AS types. None of them draws a
whole country as a hierarchy with types, users, ownership and source disagreements together, and
lets you click through it.

Internet Headwaters fills that gap. To our knowledge it is the first public, open source tool that
puts these layers on one screen for every country:

- **The hierarchy itself.** Foreign upstreams, gateways, backbone depth and edge, computed per country.
- **Who runs each network.** Access ISP, transit, hosting, education, government or enterprise, voted
  from three sources, with disagreements flagged instead of hidden.
- **State ownership** on every network that has it, with the source quote.
- **Where users are.** APNIC user estimates and geolocated address space per network.
- **A dependence flow.** The share of the country's users behind each exit network and each foreign
  upstream country.

Who uses it, and how:

| Who | What they get |
|---|---|
| Censorship researchers | The gateways where national filtering can happen, and how concentrated they are |
| Measurement researchers | Which networks matter most, so vantage points and targets can be chosen before a study |
| Performance researchers | Which foreign transit a country leans on, and how long its domestic chains are |
| Policy, civil society, journalists | A plain language brief of a country's dependence on a few operators or foreign countries |
| Network operators | A view of a market: who buys from whom, and who peers |
| Teachers and students | A concrete picture of how the internet is stitched together |

More in [docs/MOTIVATION.md](docs/MOTIVATION.md), including a comparison with existing tools.

## What you see

| View | Shows |
|---|---|
| **Hierarchy** | Layered graph: foreign upstreams, gateways, backbone by depth, edge. Each layer sits in its own band, marked by rulers that zoom with the graph. Colour by type or layer, size by users or addresses, optional edge bundling. |
| **Flow** | Sankey diagram: foreign countries, foreign upstreams, exit networks, domestic networks. |
| **Comparison** | Two countries in one flow: each one's exit networks on its side, the foreign upstreams they reach in the middle, split into those only one uses and those both use. Shows how much of one country leaves through the other's networks. |
| **Brief** | Plain language summary: exit networks and their shares, state owned share, main foreign countries. |
| **AS card** | Click any network: type votes per source, users, addresses, cone, geolocation, providers, peers, customers, sibling ASes, state ownership with its source. |
| **Exports** | PNG (or SVG for the flow), CSV, GraphML and JSON for every country view. |

The URL holds the whole state (for example `?cc=PK&view=flow&as=17557`), so any view can be shared.
A visit without a country in the URL opens on the visitor's own country (see [ARCHITECTURE.md](docs/ARCHITECTURE.md#visitor-country)).

| Flow view | AS card |
|---|---|
| ![Flow view](docs/img/flow-pk.png) | ![AS card](docs/img/card-ir.png) |

![Afghanistan compared with Pakistan](docs/img/compare-af-pk.png)

## Quick start

You need Python 3.10 or newer, Node 20 or newer, about 1 GB of disk and a free
[IPinfo Lite token](https://ipinfo.io/signup).

```bash
git clone https://github.com/sumeer2602/internet-headwaters.git
cd internet-headwaters
python3 -m venv .venv && .venv/bin/pip install -r requirements-dev.txt
cp .env.example .env                   # then put your IPINFO_TOKEN in it
.venv/bin/python -m headwaters.fetch   # downloads about 85 MB into data/raw/
.venv/bin/python -m headwaters.build   # about 30 s, writes data/snapshots/<date>.sqlite
(cd frontend && npm ci && npm run build)
.venv/bin/uvicorn headwaters.api:app --port 8100
```

Open http://127.0.0.1:8100. For frontend work with hot reload, keep uvicorn running and run
`npm run dev` in `frontend/`. Running it as a service, the weekly refresh and putting it online are in
[docs/SELF_HOSTING.md](docs/SELF_HOSTING.md).

## Documentation

| Document | What it covers |
|---|---|
| [docs/MOTIVATION.md](docs/MOTIVATION.md) | Why the tool exists, existing tools, who it is for, example questions |
| [docs/METHODOLOGY.md](docs/METHODOLOGY.md) | Every definition and model: domestic AS, layers, bundles, types, users, the flow model, layout, validation, limits |
| [docs/DATASETS.md](docs/DATASETS.md) | Each data source: what it gives, how it is fetched and used, its terms and how to cite it |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Frameworks, code map, data flow, snapshot schema, API reference, caching and limits |
| [docs/SELF_HOSTING.md](docs/SELF_HOSTING.md) | Setup, service, weekly refresh, monitoring, public hosting, settings |
| [docs/ROADMAP.md](docs/ROADMAP.md) | What is done, what is planned, open questions |
| [CONTRIBUTING.md](CONTRIBUTING.md) | Dev setup, tests, how to add a data source or a view, pull request checklist |

## Repository layout

| Path | What it is |
|---|---|
| `headwaters/` | Python package: fetch, build, country engine, type votes, API, checks, weekly refresh |
| `frontend/` | React, TypeScript and Sigma.js app (`src/`), unit tests (`tests/`), browser tests (`e2e/`) |
| `tests/` | pytest: synthetic topologies, type mapping, API, public hardening, the refresh pipeline |
| `scripts/` | `refresh.sh` (weekly cron), `smoke.py` (timings), `sync.sh` (copy code to a server) |
| `deploy/` | systemd user unit and the optional Cloudflare Tunnel compose file |
| `docs/` | The documents above, screenshots and logo drafts |
| `data/` | Raw downloads and snapshots (git ignored, created by `fetch` and `build`) |

## Tests

```bash
.venv/bin/python -m pytest -q --ignore tests/test_exhaustive.py --ignore tests/test_refresh.py  # fast, seconds
.venv/bin/python -m pytest -q                       # everything, about 4 minutes with a snapshot and raw data
cd frontend && npm test                             # 70 unit and component tests
npx playwright install chromium && npm run e2e      # 23 browser tests against a local server
```

Tests that need a real snapshot or raw data skip themselves when it is missing, so a fresh clone
passes. Details in [CONTRIBUTING.md](CONTRIBUTING.md#tests).

## Data, licence and attribution

The code is under the [MIT licence](LICENSE). The data is not part of this repository and stays under
each provider's terms (see [docs/DATASETS.md](docs/DATASETS.md)). If you publish a site or a paper built
on it, credit the sources:

CAIDA AS Relationships, AS Organizations and RouteViews Prefix to AS (CAIDA UCSD); IP address data
powered by [IPinfo](https://ipinfo.io) (CC BY-SA 4.0); [PeeringDB](https://www.peeringdb.com);
Stanford [ASdb](https://asdb.stanford.edu) (Ziv et al., IMC 2021); APNIC Labs AS population estimates;
state owned ASes (Carisimo et al., IMC 2021, CC BY 4.0).

Relationships are inferred from BGP and are sometimes wrong. Peering is undercounted. Geolocation
moves some networks to the wrong country. The flow view is a model of dependence, not measured traffic.
[docs/METHODOLOGY.md](docs/METHODOLOGY.md#limits) lists every known limit.

## Citing

If you use Internet Headwaters in research, please cite it (GitHub shows a "Cite this repository"
button, from [CITATION.cff](CITATION.cff)) and the datasets you rely on.

## Contributing

Contributions are welcome: bug reports, data problems, new views, new data sources and docs.
Start with [CONTRIBUTING.md](CONTRIBUTING.md) and the [roadmap](docs/ROADMAP.md). Please follow the
[code of conduct](CODE_OF_CONDUCT.md). Report security issues privately as described in
[SECURITY.md](SECURITY.md).

Built by [Sumeer Ahmad](https://sumeer.net) at the University of British Columbia.
