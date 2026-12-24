# Roadmap

Items marked **good first issue** are self contained and a good way to start. Open an issue before
starting anything large so we can agree on the approach.

## Done

**Data and hierarchy (December 2026)**
- Fetchers for eight sources, dated raw files, one SQLite snapshot per build.
- Domestic AS by geolocation or registration; layers; stub bundles; hidden minor foreign upstreams.
- Type vote from PeeringDB, IPinfo and ASdb, with disagreement flags; state ownership; siblings.
- Hierarchy view, AS card, search, exports (PNG, CSV, GraphML, JSON), shareable URLs.

**Readability and flow (December 2026)**
- Layout that fits 13 to 16 inch laptops; tabbed side panel that can be resized; Clear filters.
- Rank based node sizes, labels without overlap, short operator names.
- Plain language Brief and the Flow (Sankey) view with SVG export.
- Edge bundling.
- Layer bands with rulers that zoom with the graph, larger layer titles, Helvetica font stack.
- Open on the visitor's country (from Cloudflare's country header) when the URL names none.
- Comparison flow of two countries: shared and one sided foreign upstreams, dependence on each other.

**Public release (December 2026)**
- Hardened API for anonymous traffic, data attribution, weekly validated refresh with hot swap.
- 105 backend tests, 70 frontend unit tests, 23 browser tests.

## Next: chokepoints and coverage

- **Chokepoint score.** For each domestic AS X, the share of the country's users whose every
  provider chain abroad passes through X. A dominator computation on the provider graph with a
  virtual root above the foreign upstreams. Click X and the dependent networks light up.
- **What if.** Remove one or more ASes and show which domestic networks lose every route abroad.
- **IHR cross check.** Show IHR AS hegemony next to the chokepoint score.
- **Coverage overlay.** Colour the hierarchy by RIPE Atlas probes or OONI measurements per AS, to
  see which networks can be measured from and which are dark.
- **Composition view.** Treemap of users or addresses by type and operator.
- **Operator view.** Collapse sibling ASes into one operator node.
- Sanity checks against known cases (for example the gateways of Iran and Pakistan) and published
  lists of critical ASes.

## Later: time

- Backfill monthly snapshots for the last five years.
- A time slider and a diff view: new and lost upstreams, gateways that appeared or disappeared,
  consolidation.
- An adjacency matrix view for dense countries where any node link drawing becomes a hairball.

## Smaller improvements

- **good first issue:** support `X-Forwarded-For` from trusted proxies in `client_id()` (`headwaters/api.py`),
  so the rate limit works behind nginx or Caddy.
- **good first issue:** a "copy link" button that copies the current URL.
- **good first issue:** show the snapshot's CAIDA month next to the snapshot date in the panel.
- **good first issue:** keyboard navigation in the gateway and upstream lists.
- IPv6: geolocated IPv6 space per AS next to IPv4.
- A mobile layout (today the app targets laptop and desktop screens).
- Translations of the interface and the Brief.
- A command line export: `python -m headwaters.export PK --format csv`.

## Open questions

- Should a domestic AS that only peers abroad (no foreign provider, but it has providers at home)
  count as a gateway? Today it does not.
- Should minority state ownership be shown? The source dataset lists it separately.
- How should the flow model weigh backup links? Equal splitting overstates them.
