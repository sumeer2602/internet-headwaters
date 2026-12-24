# Datasets

Internet Headwaters combines eight public sources. None of their data is stored in this repository.
`python -m headwaters.fetch` downloads them into `data/raw/<source>/<date>/<file>`, one dated
folder per download, never overwritten. Each snapshot records the exact file it used for every
source (see `/api/meta` or the "Data sources" list in the panel).

If you run your own instance or publish results, you accept each provider's terms. The summaries
below are a guide, not legal advice; read the linked terms.

## Summary

| Source key | Dataset | Gives us | Updated | Needs |
|---|---|---|---|---|
| `caida_rel2` | CAIDA AS Relationships, serial-2 | Every inferred p2c and p2p link | Monthly | Nothing |
| `caida_ppdc` | CAIDA AS Relationships, serial-1 ppdc | Customer cone per AS | Monthly | Nothing |
| `caida_as2org` | CAIDA AS to Organization | Organisation, registered country, siblings | Quarterly | Nothing |
| `pfx2as` | RouteViews Prefix to AS (from CAIDA) | Announced IPv4 space and prefixes per AS | Daily | Nothing |
| `ipinfo_lite` | IPinfo Lite | Country of every network prefix, AS names | Daily | Free token |
| `ipinfo_asn` | IPinfo ASN database (free) | AS type, AS country | Daily | Free token |
| `peeringdb_net`, `peeringdb_netixlan`, `peeringdb_ix` | PeeringDB API | Network types, traffic level, website, IXP memberships | Live | Nothing |
| `asdb` | Stanford ASdb | Industry categories per AS | About yearly | Nothing |
| `state_owned` | State owned ASes (Carisimo et al.) | Majority state owned ASes with evidence | Archived 2020 | Nothing |
| `apnic_aspop` | APNIC Labs AS population | Estimated users per AS per country | Daily | Nothing |

Total download: about 85 MB per fetch. A snapshot built from it: about 75 MB.

## Details

### CAIDA AS Relationships (serial-2): `caida_rel2`

- **What:** AS pairs with an inferred relationship: `-1` provider to customer, `0` peer to peer, and
  the inference source (`bgp` for links inferred from public BGP paths, `mlp` for peering inferred
  from multilateral IXP route servers, or both). Method: Luckie et al., *AS Relationships, Customer Cones,
  and Validation*, ACM IMC 2013.
- **Fetched from:** `https://publicdata.caida.org/datasets/as-relationships/serial-2/`, the newest
  `YYYYMMDD.as-rel2.txt.bz2` in the listing.
