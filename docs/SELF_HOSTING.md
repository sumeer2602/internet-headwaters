# Self hosting

This runs the whole tool on one Linux or macOS machine. The reference instance at
https://internet-headwaters.sumeer.net runs exactly this setup on one lab server.

## Requirements

- Python 3.10 or newer, Node 20 or newer, git.
- About 2 GB of RAM while serving (the snapshot and its views use about 550 MB; builds peak higher).
- About 1 GB of disk for six weeks of raw data and snapshots.
- A free [IPinfo Lite](https://ipinfo.io/signup) token.
- Outbound HTTPS to the sources in [DATASETS.md](DATASETS.md).

## Install

```bash
git clone https://github.com/sumeer2602/internet-headwaters.git ~/internet-headwaters
cd ~/internet-headwaters
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
cp .env.example .env && chmod 600 .env     # put your IPINFO_TOKEN in it
(cd frontend && npm ci && npm run build)   # writes frontend/dist, served by the API
```

If your shell exports `PYTHONPATH` (some tool environments do), unset it for the venv:
`env -u PYTHONPATH .venv/bin/python ...`. A stray `PYTHONPATH` causes odd import errors in pydantic.

## First data

```bash
.venv/bin/python -m headwaters.fetch          # all sources; one failure does not stop the rest
.venv/bin/python -m headwaters.fetch --list   # what is on disk
.venv/bin/python -m headwaters.build          # writes data/snapshots/<today>.sqlite
.venv/bin/python -m headwaters.checks data/snapshots <name>   # optional: run the validation gate
PYTHONPATH=. .venv/bin/python scripts/smoke.py PK IR US BT DE # optional: counts and timings
```

## Run

```bash
.venv/bin/uvicorn headwaters.api:app --host 127.0.0.1 --port 8100 --workers 1
```

Use one worker (see [ARCHITECTURE.md](ARCHITECTURE.md#serving-model)). The first start takes about
20 s while it loads the snapshot and precomputes every country.

**Choose the listen address with care.** Use `127.0.0.1` when a proxy or tunnel on the same machine
puts it online, or a private address such as a Tailscale IP to share it only on your private network.
Do not bind to `0.0.0.0` on a machine with a public IP unless you mean to.

### As a service

`deploy/internet-headwaters.service` is a systemd **user** unit. Edit its paths and address, then:

```bash
mkdir -p ~/.config/systemd/user
cp deploy/internet-headwaters.service ~/.config/systemd/user/
systemctl --user daemon-reload
systemctl --user enable --now internet-headwaters
loginctl enable-linger "$USER"      # once, with root: keep user services running after logout
journalctl --user -u internet-headwaters -f
```

## Weekly refresh

```bash
crontab -e
# Internet Headwaters weekly data refresh
30 6 * * 1 $HOME/internet-headwaters/scripts/refresh.sh
```

`scripts/refresh.sh` runs `python -m headwaters.refresh`, which:

1. fetches every source (a failed source keeps its last good file and is reported),
2. stops if nothing changed since the live snapshot,
3. builds into `data/staging/`, where the app cannot see it,
4. validates it ([METHODOLOGY.md](METHODOLOGY.md#validation)); a failing snapshot moves to `data/rejected/`,
5. moves it into `data/snapshots/`; the running app swaps to it within a minute, with no restart,
6. waits for `/api/health` to show the new snapshot, and restarts the service only if it does not,
7. prunes old snapshots and raw folders,
8. writes `data/refresh-status.json` and a line to `data/refresh.log`.

Exit codes: `0` updated or unchanged, `1` rejected by validation, `2` error. Useful flags:
`--force` (build even if nothing changed), `--no-fetch` (use what is on disk), `--no-wait`.

Set `HEADWATERS_HEALTH_URL` and `HEADWATERS_SERVICE` in `.env` if your address or unit name differ
from the defaults.

## Monitoring

- `GET /api/health` returns the live snapshot and its age in days. Alert if it stops answering or
  `age_days` passes 8.
- `data/refresh-status.json` has the result of the last refresh (`updated`, `unchanged`, `rejected`,
  `error`, `swap_failed`), any failed sources and the validation summary.
- `data/refresh-run.log` has the full output of the last run.

A small script that checks these and prints only when something is wrong works well with any
scheduler that forwards output, such as cron mail or a chat webhook.

## Putting it online

The app is hardened for anonymous traffic (precomputed views, per client limits, security headers;
see [ARCHITECTURE.md](ARCHITECTURE.md#serving-model)). Put HTTPS in front of it.

### Option A: Cloudflare Tunnel (no open ports)

This is what the reference instance uses. You need a domain on Cloudflare.

```bash
IMG=cloudflare/cloudflared:2026.12.2
D=~/sites/internet-headwaters/cloudflared && mkdir -p "$D" && chmod 700 "$D"
docker run --rm -it -v "$D:/home/nonroot/.cloudflared" $IMG tunnel login          # once, writes cert.pem
docker run --rm -v "$D:/home/nonroot/.cloudflared" $IMG tunnel create --credentials-file /home/nonroot/.cloudflared/credentials.json internet-headwaters
docker run --rm -v "$D:/home/nonroot/.cloudflared" $IMG tunnel route dns internet-headwaters headwaters.example.org
```

`route dns` creates a proxied CNAME from your hostname to `<tunnel id>.cfargotunnel.com`. Each
public hostname needs one such record. Then write `$D/config.yml`:

```yaml
tunnel: <tunnel id printed by create>
credentials-file: /etc/cloudflared/credentials.json
no-autoupdate: true
ingress:
  - hostname: headwaters.example.org
    service: http://127.0.0.1:8100      # the address uvicorn listens on
  - service: http_status:404
```

and start the container:

```bash
TUNNEL_DIR="$D" docker compose -f deploy/docker-compose.tunnel.yml up -d
```

The container uses host networking, so it reaches the app on `127.0.0.1` or a private address, and
nothing is published on the host. Add the tunnel's source address to `HEADWATERS_TRUSTED_PROXIES`
in `.env` (it is `127.0.0.1` when the app listens there), so rate limits apply per visitor through
`CF-Connecting-IP`. Take the site offline with `docker compose -f deploy/docker-compose.tunnel.yml down`.

Behind Cloudflare the app also opens on each visitor's country, using the `CF-IPCountry` header
(on by default for proxied hostnames). This needs the tunnel's address in `HEADWATERS_TRUSTED_PROXIES`.

New DNS names can take up to 30 minutes to resolve on resolvers that cached a "not found" earlier.

### Option B: your own reverse proxy

Caddy or nginx in front of `127.0.0.1:8100` works. Note that the rate limiter only reads
`CF-Connecting-IP`. Behind another proxy all visitors share one limit unless you add support for
`X-Forwarded-For` in `client_id()` in `headwaters/api.py` (a welcome contribution).

## Settings

All optional, set in the environment or in `.env`. See `.env.example`.

| Variable | Default | Meaning |
|---|---|---|
| `IPINFO_TOKEN` | | Required for fetching IPinfo data |
| `HEADWATERS_DATA` | `./data` | Raw downloads and snapshots |
| `HEADWATERS_FRONTEND` | `./frontend/dist` | Built frontend to serve |
| `HEADWATERS_TRUSTED_PROXIES` | `127.0.0.1` | Addresses allowed to set the client IP with `CF-Connecting-IP` |
| `HEADWATERS_API_PER_MIN` | `600` | API requests per client per minute |
| `HEADWATERS_COMPUTE_PER_MIN` | `30` | Uncached views a client may trigger per minute |
| `HEADWATERS_ALLOW_OLD` | `0` | `1` serves older snapshots through `?snapshot=` |
| `HEADWATERS_WATCH_SECONDS` | `60` | How often the app looks for a newer snapshot |
| `HEADWATERS_HEALTH_URL` | `http://127.0.0.1:8100/api/health` | Health URL the refresh polls |
| `HEADWATERS_SERVICE` | folder name | systemd user unit the refresh restarts as a fallback |
| `HEADWATERS_KEEP_SNAPSHOTS` | `6` | Snapshots kept |
| `HEADWATERS_KEEP_RAW` | `6` | Raw folders kept per source (plus any a kept snapshot needs) |

## Updating the code

```bash
git pull
.venv/bin/pip install -r requirements.txt
(cd frontend && npm ci && npm run build)
systemctl --user restart internet-headwaters
```

A code update needs a restart. A data update never does.
