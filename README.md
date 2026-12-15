# Vigil

**One self-hosted place for uptime checks, host agents, AI model monitoring and the status pages you subscribe to.**
Runs entirely on Cloudflare Workers' **free plan** (Workers + D1 + Cache API — no R2, no KV, no paid add-ons).

[正體中文說明](README.zh-TW.md)

```
vigil/
├── worker/         Cloudflare Worker: scheduler, checks, API, public pages, admin console
├── prober/         vigil-prober (Go): native HTTP/TCP/UDP/ICMP/DNS/TLS/WebSocket probes
├── agent/          vigil-agent (Rust): host metrics + internal checks (Linux, macOS, Windows, Docker)
├── subscriptions/  official subscription repository (index.json)
└── themes/         example third-party theme package
```

## Features

| Area | What you get |
| --- | --- |
| Uptime & heartbeat | HTTP / keyword, TCP, Push heartbeats; optional SSL-expiry (CT logs), domain-expiry (RDAP) and DNS (DoH) checks, all from the Worker |
| Go prober | UDP, ICMP, DNS (custom resolver), TLS (the certificate actually served), WebSocket handshake, plus HTTP/TCP from your own network |
| Internal services | Assign any http / keyword / tcp / icmp monitor to a host agent (`runner = agent:<id>`) |
| Subscriptions | Fold other sites' status into your pages: Uptime Kuma, Vigil, Statuspage-compatible, plain JSON with a descriptor; official + third-party repositories |
| Host agent | CPU, memory, swap, disk, load, network rates, uptime; threshold alerts with hysteresis; side-by-side comparison charts on `/servers` |
| AI models | OpenAI Chat Completions, OpenAI Responses, Anthropic Messages, Gemini — gateways and local models (Ollama, LM Studio, vLLM) too. Import models from a channel, custom request params, latency + time-to-first-token, dedicated `/ai` page |
| Pages | `/` monitors, `/servers` machines, `/ai` models — each can be turned off, bound to its own domain, filtered by group, switched to a maintenance page during a window, and themed (3 built-in themes + installable packages) |
| Notifications | Telegram, Slack, Discord, Microsoft Teams, Feishu/Lark, Matrix, ntfy, Gotify, Bark, Pushover, email (Resend), signed Webhooks. Routed by global rules (event + tag/group/type match) or an explicit channel list per monitor/machine. Each channel has its own message language |
| Languages | English, 正體中文, 日本語, 한국어, Español, Français, Deutsch, فارسی (RTL). **Simplified Chinese is not supported**: `zh-CN`/`zh-SG`/`zh-Hans` fall back to English |

## Built for the free tier

| Limit (free plan) | How Vigil stays inside it |
| --- | --- |
| D1: 100k rows written/day | Raw results are written **in batches** — one `beats` row per cron tick / prober push / agent push / subscription fetch, not one per check. `monitor_state` is rewritten **only when something changes**. Scheduling is **slot-based** (`minute % interval == id % interval`), so there is no `next_due` write per check. Push heartbeats are written at most once per half interval. Agents send 5 minutes of samples in one row. |
| D1: 5M rows read/day | Public pages read through a two-layer cache (isolate memory + Cache API): live status 60 s, today's rollup 10 min, 90-day history 1 h. History is pre-aggregated (`uptime_hourly` → `uptime_daily`) **inside D1 with `json_each`**, so the Worker never parses raw beats. |
| Workers: 10 ms CPU / invocation | Network waits don't count as CPU. Response bodies are read with caps (keyword check 256 KB, streams 128 KB). Aggregation runs in SQL. Server-rendered HTML, no framework. |
| Workers: 50 subrequests / invocation | `MAX_CHECKS_PER_TICK` (35). Extra due checks fan out to fresh invocations through a self service binding, each with its own budget. |
| Workers: 100k requests/day | One cron per minute (1,440/day). Agents report every 300 s by default (288/day each) and immediately on a check state change; probers push once a minute. |
| Cron triggers | A single `* * * * *` trigger drives everything (checks, subscriptions, offline detection, rollups, cleanup). |
| KV writes 1k/day | KV isn't used. Login throttling and caches use the Cache API. |

The admin dashboard shows an estimate of daily D1 reads/writes and Worker requests for your current configuration.

Rough numbers: 50 monitors at 1–5 min, 5 agents, 1 prober, 5 subscriptions ≈ 15k D1 writes/day (15% of the limit).

> Note: the Cache API is a no-op on `*.workers.dev`. Vigil still works there (the in-memory layer catches most reads), but put the Worker on a custom domain for the full effect.

## Deploy

Requirements: a Cloudflare account (free), Node 22+ (the pinned Wrangler 4 needs Node ≥ 22.19).

