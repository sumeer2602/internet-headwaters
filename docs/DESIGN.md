# Internet Headwaters: design

Status: draft for discussion, Dec 23 2026. Nothing is built yet.

## 1. Goal

Pick a country and see how its networks are arranged: who connects it to the
outside world, who sits in the middle, who sits at the edge, and what each
network is (ISP, university, hosting, government, content). Researchers use it
to plan censorship, performance and measurement work before they start.

Users: Sumeer first. Public later, so every number must show its source and
snapshot date, and every inference must be explainable on click.

Non goals for now: live BGP monitoring, outage detection (IODA and Radar do
this), traceroute collection, physical infrastructure maps.

## 2. Prior tools and the gap

| Tool | Shows | Missing for us |
|---|---|---|
| CAIDA AS Rank | Global and per country rankings by customer cone | Lists only, no graph, no types |
| bgp.he.net, bgp.tools | Per AS upstream graph, prefixes, Tier 1 reachability | One AS at a time |
| Cloudflare Radar | Per AS upstreams and downstreams, traffic, outages | One AS at a time, no hierarchy |
| IHR country hegemony (IIJ) | Country dependency score per AS | Numbers only |
| Qrator national stability | Single AS outage impact per country | One number, details paid |
| Kentik KMI | Country rankings by customers and peering | Commercial |
| IDIDB (ididb.ru) | Country graph, per country AS graph, delete an AS to see impact | Links from RIR whois, Russia centric, no types |
| Internet Yellow Pages | Knowledge graph of about 50 datasets, Cypher | Query tool, not a visual explorer |
| BGPVerse | Global live AS map plus physical layers | Not country centric |
| ASdb, ISOC Pulse, CAIDA CTI paper | Types, resilience index, transit influence metric | Datasets or scores, not explorers |

What nobody combines: a country hierarchy, multi source AS types, operator and
state ownership, chokepoint what-if, measurement coverage, and time diffs in one
place. That is this tool.

A proper related work pass (atlas) happens before the public release.

## 3. Data sources

Checked from workstation on Dec 23 2026.

| Source | Gives | Refresh | Check |
|---|---|---|---|
| CAIDA as-rel2 (serial-2) | p2c and p2p links with inference source | Monthly | OK, latest 20261201 |
| CAIDA ppdc-ases (serial-1) | Customer cone per AS | Monthly | OK, latest 20261201 |
| CAIDA as2org | AS to organisation, siblings | Quarterly | OK, latest 20261201 |
| CAIDA AS classification | transit/access, content, enterprise | Withdrawn | Dropped: CAIDA removed download access. PeeringDB was its ground truth anyway |
| RouteViews pfx2as (CAIDA) | Announced prefixes per origin AS | Daily | OK, latest 20261222 |
| ipinfo lite and ipinfo ASN | Geolocated country per network (lite); name, domain, type (isp, hosting, business, education, government) | Daily | OK with the old token |
| PeeringDB API | info_type, IXP membership, traffic band | Live | OK |
| Stanford ASdb | Industry categories (NAICSlite) | Periodic | Public historical snapshot 2026-03 used; current needs an account |
| State owned ASes (Carisimo et al., IMC 2021) | 984 majority and 301 minority state owned ASes | Archived, 2019 to 2020 | OK on GitHub |
| APNIC AS population | Estimated users per AS per country | Daily | OK |
| RIPE Atlas API | Probes per AS | Live | OK |
| OONI API | Measurement counts per AS | Live | OK |
| IHR hegemony API (ihr.live) | Country dependency scores, used to cross check | Daily | OK, params changed |

Rule: raw downloads are kept as dated files under `data/raw/<source>/<date>/`,
never overwritten, so every snapshot can be rebuilt.

## 4. Core concepts

**Domestic AS.** An AS counts as in country C if C is its registered country,
or if most of its announced addresses geolocate to C. The UI has a toggle, and
ASes where the two disagree get a badge, because this is where many surprises
live (foreign hosting, regional carriers).

**Layers (the hierarchy).** Computed per country on the p2c graph:
1. Foreign upstreams: foreign ASes that are providers of a domestic AS.
2. Gateways: domestic ASes with at least one foreign provider.
3. Backbone: domestic transit ASes below the gateways, ordered by p2c depth
   from the gateways.
4. Edge: domestic ASes with no customers (stubs).

Within a layer, nodes are ordered by customer cone or users. p2p links are
drawn as horizontal edges and can be hidden.

**AS type.** Each source votes (CAIDA class, PeeringDB info_type, ASdb
category, ipinfo type). The node shows the majority type; the AS card shows
every vote, and disagreements are flagged instead of hidden.

**Chokepoint score.** For each domestic AS X: the share of the country's
addresses (or users) whose every provider chain to a foreign AS passes
through X. This is a dominator computation on the p2c graph with a virtual
root above all foreign upstreams, which igraph does fast. It is close in
spirit to CAIDA CTI and IHR hegemony, but explainable: click X and the
dependent ASes light up. IHR hegemony is shown next to it as a cross check.

**What-if.** Remove one or more ASes and recompute which domestic ASes lose
all routes abroad. Same machinery as the chokepoint score.

## 5. Views

