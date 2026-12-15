-- Vigil schema (Cloudflare D1 / SQLite)
-- Design rule: raw check results are written in BATCHES (one row per cron tick /
-- prober push / agent push), never one row per check. Per-monitor state is only
-- rewritten when something changes. This keeps D1 writes far under the free
-- tier's 100k rows/day even with dozens of monitors at 1-minute intervals.

CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- Groups shown on public pages
CREATE TABLE IF NOT EXISTS groups (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT NOT NULL,
  page       TEXT NOT NULL DEFAULT 'monitors',   -- monitors | servers | ai
  sort       INTEGER NOT NULL DEFAULT 0
);

-- Every checkable thing: http, tcp, push, dns, ssl, domain, udp, icmp, tls, ws, ai, sub (subscribed component)
CREATE TABLE IF NOT EXISTS monitors (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT NOT NULL,
  type        TEXT NOT NULL,
  target      TEXT NOT NULL DEFAULT '',          -- url / host:port / domain
  interval_s  INTEGER NOT NULL DEFAULT 300,
  timeout_ms  INTEGER NOT NULL DEFAULT 10000,
  retries     INTEGER NOT NULL DEFAULT 1,        -- consecutive failures before DOWN
  runner      TEXT NOT NULL DEFAULT 'worker',    -- worker | prober | agent:<id>
  config      TEXT NOT NULL DEFAULT '{}',        -- type specific JSON (encrypted fields prefixed enc:)
  group_id    INTEGER,
  public      INTEGER NOT NULL DEFAULT 1,
  enabled     INTEGER NOT NULL DEFAULT 1,
  channels    TEXT NOT NULL DEFAULT '',          -- explicit channel ids "1,3" (empty = global rules)
  tags        TEXT NOT NULL DEFAULT '',
  sort        INTEGER NOT NULL DEFAULT 0,
  created_at  INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS idx_monitors_push ON monitors(type, target);

-- Current state (one row per monitor, written only on change or when the
-- slow-moving fields (cert/domain expiry) refresh)
CREATE TABLE IF NOT EXISTS monitor_state (
  monitor_id   INTEGER PRIMARY KEY,
  status       INTEGER NOT NULL DEFAULT 2,       -- 0 down, 1 up, 2 pending, 3 maintenance, 4 degraded
  fails        INTEGER NOT NULL DEFAULT 0,
  since        INTEGER NOT NULL DEFAULT 0,       -- status since
  last_check   INTEGER NOT NULL DEFAULT 0,       -- only refreshed on state write
  last_push    INTEGER NOT NULL DEFAULT 0,       -- push monitors: last accepted push
  latency      INTEGER,
  message      TEXT NOT NULL DEFAULT '',
  extra        TEXT NOT NULL DEFAULT '{}'        -- cert_days, domain_days, dns, ttft...
);

-- Batched raw results. data = JSON array of [monitor_id, status, latency_ms, msg?]
CREATE TABLE IF NOT EXISTS beats (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  ts      INTEGER NOT NULL,
  source  TEXT NOT NULL,                         -- cron | prober | agent:<id> | push
  data    TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_beats_ts ON beats(ts);

-- Rollups
CREATE TABLE IF NOT EXISTS uptime_hourly (
  monitor_id INTEGER NOT NULL,
  hour       INTEGER NOT NULL,                   -- unix hour start
  up         INTEGER NOT NULL DEFAULT 0,
  total      INTEGER NOT NULL DEFAULT 0,
  lat_sum    INTEGER NOT NULL DEFAULT 0,
  lat_n      INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (monitor_id, hour)
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS uptime_daily (
  monitor_id INTEGER NOT NULL,
  day        INTEGER NOT NULL,                   -- unix day start (UTC)
  up         INTEGER NOT NULL DEFAULT 0,
  total      INTEGER NOT NULL DEFAULT 0,
  lat_avg    INTEGER,
  PRIMARY KEY (monitor_id, day)
) WITHOUT ROWID;

-- Incidents (opened/closed on transitions; can also be written by admin)
CREATE TABLE IF NOT EXISTS incidents (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  monitor_id  INTEGER,
  title       TEXT NOT NULL,
  body        TEXT NOT NULL DEFAULT '',
  severity    TEXT NOT NULL DEFAULT 'major',     -- minor | major | critical | info
  started_at  INTEGER NOT NULL,
  resolved_at INTEGER,
  public      INTEGER NOT NULL DEFAULT 1,
  manual      INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_incidents_start ON incidents(started_at);

-- Host agents
CREATE TABLE IF NOT EXISTS agents (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT NOT NULL,
  token_hash  TEXT NOT NULL,
  report_s    INTEGER NOT NULL DEFAULT 300,      -- push interval (samples batched inside)
  sample_s    INTEGER NOT NULL DEFAULT 30,
  thresholds  TEXT NOT NULL DEFAULT '{"cpu":90,"mem":90,"disk":90,"load":0}',
  public      INTEGER NOT NULL DEFAULT 1,
  group_id    INTEGER,
  channels    TEXT NOT NULL DEFAULT '',
  info        TEXT NOT NULL DEFAULT '{}',        -- os, arch, cpu model, cores, totals
  last_seen   INTEGER NOT NULL DEFAULT 0,
  online      INTEGER NOT NULL DEFAULT 0,
  alerts      TEXT NOT NULL DEFAULT '{}',        -- currently firing threshold alerts
  latest      TEXT NOT NULL DEFAULT '{}',        -- last sample
  sort        INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_agents_token ON agents(token_hash);

-- One row per agent push, samples = JSON array (compact)
CREATE TABLE IF NOT EXISTS agent_metrics (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  agent_id  INTEGER NOT NULL,
  ts        INTEGER NOT NULL,
  samples   TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_agent_metrics ON agent_metrics(agent_id, ts);

-- Go probers
CREATE TABLE IF NOT EXISTS probers (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT NOT NULL,
  token_hash TEXT NOT NULL,
  last_seen  INTEGER NOT NULL DEFAULT 0,
  version    TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_probers_token ON probers(token_hash);

-- AI channels (an API endpoint + key). Models are monitors of type 'ai'.
CREATE TABLE IF NOT EXISTS ai_channels (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT NOT NULL,
  protocol   TEXT NOT NULL,                      -- openai-chat | openai-responses | anthropic | gemini
  base_url   TEXT NOT NULL,
  api_key    TEXT NOT NULL DEFAULT '',           -- AES-GCM encrypted (enc:...)
  headers    TEXT NOT NULL DEFAULT '{}',
  params     TEXT NOT NULL DEFAULT '{}'          -- default custom request params
);

-- Subscription repositories and subscriptions
CREATE TABLE IF NOT EXISTS sub_repos (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  name      TEXT NOT NULL,
  url       TEXT NOT NULL UNIQUE,
  official  INTEGER NOT NULL DEFAULT 0,
  cache     TEXT NOT NULL DEFAULT '',
  fetched_at INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS subscriptions (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT NOT NULL,
  kind        TEXT NOT NULL,                     -- uptime-kuma | vigil | statuspage | json
  url         TEXT NOT NULL,
  descriptor  TEXT NOT NULL DEFAULT '{}',        -- for json kind: mapping descriptor
  interval_s  INTEGER NOT NULL DEFAULT 600,
  page        TEXT NOT NULL DEFAULT 'monitors',  -- monitors | ai
  group_id    INTEGER,
  include     TEXT NOT NULL DEFAULT '',          -- comma list of component names to keep (empty = all)
  enabled     INTEGER NOT NULL DEFAULT 1,
  last_hash   TEXT NOT NULL DEFAULT '',
  last_fetch  INTEGER NOT NULL DEFAULT 0,
  last_error  TEXT NOT NULL DEFAULT ''
);

-- Public pages
CREATE TABLE IF NOT EXISTS pages (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  kind        TEXT NOT NULL,                     -- monitors | servers | ai
  path        TEXT NOT NULL,                     -- / /servers /ai
  domain      TEXT NOT NULL DEFAULT '',          -- optional custom hostname (served at /)
  title       TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  theme       TEXT NOT NULL DEFAULT 'default',
  enabled     INTEGER NOT NULL DEFAULT 1,
  options     TEXT NOT NULL DEFAULT '{}'         -- logo, footer, show_history...
);

CREATE TABLE IF NOT EXISTS themes (
  id        TEXT PRIMARY KEY,                    -- package id
  name      TEXT NOT NULL,
  version   TEXT NOT NULL DEFAULT '',
  source    TEXT NOT NULL DEFAULT '',            -- URL it was installed from
  manifest  TEXT NOT NULL                        -- JSON {vars, css, dark}
);

CREATE TABLE IF NOT EXISTS maintenance (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  title      TEXT NOT NULL,
  body       TEXT NOT NULL DEFAULT '',
  starts_at  INTEGER NOT NULL,
  ends_at    INTEGER NOT NULL,
  pages      TEXT NOT NULL DEFAULT '',           -- page ids that switch to maintenance page ('' = none)
  monitors   TEXT NOT NULL DEFAULT '',           -- monitor ids muted ('' = all, '-' = none)
  repeat_s   INTEGER NOT NULL DEFAULT 0          -- 0 once, 86400 daily, 604800 weekly
);

-- Notifications
CREATE TABLE IF NOT EXISTS channels (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  name      TEXT NOT NULL,
  type      TEXT NOT NULL,                       -- telegram slack discord webhook ntfy gotify bark pushover teams resend
  config    TEXT NOT NULL DEFAULT '{}',          -- secrets encrypted
  lang      TEXT NOT NULL DEFAULT 'en',
  enabled   INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS rules (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  name      TEXT NOT NULL,
  events    TEXT NOT NULL DEFAULT 'down,up',     -- down,up,degraded,cert,domain,agent_offline,agent_online,threshold,sub_change
  match     TEXT NOT NULL DEFAULT '',            -- '' all | tag:prod | group:3 | type:ai
  channels  TEXT NOT NULL,                       -- "1,2"
  enabled   INTEGER NOT NULL DEFAULT 1
);

-- Seed pages
INSERT INTO pages (kind, path, title) VALUES ('monitors', '/', 'Status');
INSERT INTO pages (kind, path, title) VALUES ('servers', '/servers', 'Servers');
INSERT INTO pages (kind, path, title) VALUES ('ai', '/ai', 'AI Models');