- **Used for:** every link in the graph; roles, layers and the flow model.
- **Terms:** [CAIDA Acceptable Use Agreement for public data](https://www.caida.org/about/legal/aua/caida_pub_aua.html).
  You must cite the dataset and report publications that use it to CAIDA.
- **Cite:** The CAIDA UCSD AS Relationships Dataset, <dates used>, https://catalog.caida.org/dataset/as_relationships_serial_2

### CAIDA customer cones (serial-1 ppdc): `caida_ppdc`

- **What:** For each AS, the set of ASes in its provider to customer cone.
- **Fetched from:** `.../as-relationships/serial-1/`, newest `YYYYMMDD.ppdc-ases.txt.bz2`.
- **Used for:** cone size on the card, ordering, and picking a stub's primary provider.
- **Terms and citation:** as above (CAIDA AUA), dataset `as_relationships_serial_1`.

### CAIDA AS to Organization: `caida_as2org`

- **What:** The organisation that holds each AS, and that organisation's country.
- **Fetched from:** `https://publicdata.caida.org/datasets/as-organizations/`, newest `YYYYMMDD.as-org2info.txt.gz`.
- **Used for:** the registered country (View: Registered), sibling ASes, organisation names.
- **Terms and citation:** CAIDA AUA; The CAIDA UCSD AS Organizations Dataset, <dates used>,
  https://catalog.caida.org/dataset/as_organizations

### RouteViews Prefix to AS: `pfx2as`

- **What:** Every IPv4 prefix seen in RouteViews BGP tables and its origin AS, built daily by CAIDA.
- **Fetched from:** `https://publicdata.caida.org/datasets/routing/routeviews-prefix2as/<year>/<month>/`,
  newest `routeviews-rv2-YYYYMMDD-HHMM.pfx2as.gz`, this month or last month.
- **Used for:** announced IPv4 space and prefix count on the card. Multi origin prefixes count for
  every origin.
- **Terms and citation:** CAIDA AUA; The CAIDA UCSD Routeviews Prefix to AS mappings Dataset for IPv4
  and IPv6, <dates used>, https://catalog.caida.org/dataset/routeviews_prefix2as

### IPinfo Lite: `ipinfo_lite`

- **What:** For every network prefix: country, AS number, AS name and AS domain.
- **Fetched from:** `https://ipinfo.io/data/ipinfo_lite.csv.gz?token=<token>` (follows a redirect).
- **Needs:** a free token. Sign up at https://ipinfo.io/signup and put it in `.env` as `IPINFO_TOKEN`.
  The token is never logged; fetch masks it in its output.
- **Used for:** the geolocated country of each AS (the default notion of "domestic"), addresses per
  AS per country, AS names, the country names list.
- **Terms:** free to use, including in products, with attribution. IPinfo licenses the Lite data under
  CC BY-SA 4.0. The interface shows "IP address data powered by IPinfo" with a link, as required.
  Derived data that you share must carry the same licence and attribution.

### IPinfo ASN: `ipinfo_asn`

- **What:** For every AS: name, domain, country and a type (isp, hosting, business, education, government).
- **Fetched from:** `https://ipinfo.io/data/ipinfo_asn.csv.gz?token=<token>`.
- **Used for:** one of the three type votes; registered country when CAIDA has none.
- **Terms:** as IPinfo Lite (free tier, attribution).

### PeeringDB: `peeringdb_net`, `peeringdb_netixlan`, `peeringdb_ix`

- **What:** Self reported records by network operators: network type, traffic level, scope, website,
  and which IXPs each network connects to.
- **Fetched from:** the public API, `https://www.peeringdb.com/api/net`, `/api/netixlan` and `/api/ix`,
  with only the fields we need. No key is needed for this volume; one request per object per week.
- **Used for:** one of the three type votes (and the tie breaker between access and transit),
  traffic level and website on the card, IXP count.
- **Terms:** [PeeringDB Acceptable Use Policy](https://www.peeringdb.com/aup). Use is allowed for
  Internet operational purposes, which include Internet research and analysis. Do not pass PeeringDB
  data on in bulk, and never use it for marketing. Internet Headwaters shows a few fields per network
  and offers no bulk download of PeeringDB records.

### Stanford ASdb: `asdb`

- **What:** Up to three industry categories and subcategories (NAICSlite) per AS, built from
  business databases, website classifiers and machine learning.
- **Fetched from:** the public historical snapshot
  `https://asdb.stanford.edu/static-website/data/2026-03_categorized_ases.csv`. Newer versions need
  an account. To use a newer public snapshot, change the file name in `headwaters/fetch.py`.
- **Used for:** one of the three type votes; the raw categories on the card.
- **Terms:** a research dataset from the Stanford Empirical Security Research Group. Cite the paper.
- **Cite:** Maya Ziv, Liz Izhikevich, Kimberly Ruth, Katherine Izhikevich and Zakir Durumeric.
  *ASdb: A System for Classifying Owners of Autonomous Systems.* ACM IMC 2021.

### State owned ASes: `state_owned`

- **What:** 984 ASes run by majority state owned operators, each with the owning country, a quote
  and a link as evidence.
- **Fetched from:** `https://raw.githubusercontent.com/estcarisimo/state-owned-ases/main/data/exports/state-owned-ases/state_owned_ases.csv`.
- **Used for:** the state owned flag, the owner country and the evidence on the card, the state owned
  share in the Brief.
- **Terms:** data under CC BY 4.0 (code MIT). Archived; it reflects 2019 and 2020.
- **Cite:** Esteban Carisimo, Alexander Gamero Garrido, Alex C. Snoeren and Alberto Dainotti.
  *Identifying ASes of State Owned Internet Operators.* ACM IMC 2021.

### APNIC AS population: `apnic_aspop`

- **What:** Estimated internet users per AS per country, and the share of the country's users.
- **Fetched from:** `https://stats.labs.apnic.net/cgi-bin/aspop?f=j` (JSON, all countries).
- **Used for:** users per AS (node size by default), user shares in the panel, the weight of the flow model.
- **Terms:** "(C) APNIC Pty Ltd. Re-use with attribution permitted" (from the data itself).
- **Background:** Geoff Huston, [The APNIC AS population dataset](https://www.potaroo.net/ispcol/2024-11/aspop.html), 2024.

## Sources we looked at and do not use (yet)

| Source | Why not |
|---|---|
| CAIDA AS Classification | Withdrawn by CAIDA. It was trained on PeeringDB, which we use directly. |
| RIPE Atlas probes per AS | Planned for a coverage overlay (see [ROADMAP.md](ROADMAP.md)). |
| OONI measurements per AS | Planned for the same overlay. |
| IHR AS hegemony | Planned as a cross check for a chokepoint score. |

## Adding a source

See [CONTRIBUTING.md](../CONTRIBUTING.md#add-a-data-source). In short: add a resolver to `SOURCES` in
`headwaters/fetch.py`, a parser and columns in `headwaters/build.py`, use the field in
`headwaters/country.py`, document it here, and add tests.