```bash
cd worker
npm install
npx wrangler login
npx wrangler d1 create vigil            # copy database_id into wrangler.toml
npm run db:init                         # apply migrations to the remote D1
npx wrangler secret put ADMIN_PASSWORD
npx wrangler secret put SECRET_KEY      # 32+ random characters: signs sessions, encrypts API keys and channel secrets
npm run deploy
```

Then open `https://<your-worker>/admin`.

`OFFICIAL_REPO` in `wrangler.toml`, the installer in `worker/src/pages/install.ts` and the admin console's Docker commands point at `heartnathan/vigil`. If you fork, replace `heartnathan` with your GitHub user in those files (and in `prober/go.mod`, `subscriptions/index.json`); a bundled copy of the official repository is used if `OFFICIAL_REPO` can't be fetched.

The one-line installers for the agent and prober download binaries from **GitHub Releases**, so publish a release before using them (see [Releases](#releases)).

Custom domains: add the hostname under **Workers → your worker → Settings → Domains & Routes**, then set it on a page in **Admin → Pages**. That hostname then serves only the page(s) bound to it.

### Local development

```bash
cd worker
printf 'ADMIN_PASSWORD=test-pass\nSECRET_KEY=local-dev-secret-key-1234567890\n' > .dev.vars
npm run db:init:local
npx wrangler dev --test-scheduled      # trigger a tick: curl "localhost:8787/__scheduled?cron=*+*+*+*+*"
./test/smoke.sh                        # end-to-end smoke test (or: npm test)
```

## Configuration

Worker variables (`[vars]` in `wrangler.toml`) and secrets:

| Name | Default | Purpose |
| --- | --- | --- |
| `ADMIN_PASSWORD` (secret) | — | Admin console password (required) |
| `SECRET_KEY` (secret) | — | 32+ random characters; signs sessions and encrypts API keys / channel secrets. Changing it makes stored secrets unreadable |
| `MAX_CHECKS_PER_TICK` | `35` | Checks run inside one cron invocation; the rest fan out through the `SELF` service binding |
| `BEATS_RETENTION_H` | `36` | Hours of raw batched results kept |
| `AGENT_METRICS_RETENTION_H` | `48` | Hours of agent samples kept |
| `DEFAULT_LANG` | `en` | Page language when the browser sends nothing usable |
| `OFFICIAL_REPO` | this repo's `subscriptions/index.json` | Official subscription repository |

The `SELF` service binding points at a Worker named `vigil`. If you rename the Worker, change `service` too.

Agent and prober environment:

| Name | Used by | Purpose |
| --- | --- | --- |
| `VIGIL_SERVER` | agent, prober | Your Vigil URL (required) |
| `VIGIL_TOKEN` | agent, prober | Token from **Admin → Machines / Probers** (required) |
| `VIGIL_CONFIG` | agent | Path to a `KEY=VALUE` file; also read: `/etc/vigil-agent.env`, `vigil-agent.env` next to the binary |
| `VIGIL_HOST_ROOT` | agent | Host filesystem mount when running in Docker (e.g. `/host`) |
| `VIGIL_RELEASES` | install scripts | Alternative download base for binaries (same as `--releases URL`) |

## Monitors

| type | target | runner | options (`config` JSON) |
| --- | --- | --- | --- |
| `http` / `keyword` | URL | worker, prober, agent | `method`, `headers`, `body`, `expect_status` ("200-299,301"), `keyword`, `keyword_invert`, `follow_redirects`, `degraded_ms`, `ssl_check`, `domain_check`, `cert_warn_days`, `domain_warn_days` |
| `tcp` | host:port | worker, prober, agent | — (port 25 is blocked on Workers) |
| `push` | (generated token) | worker | `grace_s`. Send `GET/POST /api/push/<token>?status=up|down&msg=…&ping=ms` |
| `dns` | name | worker (DoH), prober | `record` (A, AAAA, CNAME, MX, TXT, NS), `expect`, `resolver` (DoH URL) / `server` (prober) |
| `ssl` | host | worker (CT logs), prober | `warn_days` |
| `domain` | host | worker (RDAP) | `warn_days` |
| `udp` | host:port | prober | `payload` / `payload_hex`, `expect_response`, `expect` |
| `icmp` | host | prober, agent | — |
| `tls` | host[:port] | prober | `sni`, `warn_days`, `ignore_verify` |
| `ws` | ws:// or wss:// URL | prober | `origin` |
| `ai` | model id | worker | `channel_id`, `model`, `prompt`, `max_tokens`, `stream` (measures first token), `expect`, `params` (merged into the request), `degraded_ms` |

UDP: without `expect_response`, a timeout counts as up ("open|filtered"); set `expect_response: true` to require a reply.

`retries` = consecutive failures before a monitor is marked down. Maintenance windows mute alerts for all or selected monitors and can repeat daily or weekly.

## Go prober

```bash
curl -fsSL https://status.example.com/install/prober.sh | sudo sh -s -- --token <TOKEN>
# or
docker run -d --restart=always --cap-add=NET_RAW -e VIGIL_SERVER=https://status.example.com -e VIGIL_TOKEN=<TOKEN> ghcr.io/heartnathan/vigil-prober
# debug: run every assignment once
VIGIL_SERVER=… VIGIL_TOKEN=… vigil-prober once
```

Create the prober (and get its token) in **Admin → Probers**, then set `runner = prober` on monitors.

## Host agent

```bash
curl -fsSL https://status.example.com/install/agent.sh | sudo sh -s -- --token <TOKEN>     # Linux (systemd) / macOS (launchd)
docker run -d --name vigil-agent --restart=always --net=host --pid=host -v /:/host:ro \
  -e VIGIL_SERVER=https://status.example.com -e VIGIL_TOKEN=<TOKEN> -e VIGIL_HOST_ROOT=/host ghcr.io/heartnathan/vigil-agent
# Windows (PowerShell, as admin): installs a boot-time scheduled task running as SYSTEM
$env:VIGIL_SERVER="https://status.example.com"; $env:VIGIL_TOKEN="<TOKEN>"; .\vigil-agent.exe --install
```

Thresholds per machine: `{"cpu":90,"mem":90,"disk":90,"load":4}` (0 disables). An alert fires when the average of the last three samples crosses the limit and clears 5 points below it. Hostnames and IPs are never shown on public pages.

## AI models

1. **Admin → AI channels**: add a channel with its protocol and base URL (`https://api.openai.com/v1`, `https://api.anthropic.com/v1`, `https://generativelanguage.googleapis.com/v1beta`, `http://your-ollama:11434/v1`, any gateway). Keys are encrypted with `SECRET_KEY`.
2. **Import models**: lists the channel's models; pick the ones to monitor. Default interval 15 min (each check is a real, tiny API call — mind your token bill).
3. They appear on `/ai` with status, latency, time to first token, uptime and a 30-day history. Subscriptions with `page = ai` (e.g. the OpenAI and Claude templates) show there too.

## Subscriptions

**Admin → Subscriptions → Browse templates** lists the official repository (Uptime Kuma, Vigil, Statuspage, plain JSON, plus ready-made OpenAI, Claude, GitHub, Discord, Cloudflare). Add third-party repositories in **Admin → Repositories**. See [subscriptions/README.md](subscriptions/README.md) for the repository and JSON-descriptor format. Every component becomes a read-only monitor with its own uptime history and change alerts (`sub_change` event).

Another Vigil instance can subscribe to yours: its public JSON is at `/api/public/monitors.json` and `/api/public/ai.json`.

## Themes

Built in: `default` (light/dark auto), `midnight`, `paper`. A theme package is a JSON manifest — CSS variables, optional dark variables, up to 24 KB of extra CSS — installed from a URL or pasted in **Admin → Themes**. Example: [themes/aurora/theme.json](themes/aurora/theme.json).

## Public API

`/api/public/monitors.json`, `/api/public/ai.json`, `/api/public/servers.json`, `/api/public/servers/<id>/metrics?hours=6`, `/api/public/incidents.json`, `/api/public/maintenance.json`, `/api/badge/<monitor-id>` (`?type=uptime`). CORS is open.

## Releases

Pushing a tag that starts with `v` runs `.github/workflows/release.yml`:

- `vigil-agent-{linux-amd64,linux-arm64,linux-armv7,darwin-amd64,darwin-arm64,windows-amd64.exe}` and the matching `vigil-prober-*` binaries are attached to the GitHub release; the one-line installers download from `releases/latest/download`.
- `ghcr.io/heartnathan/vigil-agent` and `ghcr.io/heartnathan/vigil-prober` images are pushed (amd64 + arm64). New GHCR packages are private; set them to public in the package settings so `docker run` works without logging in.

```bash
git tag v0.1.0 && git push origin v0.1.0
```

Building from source:

```bash
(cd prober && CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o vigil-prober .)   # Go 1.22+
(cd agent && cargo build --release)                                                  # Rust stable; binary in agent/target/release/
```

## Security notes

- Admin session: HMAC-signed, `HttpOnly; Secure; SameSite=Strict` cookie + a required `x-vigil` header on writes (CSRF), login throttled to 10 failures / 15 min per IP.
- API keys, bot tokens, webhook URLs and passwords are AES-GCM encrypted in D1 and masked in the admin API.
- Agent and prober tokens are stored as SHA-256 hashes and shown once.
- Webhook channel: optional `secret` adds an `x-vigil-signature: sha256=…` HMAC header.

## Retention

Raw batched results 36 h (`BEATS_RETENTION_H`), agent samples 48 h, hourly rollups 8 days, daily rollups 400 days, resolved incidents 120 days.

## License

[MIT](LICENSE)
