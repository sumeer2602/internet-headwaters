# CLAUDE.md

Project context for agents working in this repo.

- Name: Internet Headwaters (chosen Dec 24 2026; repo, PyPI and npm slug `internet-headwaters`,
  Python package `headwaters`). Formerly as-topology.
- Owner: Sumeer Ahmad (UBC). Fresh repo started Dec 23 2026. Older attempts
  exist (Mac `~/Desktop/PhD/Personal/as-rel`, gnemo `~/internet-topology`);
  he wants new ideas and views, so do not port them, borrow only small parts.
- Plan of record: `docs/DESIGN.md`. Update it when the plan changes.
- Canonical copy lives on workstation (`ssh workstation`, `~/research/internet-headwaters`).
  The agent on gnemo edits a mirror and pushes with `scripts/sync.sh`; pull from
  workstation first if the mirror is gone (scratch is pruned).
- Served by the systemd user unit `internet-headwaters`, bound to workstation's tailscale IP:
  http://100.66.150.1:8100 (not the public interface). No tailscale serve, no sudo.
  Private for now, public later.
- Secrets go in `.env` (git ignored), never in code. ipinfo token is the one from the old projects.
- Never stage, commit or push. Sumeer does git himself.
- Writing style for docs: short simple sentences, no dashes.

## Decisions so far
- Domestic AS = geolocated majority country (ipinfo lite IPv4 space); registered is a toggle.
- CAIDA AS classification is withdrawn by CAIDA, so types come from PeeringDB, ipinfo and ASdb.
- ASdb uses the latest public historical snapshot (2026-03); the current one needs an account.
- Small stubs (under 0.5% of the country's users and addresses) are bundled per primary provider.
- Foreign upstreams that only serve one or two tiny stubs are hidden and counted.
- Dense countries (over 5000 edges) hide peering links until hover or select.
- Dec 24: Sumeer rejected "top N per layer with +N more" and a separate AS focus layout; keep the full
  hierarchy. Readability comes from rank based node sizes, collision free labels, hidden same layer links,
  wider rows for huge layers and density scaled node sizes.
- Flow view and Brief use an equal split model (users split equally across providers until a foreign AS).
  It shows dependence, not traffic; the UI says so.
- Deploy target until the rename runs: workstation `~/research/as-topology`, unit `as-topology`, code uses the
  `headwaters` package. The rename (folder and unit to internet-headwaters) waits on Sumeer's OK.
