# Contributing to Internet Headwaters

Thank you for helping. This project is meant to be a shared tool for people who study how
countries connect to the internet, so contributions of every size are welcome: a typo, a wrong
type for a network, a new view, a new data source.

## Ways to help

- **Report a bug.** Open an issue with the URL you were on (it holds the whole state), what you
  expected and what you saw. A screenshot helps.
- **Report a data problem.** If a network has the wrong type, country or owner, open a "Data problem"
  issue. Say which source is wrong (the AS card shows each source's vote). Most fixes belong upstream
  (PeeringDB, IPinfo, ASdb), and we will point you there, but we also want to know when our mapping
  or our method is at fault.
- **Suggest a feature.** Open an issue that describes the question you want to answer. That helps
  more than a description of a widget.
- **Write code or docs.** Look at [docs/ROADMAP.md](docs/ROADMAP.md), especially items marked
  *good first issue*. For anything large, open an issue first so we agree on the approach.

## Setup

You can work on most of the code without downloading any data: the tests use small synthetic
topologies and fixtures.

```bash
git clone https://github.com/sumeer2602/internet-headwaters.git
cd internet-headwaters
python3 -m venv .venv && .venv/bin/pip install -r requirements-dev.txt
(cd frontend && npm ci)
```

To run the app you need a snapshot. Get a free IPinfo token, put it in `.env` (see `.env.example`),
then `python -m headwaters.fetch` and `python -m headwaters.build` (about 2 minutes in total).

For frontend work, run the API and the Vite dev server side by side:

```bash
.venv/bin/uvicorn headwaters.api:app --port 8100 --reload
cd frontend && npm run dev            # http://127.0.0.1:5173, proxies /api to port 8100
```

`HEADWATERS_API=http://host:port npm run dev` points the dev server at another backend.

## Tests

| Command | What it runs | Needs | Time |
|---|---|---|---|
| `.venv/bin/python -m pytest -q --ignore tests/test_exhaustive.py --ignore tests/test_refresh.py` | Synthetic topologies, type mapping, flow model, API on a snapshot if present | Nothing | seconds |
| `.venv/bin/python -m pytest -q` | Also every country in every mode, the validation gate, the refresh pipeline | A snapshot, raw data for `test_refresh.py` | about 4 minutes |
| `cd frontend && npm test` | vitest: state, formats, exports, bundling, every component | Nothing | seconds |
| `cd frontend && npm run build` | TypeScript type check and production build | Nothing | seconds |
| `cd frontend && npx playwright install chromium && npm run e2e` | 23 browser tests that click through every control and fail on any console error | A snapshot and a build | about 1.5 minutes |
| `BASE_URL=https://... npm run e2e` | The same against a deployed site | | |

Tests that need data skip themselves when it is missing. CI runs the fast backend tests, the
frontend unit tests and the build on every pull request.

Where tests live:

| File | Covers |
|---|---|
| `tests/test_country.py` | Roles, layers, bundles, stub modes, hidden upstreams, layout, AS card, search |
| `tests/test_flow.py` | Equal split shares, conservation, cycles, empty countries |
| `tests/test_compare.py` | Comparison flow: shared and one sided upstreams, dependence on the other country, conservation per side, symmetry, caps |
| `tests/test_astypes.py` | Every source mapping and the vote |
| `tests/test_api.py`, `tests/test_exhaustive.py` | The API and every country on the real snapshot, bad inputs, fuzzed search, path traversal |
| `tests/test_public.py` | Headers, gzip, precomputed views, rate limits, proxy trust, hot swap |
| `tests/test_refresh.py` | The weekly pipeline on a copy of the raw data |
| `frontend/tests/unit/` | Unit and component tests (jsdom) |
| `frontend/e2e/app.spec.ts` | Browser tests (Playwright) |

## Where things are

Read [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the code map and
[docs/METHODOLOGY.md](docs/METHODOLOGY.md) for what each computation means.

### Add a data source

1. **Fetch.** Add a resolver to `SOURCES` in `headwaters/fetch.py`. It returns `(url, date, filename)`.
   Use the provider's own date when it has one, today's date otherwise. Secrets come from `.env`.
2. **Parse and store.** Add a `parse_<source>()` in `headwaters/build.py`, add the source key to the
   list in `build()`, and add columns to the `asn` table (or a new table) in `SCHEMA`. Missing files
   must not break the build: the code warns and builds without them.
3. **Use it.** Load the new fields in `Snapshot.load()` (`AS_FIELDS` for `asn` columns) and use them
   in `country_view()` or `as_card()`.
4. **Show it.** Add the field to `frontend/src/types.ts` and the UI.
5. **Test and document.** Add parser and behaviour tests. Add the source to
   [docs/DATASETS.md](docs/DATASETS.md) with its terms and citation, and to the attribution line in
   `frontend/src/components/Summary.tsx` if its terms ask for credit.

Check the source's terms before you open the pull request. We cannot use data that forbids
research use or requires attribution we cannot show.

### Change a type mapping

Edit `headwaters/astypes.py` and add a case to `tests/test_astypes.py`. Rebuild a snapshot to see it.
Explain in the pull request which networks change type and why.

### Add a view or a panel

Components live in `frontend/src/components/`. The country view already holds nodes, edges, layers,
stats, flow and brief; most new views need no backend change. If you need new data, add it to
`country_view()` and keep it cheap, because every country's default view is precomputed at startup.
Add a component test in `frontend/tests/unit/` and a browser test in `frontend/e2e/app.spec.ts`.

### Add an API endpoint

The API serves anonymous public traffic, so:

- validate every parameter with FastAPI `Query` or `Path` constraints,
- never load files or snapshots on demand from user input,
- cache anything that costs more than a few milliseconds, and count new computations against
  `buckets` like `/api/country` does,
- add tests to `tests/test_public.py` or `tests/test_exhaustive.py`, including bad inputs.

## Conventions

- **Python:** standard library first, type hints, small functions, docstrings that say why. No new
  dependency without a reason in the pull request.
- **TypeScript:** strict mode stays on. Pure logic goes in plain modules (`state.ts`, `bundling.ts`)
  so it can be unit tested without a browser.
- **No secrets** in code, tests or fixtures. Tokens go in `.env`.
- **No raw data** in the repository. Test fixtures stay small (a few hundred KB).
- **Methodology changes** update [docs/METHODOLOGY.md](docs/METHODOLOGY.md) in the same pull request.
- **Writing:** short, plain sentences in docs and the interface. Say what a number means and where it
  comes from. Do not overclaim: the data has limits, and the interface should say so.
- **Commits:** short messages in the imperative ("Add IXP count to the AS card").

## Pull request checklist

- [ ] Fast backend tests, `npm test` and `npm run build` pass.
- [ ] New behaviour has tests, including a bad or edge case.
- [ ] Docs updated (README, METHODOLOGY, DATASETS or ARCHITECTURE as relevant).
- [ ] For UI changes: a screenshot in the pull request, checked at 1512x982 (14 inch laptop).
- [ ] For data or method changes: which countries or networks change, with an example.

## Licence

By contributing you agree that your contribution is licensed under the [MIT licence](LICENSE) of
this project.

## Conduct

This project follows the [code of conduct](CODE_OF_CONDUCT.md). Be kind and assume good faith.