1. **Country hierarchy.** The core view. Layered layout as in section 4,
   coloured by type, sized by users or addresses. Siblings can collapse into
   one operator node. State owned operators get a badge.
2. **Flow (Sankey).** Foreign upstream countries, then foreign upstream ASes,
   then gateways, then domestic eyeball networks, with band width set by users
   or addresses. This answers "how does this country reach the world" in one
   picture.
3. **Chokepoints.** Ranked table of chokepoint scores with the what-if
   switch, the IHR score next to ours, and the dependent ASes highlighted in
   the hierarchy view.
4. **AS card.** Providers, peers and customers split into domestic and
   foreign; cone; prefixes; org and siblings; type votes; users; state
   ownership with its source quote; Atlas probes and OONI counts.
5. **Coverage overlay.** Colour the hierarchy by RIPE Atlas probes or OONI
   measurements per AS, so you see which networks you can actually measure
   from and which are dark.
6. **Composition.** Treemap of the country's address space or users by type
   and operator. Shows concentration at a glance.
7. **Time diff (phase 3).** Two snapshots side by side or merged: new and lost
   upstreams, gateways that appeared or disappeared, consolidation.
8. **Matrix (stretch).** Adjacency matrix ordered by layer, for dense
   countries (US, DE, BR) where any node link drawing becomes a hairball.

Every view exports PNG, SVG and CSV, plus GraphML for the graph views.

## 6. Architecture

```
fetchers (one per source) -> data/raw/<source>/<date>/
build step                -> data/snapshots/<YYYYMM>.sqlite  (one file per month)
API (FastAPI)             -> loads the chosen snapshot into igraph in memory,
                             computes per country layers and scores on demand, caches them
frontend (React, Vite, TS)-> Sigma.js (WebGL) for graphs, d3 for Sankey,
                             treemap and matrix
```

- Layered layout is computed server side, so the browser only places nodes.
- Country results are cached per snapshot (they never change once built).
- Python 3.12 venv on workstation; Node 22 for the frontend build.
- Secrets (ipinfo token, PeeringDB key) live in `.env`, never in code.

## 7. Deployment

- Repo and data: `~/research/internet-headwaters` on workstation (data under `data/`,
  git ignored; about 1 GB per year of monthly snapshots).
- App: uvicorn on `127.0.0.1:8100` under a systemd unit.
- Access: `tailscale serve` with HTTPS at
  `https://sumeer-precision-tower-3420.tail6cc133.ts.net`, reachable only from
  Sumeer's tailnet. Not Funnel. Setting this up may need sudo once.
- Refresh: monthly cron after CAIDA publishes, daily for pfx2as and APNIC if
  useful.

## 8. Phases

**Phase 1: data and hierarchy (first usable version)**. Status Dec 24 2026: built.
Snapshot 20261201. PK, IR, US, BT, DE, CN, IN load; US in about 1.6 s in the
browser. 27 tests pass. Served at http://100.66.150.1:8100 (tailscale IP only).
- Fetchers: as-rel2, ppdc, as2org, pfx2as, ipinfo, PeeringDB, APNIC.
- Build one snapshot (20261201).
- Layers, type votes (PeeringDB, ipinfo, ASdb), operator siblings on the card.
- Views 1 and 4, exports (PNG, CSV, GraphML, JSON), shareable URLs.
- Done when PK, IR, US, a tiny country (BT) and a multi gateway country (DE)
  all load, look sane, and US loads in under 5 seconds.
- Left for later in phase 1: collapse siblings into one operator node.

**Phase 1.5: readability and flow (Dec 24 2026, done)**
- Fits 14 and 16 inch laptops: one row top bar with a View menu, Clear filters, tabbed left panel,
  AS card over the canvas, layer names in a left gutter, zoom buttons.
- Rank based node sizes, collision free labels, short operator names, same layer links on focus only.
- Country brief in plain language and the Flow view (view 2 below, pulled forward from phase 2).

**Phase 2: chokepoints and coverage**
- Chokepoint score, what-if, IHR cross check, views 2, 3, 5, 6.
- State owned badges, Atlas and OONI overlays.
- Sanity check against known cases (for example Iran's TIC, Pakistan's
  gateways) and against Qrator's critical AS list.

**Phase 3: time**
- Backfill monthly snapshots (start with the last 5 years), time slider,
  view 7, then the matrix view.

**Before public release**
- Related work pass, data licence check (ipinfo terms, CAIDA AUP, ASdb
  terms), methodology page, rate limiting.

## 9. Known limits (shown in the UI, not hidden)

- CAIDA relationships are inferred and can be wrong, especially for p2p.
- BGP misses many peering links, mostly at IXPs, so p2p is undercounted.
- Geolocation errors move ASes between countries.
- State ownership data is from 2019 to 2020 and not maintained.
- AS level views hide what happens inside an AS (routers, middleboxes).

## 10. Open questions

1. Logo: option B "Source peak" chosen Dec 24 2026 (`frontend/public/logo.svg`; drafts in `docs/logo-options.html`).
2. Gateways: should a domestic AS that only peers abroad (no foreign provider)
   count as a gateway? Today only ASes with no providers at all do.

Answered Dec 24: ipinfo token is the old one; ASdb uses the public 2026-03
snapshot; domestic means geolocated majority.
