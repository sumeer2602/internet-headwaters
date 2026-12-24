# Methodology

This page defines every term the interface uses and every model behind a number. The code that
implements each part is named so you can check it. If the code and this page ever disagree, the
code wins and this page has a bug: please open an issue.

Contents: [pipeline](#pipeline) · [domestic AS](#domestic-as) · [layers](#layers) ·
[foreign upstreams](#foreign-upstreams) · [stub bundles](#stub-bundles) · [links](#links) ·
[AS types](#as-types) · [users and addresses](#users-and-addresses) · [state ownership](#state-ownership) ·
[other fields](#other-fields) · [flow model](#flow-model) · [brief](#brief) · [layout](#layout) ·
[comparison](#comparison) · [edge bundling](#edge-bundling) · [validation](#validation) · [limits](#limits)

## Pipeline

```
fetch    headwaters/fetch.py    one dated raw file per source under data/raw/<source>/<date>/
build    headwaters/build.py    one SQLite snapshot: every AS with its attributes, every link, geolocation, users
load     headwaters/country.py  the snapshot in memory as provider, customer and peer lists
view     Snapshot.country_view  per country: layers, bundles, links, layout, flow, brief
serve    headwaters/api.py      JSON API plus the built frontend
draw     frontend/              Sigma.js (WebGL) for the hierarchy, d3-sankey for the flow
```

A snapshot is named by its build date. It records the exact raw file used for every source, so any
number can be traced back. The December 2026 snapshot holds 124,159 ASes and 745,427 links
across 240 countries.

## Domestic AS

A country view starts from the set of ASes that belong to that country. There are two definitions,
and the View menu switches between them.

- **Geolocated (default).** The country where most of the AS's IPv4 addresses geolocate, according
  to IPinfo Lite. Addresses are counted per prefix, so an AS with a /16 in Pakistan and a /24 in the
  UAE counts as Pakistani. ASes with no geolocated addresses fall back to the registered country.
- **Registered.** The country of the organisation that holds the AS, from CAIDA AS to Organization.
  If CAIDA has no record, the country from IPinfo's ASN database is used.

The two often differ for hosting companies, regional carriers and multinationals. Those ASes get a
`reg_geo_mismatch` flag.

Only ASes that appear in CAIDA's relationship graph are drawn. An AS with no inferred link has no
place in a hierarchy.

Code: `build.py` (geo_cc, reg_cc), `Snapshot.domestic`.

## Layers

Every domestic AS gets one role, from its links in CAIDA's relationship graph:

| Role | Rule |
|---|---|
| **Stub** (edge) | It has no customers at all. |
| **Gateway** | It has customers, and at least one provider is foreign. Also a gateway: an AS with customers and no providers at all (a domestic root), whether or not it peers abroad. |
| **Transit** (backbone) | It has customers, it has providers, and all its providers are domestic. |

Transit ASes are then given a **depth**: the number of provider to customer hops below the nearest
gateway, following only domestic links (breadth first search from all gateways). Depth 1 sits right
below a gateway. A transit AS that no gateway reaches through domestic links (this happens when its domestic
providers form a loop that never reaches a gateway, usually because of an inference error) is drawn
at depth 1 and flagged `detached`.

The drawing has one row per layer, top to bottom: foreign upstreams, gateways, backbone depth 1, 2,
and so on, then the edge.

A stub that buys transit directly from a foreign provider stays in the edge layer and gets the flag
`direct_foreign_transit`. It is not a gateway, because nothing else in the country reaches the world
through it.

Code: `Snapshot.country_view`, the block that sets `role` and `depth`.

## Foreign upstreams

A foreign upstream is a foreign AS that is a provider of at least one domestic AS. Large countries
have hundreds of them, many of which only serve one tiny stub. A foreign upstream is drawn if any
of these holds:

- it serves at least one domestic AS that is not a stub,
- it serves three or more domestic ASes, or
- the domestic ASes it serves hold at least 0.5% of the country's users or addresses.

The rest are counted, not drawn. The panel says how many were hidden.

## Stub bundles

Large countries have thousands of stubs. By default (View: "Bundle small stubs") they are grouped:

1. A stub is never bundled if it holds at least 0.5% of the country's users or of its addresses.
2. Every other stub is assigned to its **primary provider**: the domestic provider with the largest
   customer cone, or the largest foreign provider if it has no domestic one. Ties go to the lower ASN.
3. Stubs that share a primary provider form one bundle node, drawn in the edge layer, if there are
   at least two of them. A lone stub stays a normal node.

A bundle's users and addresses are the sums of its members. Its type is the most common type among
its members. Clicking it lists every member.

The View menu also offers "Show all stubs" (no bundling) and "Hide small stubs" (stubs under the
0.5% threshold are dropped).

Code: the stub bundling block in `Snapshot.country_view`, constant `SIGNIFICANT_SHARE`.

## Links

Links come from CAIDA AS Relationships (serial-2). Each is either **provider to customer** (p2c) or
**peer to peer** (p2p).

- p2c links are always drawn, from foreign upstreams and domestic ASes to their customers.
- p2p links between two domestic ASes are drawn when "Show domestic peering links" is on.
  Peering with foreign ASes is not drawn (it is used only to classify gateways, as described above).
- Links into and out of a bundle are merged. The link weight is the number of AS level links merged.
- In countries with more than 5,000 links, peering links are hidden until you hover or select a
  network, so the picture stays readable. Links inside one layer are drawn only on focus for the
  same reason.

## AS types

The interface uses seven types: access ISP, transit, hosting (including cloud and CDN), education
(and research networks), government (including military), enterprise, and other (non profits, route
servers, IXP infrastructure). Three sources vote:

| Source | Raw value | Mapped to |
|---|---|---|
| PeeringDB `info_types` | Cable/DSL/ISP | access |
| | NSP | transit |
| | Content | hosting |
| | Educational/Research | education |
| | Enterprise, Government | enterprise, government |
| | Non-Profit, Route Server, Network Services | other |
| IPinfo ASN `type` | isp, hosting, business, education, government | access, hosting, enterprise, education, government |
| Stanford ASdb categories | ISP, phone provider or satellite subcategory | access |
| | Hosting, cloud, CDN, online content, streaming or search subcategory | hosting |
| | Education or research category | education |
| | Government, military or public administration category | government |
| | Nonprofit category | other |
| | Anything else | enterprise |

When PeeringDB lists several types for one network, transit wins over access, then hosting,
education, government, enterprise and other. ASdb rules are applied in the order listed.

**The vote.** Each source gives at most one vote. The type with most votes wins. A tie goes to the
higher priority source: PeeringDB, then IPinfo, then ASdb. PeeringDB distinguishes transit from
access better than the others, so if the winner is in the ISP family (access or transit) and
PeeringDB has an ISP family vote, PeeringDB's label is kept.

**Disagreement.** If the sources name different families (access and transit count as one family),
the AS gets the `type_disagree` flag and the card shows all three votes. About 27% of ASes have
some disagreement. ASes with no vote at all are "unknown".

Why not CAIDA's AS classification? CAIDA withdrew that dataset. Its ground truth was PeeringDB, which
is used directly here.

Code: `headwaters/astypes.py`, tests in `tests/test_astypes.py`.

## Users and addresses

- **Users** are APNIC Labs estimates of internet users per AS per country. APNIC derives them from
  ad based measurements scaled to national user counts. Only about 39,000 ASes have an estimate;
  the rest show zero users. In a country view, an AS's users are its users *in that country*.
- **Addresses** are the IPv4 addresses of the AS that IPinfo Lite geolocates to that country.
- **Announced IPv4** (on the card) is all IPv4 space the AS originates in RouteViews, wherever it is.
- **Customer cone** is the number of ASes reachable by following provider to customer links down
  from the AS, including itself (CAIDA ppdc).

Shares in the panel are of the country's total users or addresses, summed over its domestic ASes.
The View menu chooses which of the two sets node size. If a country has no APNIC data, the flow and
brief fall back to addresses and say so.

## State ownership

ASes run by operators that a state owns by majority come from the dataset by Carisimo, Gamero
Garrido, Snoeren and Dainotti (IMC 2021). It lists 984 such ASes; 948 of them are in the current
relationship graph. Each flagged AS shows the owning country, the evidence quote and its link.

The dataset reflects 2019 and 2020 and is archived, not maintained. Privatisations and
nationalisations since then are missing. Minority state stakes are not flagged.

## Other fields

- **Name** is taken from IPinfo Lite, then IPinfo ASN, then CAIDA's AS name, then PeeringDB.
  The drawing shortens it by removing legal suffixes such as "Ltd" or "Company Limited".
- **Siblings** are other ASes held by the same CAIDA organisation.
- **IXPs** is the number of exchanges where PeeringDB lists the AS.

## Flow model

The Flow view and the Brief answer: "through which networks does this country's population reach
the rest of the internet?" BGP data does not say how much traffic takes each path, so the tool uses
a simple, stated model of **dependence**:

1. Start with every domestic AS, weighted by its users in the country (or addresses, if the View is
   set to addresses or the country has no user data).
2. Split each AS's weight **equally across all its providers**.
3. Weight that reaches a domestic provider is split again in the same way, hop by hop.
4. Weight that reaches a **foreign** provider stops there. The last domestic AS is the **exit
   network**, and the foreign provider and its country are recorded.
5. Weight that reaches an AS with no providers stops there too. That AS is the exit, with "no
   upstream" (a top tier network, or one that only peers).
6. Cycles in the data are broken: an AS met again on the same path is treated as having no providers.
   Fractions below 0.0001 are dropped.

The result is four columns: foreign countries, foreign upstreams, exit networks and domestic
networks. The top 8 exits and foreign upstreams, the top 10 domestic networks and the top 6
countries are drawn by name; the rest are grouped as "other". The weight is conserved: every
column sums to the same total, and what flows into an exit or upstream also flows out of it.
The tests check this for every country.

What the model ignores: peering (traffic that stays local over peering links never appears), backup
links (a provider used only when another fails gets an equal share), and traffic volumes (a
university and a mobile operator with the same users count the same). Read the shares as "how much
of the population depends on this network for a route abroad", not as traffic.

Code: `Snapshot._exit_dist` and `Snapshot._flow_model`, tests in `tests/test_flow.py`.

## Brief

The Brief turns the flow into sentences:

- **Exit networks:** how many exits carry at least 0.1% of the weight, and the top five with shares.
- **Top three share:** the share the three largest exits carry. High values mean concentration.
- **State owned exits:** the share carried by exits flagged as state owned.
- **Foreign countries:** the countries of the foreign upstreams, by share.
- **No foreign upstream:** the share that ends at networks with no providers.

## Comparison

The comparison puts two countries, A and B, into one flow. It runs the [flow model](#flow-model)
for each country separately and keeps two columns of each: exit networks and the foreign upstream
behind each exit.

- **Each side is normalised to its own country.** A band's height is its share of that country's
  users (or addresses). The same share is the same height on both sides, so a small country and a
  large one can be read on one scale.
- **The middle column** holds the foreign upstreams, in three groups: used only by A, used by both,
  used only by B. Within a group they are ordered by share. Up to 5 upstreams per one sided group
  and 8 shared ones are named; the rest are summed into "Other foreign upstreams". "No foreign
  upstream" collects the share that ends at networks with no providers.
- **Up to 8 exit networks** per side are named; the rest are "Other exits".
- **Dependence on the other country.** An upstream of A that is a domestic network of B (by the
  same definition of domestic, geolocated by default) is drawn with a dashed border. The header's
  "leaves through networks in B" is the share of A that reaches such upstreams. It counts only the
  first foreign hop: if A buys from a carrier that itself buys from B, that is not counted.
- **Shared upstreams.** The header gives how many foreign upstreams both countries use, and what
  share of each country leaves through them. A carrier that both depend on heavily is a shared
  point of failure.

Read the dependence figure with the geolocation caveat in mind: a global carrier counts as a network
of the country where most of its addresses geolocate. China's large "share through networks in the
United States", for example, comes from carriers such as Cogent and Level 3 whose address space
sits mostly in the US.

Code: `Snapshot.compare`, `frontend/src/compareLayout.ts`, `frontend/src/components/CompareFlow.tsx`,
tests in `tests/test_compare.py` and `frontend/tests/unit/compare*.test.*`.

## Layout

The hierarchy is laid out on the server, so the browser only draws.

- Each layer gets a fixed vertical position. Large layers wrap into several rows, each up to
  max(90, √(8n)) nodes wide, so huge countries stay landscape instead of a thin strip.
- Gateways are placed first, the most important (by share, then cone) in the middle and the rest
  alternating outward.
- Each lower layer is ordered by the barycentre (mean horizontal position) of its providers, so
  links mostly run straight down. The foreign layer is ordered by the barycentre of its customers.
  The gateway layer is then refined once using both neighbours.
- Within a row, bigger networks get more horizontal room.
- The drawing is stretched vertically to roughly 3:2.
- Each layer gets a band that runs from halfway to the layer above to halfway to the layer below,
  so bands tile the drawing and every node sits inside its own. Dashed rulers mark the borders. The
  bands are in graph coordinates, so they zoom and pan with the nodes; the layer names in the left
  gutter span the same bands.
- Node size grows with the square root of the share of users or addresses; foreign upstreams grow
  with the log of how many domestic ASes they serve. In the browser, sizes are also ranked within
  each layer and scaled down for countries with many nodes, and a few labels per layer are always
  shown, picked without overlap.

Code: `Snapshot._layout`, `frontend/src/rulers.ts`, `frontend/src/components/GraphView.tsx`.

## Edge bundling

The "Edge bundling" switch redraws provider to customer links as curves. For a link from provider
P to customer C, the first control point is pulled 85% of the way towards the mean horizontal
position of all of P's customers, and the second towards the mean position of all of C's providers.
Links that leave the same provider therefore share a trunk, and links that reach the same customer
merge before they land. This is cheap (linear in the number of links) and stable between frames,
unlike force directed bundling. It changes only the drawing.

Code: `frontend/src/bundling.ts`.

## Validation

Before a weekly snapshot goes live it must pass `headwaters/checks.py`:

- **Floors:** at least 60,000 ASes, 400,000 links and 200 countries.
- **Stability:** links may change by at most 15% from the live snapshot, and the AS count of 16 large
  countries by at most 35%.
- **Every view:** every country in both modes builds without error and passes the invariants:
  unique node ids, every link between drawn nodes, ordered layers, finite positions and sizes, no AS
  both bundled and drawn alone, stats that match the graph, flow conservation per column and per
  node, shares within 0 and 1, strict JSON.
- **Known ASes:** a few large ASes must be present.

A snapshot that fails stays out of service, and the previous one keeps serving.

## Limits

- **Relationships are inferred.** CAIDA infers p2c and p2p from BGP paths. The inference is good
  for transit links and weaker for peering. Some links are wrong or missing.
- **Peering is undercounted.** Much peering happens at IXPs and is invisible in public BGP data, so
  domestic peering looks sparser than it is, and the flow model ignores it entirely.
- **Geolocation is imperfect.** A wrong country for a prefix can move an AS into or out of a country.
- **Users are estimates.** APNIC numbers come from sampling and scaling, and many ASes have none.
- **Types are votes, not facts.** Sources disagree on about a quarter of ASes; the card shows why.
- **State ownership is from 2019 and 2020.** Ownership has changed in some countries since then.
- **AS level only.** The tool does not see routers, links inside an AS, or middleboxes.
- **The flow is a model.** Equal splitting is a simplification. It shows dependence, not traffic.
- **Cross country dependence counts the first foreign hop only**, and a carrier's country is where
  most of its addresses geolocate.
- **Snapshots are weekly; CAIDA is monthly.** Most weeks update geolocation, types and users on the
  same month of relationships.
