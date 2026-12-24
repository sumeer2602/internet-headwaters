# Why Internet Headwaters

## The problem

Every study of a country's internet starts with the same questions. Which networks connect the
country to the rest of the world? How many of them are there? Who owns them, and is any of them run
by the state? Which networks serve most of the users? Which foreign carriers does the country lean on?

The answers decide a lot. A censorship study needs to know where national filtering can sit. A
measurement study needs vantage points inside the networks that matter. A performance study needs to
know whether traffic leaves through one cable operator or ten. A policy discussion about resilience
needs to know how concentrated the market is.

The data to answer these questions is public. CAIDA infers AS relationships from BGP. IPinfo and
RouteViews say which addresses belong where. PeeringDB, ASdb and IPinfo say what kind of
organisation runs a network. APNIC estimates users per network. Researchers have catalogued state
owned operators. But each dataset lives in its own format, with its own identifiers and update
cycle. Putting them together for one country takes days of scripting, and the result is usually a
table or a static figure that is hard to explore and goes stale.

## What exists today

| Tool | What it shows | What it does not do |
|---|---|---|
| [CAIDA AS Rank](https://asrank.caida.org) | Global and per country rankings by customer cone | Lists only; no country graph, no types or users |
| [bgp.he.net](https://bgp.he.net), [bgp.tools](https://bgp.tools) | Upstreams, prefixes and peers of one AS | One AS at a time; no country hierarchy |
| [Cloudflare Radar](https://radar.cloudflare.com) | Per AS connectivity, traffic trends, outages | One AS at a time; no hierarchy |
| [IHR country hegemony](https://ihr.live) | Dependency score of a country on each AS | Scores, not an explorable structure |
| [Qrator national stability](https://radar.qrator.net) | Impact of a single AS outage per country | One number per country; details are commercial |
| [Kentik KMI](https://www.kentik.com/kmi/) | Country rankings by customers and peering | Commercial; rankings, not a graph |
| [IDIDB](https://ididb.ru) | Country graph and per country AS graph, remove an AS to see impact | Links from registry data; no types, users or ownership |
| [Internet Yellow Pages](https://iyp.iijlab.net) | Knowledge graph of many datasets, queried with Cypher | A query engine, not a visual explorer |
| [Stanford ASdb](https://asdb.stanford.edu), ISOC Pulse | AS categories; resilience index | Datasets and scores, not explorers |

These tools are good at what they do, and Internet Headwaters uses some of the same data. The gap
is the combination. None of them shows a whole country as a hierarchy, with what each network is,
how many users it serves, who owns it and where the sources disagree, in a form you can click
through and share.

## What Internet Headwaters adds

1. **A country hierarchy.** For any country, the networks are placed in layers: foreign upstreams,
   domestic gateways, backbone by depth, and the edge. The structure is computed from the
   relationship graph, not drawn by hand. See [METHODOLOGY.md](METHODOLOGY.md#layers).
2. **Types from several sources.** PeeringDB, IPinfo and ASdb each vote on what a network is. The
   majority wins, and when they disagree the network is flagged and the card shows every vote.
3. **State ownership.** Networks run by state owned operators are marked, with the quote and link
   that justify it.
4. **Users and addresses.** Node size follows APNIC user estimates or geolocated IPv4 space, so the
   networks that serve people stand out from the ones that only exist on paper.
5. **A dependence flow.** The Flow view and the Brief follow each network's users up through its
   providers until they leave the country. You see, in one picture, which exit networks and which
   foreign countries carry what share. The model is simple and stated openly
   ([METHODOLOGY.md](METHODOLOGY.md#flow-model)).
6. **Honesty about the data.** Every number has a source and a snapshot date. Inferred links,
   geolocation errors and missing peering are listed in the interface, not hidden.
7. **Fresh and reproducible.** The data refreshes every week. Every raw file is kept by date, so any
   snapshot can be rebuilt. The code is open under the MIT licence.

## Who it is for

**Censorship researchers.** National filtering usually sits where traffic enters or leaves a country.
The gateway layer shows those networks. The Brief says how many there are and what share of users
sits behind the top three. A state owned gateway that carries half the country is a very different
setting from forty competing exits. Example: in the December 2026 snapshot, Pakistan's users reach
the world through a handful of exit networks, and a state owned operator carries close to half.

**Measurement researchers.** Before you rent servers or recruit volunteers, you want vantage points
inside the networks that matter. The hierarchy and the user shares say which access networks serve
most people, which transit networks sit above them, and which networks are small enough to skip.
Exports give you the lists in CSV.

**Performance researchers.** The flow shows which foreign countries and carriers a country depends
on. Backbone depth shows how many domestic transit hops sit between users and the border. These are
good starting points for latency and path studies.

**Policy makers, regulators, civil society and journalists.** The Brief turns the graph into a few
plain sentences: how many exits, how concentrated, how much is state owned, which countries the
transit comes from. Each claim links to the networks behind it.

**Network operators.** The country view is a map of a market: who buys transit from whom, who peers
locally, and where a new link would change the picture.

**Teachers and students.** The hierarchy is a concrete, local picture of how the internet is stitched
together from thousands of independent networks.

## Questions it answers quickly

- Which networks connect this country to the rest of the world, and how many users sit behind each?
- Is a state owned operator one of the gateways? What share of users depends on state owned exits?
- Which foreign countries and carriers does this country buy most of its transit from?
- Does a given university, hosting company or ISP buy transit at home or abroad?
- Which networks would I need to measure from to cover most of this country's users?
- Do the data sources agree on what this network is?

## What it is not

It is not a live BGP monitor or an outage detector (Cloudflare Radar, IODA and others do that well).
It does not measure traffic. It does not show what happens inside a network, such as routers and
middleboxes. It works at the level of autonomous systems, so two networks that look alike here can
be very different on the ground. Treat it as a well sourced starting point, then measure.
