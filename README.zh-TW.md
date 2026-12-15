# Vigil

**自架的一站式監控與狀態頁：可用性檢查、主機 Agent、AI 模型監控，以及訂閱別人的公開狀態，全部放在同一處。**
完全跑在 Cloudflare Workers **免費方案**上（Workers + D1 + Cache API；不使用 R2、不使用 KV、不需任何付費功能）。

[English](README.md)

## 功能

| 項目 | 內容 |
| --- | --- |
| 可用性與心跳 | HTTP／關鍵字、TCP、Push 心跳；可選 SSL 憑證到期（CT 紀錄）、網域到期（RDAP）、DNS（DoH）檢查，都由 Worker 直接執行 |
| Go 探針 | 原生 UDP、ICMP、DNS（自訂解析器）、TLS（實際送出的憑證）、WebSocket 交握，也能從你自己的網路跑 HTTP/TCP |
| 內網服務 | 把 http／keyword／tcp／icmp 監控指派給主機 Agent（`runner = agent:<id>`） |
| 訂閱監控 | 把其他網站的狀態併入你的頁面：Uptime Kuma、Vigil、Statuspage 相容格式、純 JSON（描述檔對應欄位）；支援官方與第三方訂閱倉庫 |
| 主機 Agent | CPU、記憶體、Swap、磁碟、負載、網路速率、開機時間；具遲滯的門檻警報；`/servers` 上可並排比較多台機器 |
| AI 模型 | OpenAI Chat Completions、OpenAI Responses、Anthropic Messages、Gemini，閘道與本機模型（Ollama、LM Studio、vLLM）也可。可從渠道匯入模型、自訂請求參數，量測延遲與首字延遲，並有專屬 `/ai` 頁面 |
| 頁面 | `/` 監控、`/servers` 機器、`/ai` 模型；每頁可關閉、綁定自己的網域、依分組篩選、在維護時段切換成維護頁，並可套用主題（內建 3 款＋可安裝第三方主題包） |
| 通知 | Telegram、Slack、Discord、Microsoft Teams、飛書／Lark、Matrix、ntfy、Gotify、Bark、Pushover、Email（Resend）、帶簽章的 Webhook。可用全域規則（事件＋標籤／分組／類型）或每個監控指定渠道來路由；每個渠道可設定自己的訊息語言 |
| 語言 | English、正體中文、日本語、한국어、Español、Français、Deutsch、فارسی（由右至左）。**不支援簡體中文**：`zh-CN`／`zh-SG`／`zh-Hans` 一律退回英文 |

## 為免費額度而設計

| 免費方案限制 | Vigil 的做法 |
| --- | --- |
| D1 每天寫入 10 萬列 | 檢查結果**批次寫入**：每次排程／探針回報／Agent 回報／訂閱抓取只寫一列，而不是每個檢查一列。`monitor_state` **只在狀態改變時**才寫。排程採**時槽制**（`分鐘 % 間隔 == id % 間隔`），不必每次寫 `next_due`。Push 心跳每半個間隔最多寫一次。Agent 每 5 分鐘把所有取樣放進同一列。 |
| D1 每天讀取 500 萬列 | 公開頁面走兩層快取（isolate 記憶體＋Cache API）：即時狀態 60 秒、今日彙總 10 分鐘、90 天紀錄 1 小時。歷史資料**在 D1 內用 `json_each` 預先彙總**（小時 → 日），Worker 不必解析原始資料。 |
| 每次呼叫 10 ms CPU | 等待網路不算 CPU；回應內容有讀取上限；彙總交給 SQL；伺服器端輸出 HTML，不用框架。 |
| 每次呼叫 50 個子請求 | `MAX_CHECKS_PER_TICK`（35）。超出的檢查透過自我 service binding 分派到新的呼叫，各自擁有額度。 |
| 每天 10 萬次請求 | 每分鐘一次排程（每天 1,440 次）。Agent 預設每 300 秒回報（每台每天 288 次），檢查狀態改變時立即回報；探針每分鐘回報一次。 |
| KV 每天 1 千次寫入 | 不使用 KV；登入限流與快取都用 Cache API。 |

管理後台會依目前設定估算每日 D1 讀寫量與 Worker 請求數。粗估：50 個監控（1–5 分鐘）、5 台機器、1 個探針、5 個訂閱 ≈ 每天 1.5 萬列寫入（約額度的 15%）。

> Cache API 在 `*.workers.dev` 上不會生效。Vigil 照樣能用（記憶體快取會擋掉大部分讀取），但建議綁自訂網域。

## 部署

需求：Cloudflare 帳號（免費）、Node 22 以上（鎖定的 Wrangler 4 需要 Node ≥ 22.19）。

```bash
cd worker
npm install
npx wrangler login
npx wrangler d1 create vigil            # 把 database_id 填進 wrangler.toml
npm run db:init                         # 把資料表遷移套用到遠端 D1
npx wrangler secret put ADMIN_PASSWORD
npx wrangler secret put SECRET_KEY      # 32 字元以上的隨機字串：簽署登入狀態、加密 API 金鑰與通知密鑰
npm run deploy
```

接著打開 `https://<你的-worker>/admin`。

`wrangler.toml` 的 `OFFICIAL_REPO`、`worker/src/pages/install.ts` 的安裝腳本，以及後台的 Docker 指令都指向 `heartnathan/vigil`。若你 fork 了這個專案，請把這些檔案（以及 `prober/go.mod`、`subscriptions/index.json`）裡的 `heartnathan` 換成你自己的 GitHub 帳號；`OFFICIAL_REPO` 抓不到時會改用內建的官方訂閱倉庫副本。

Agent 與探針的一行安裝指令會從 **GitHub Releases** 下載執行檔，使用前請先發布版本（見[發布版本](#發布版本)）。

自訂網域：在 Cloudflare 後台 **Workers → 你的 Worker → Settings → Domains & Routes** 加入網域，再到 **後台 → 頁面** 設定該頁的網域。之後該網域只會顯示綁定到它的頁面。

### 本機開發

```bash
cd worker
printf 'ADMIN_PASSWORD=test-pass\nSECRET_KEY=local-dev-secret-key-1234567890\n' > .dev.vars
npm run db:init:local
npx wrangler dev --test-scheduled      # 手動觸發排程：curl "localhost:8787/__scheduled?cron=*+*+*+*+*"
./test/smoke.sh                        # 端對端冒煙測試（或 npm test）
```

## 設定

Worker 變數（`wrangler.toml` 的 `[vars]`）與密鑰：

| 名稱 | 預設 | 用途 |
| --- | --- | --- |
| `ADMIN_PASSWORD`（密鑰） | — | 後台密碼（必填） |
| `SECRET_KEY`（密鑰） | — | 32 字元以上隨機字串，簽署登入狀態並加密 API 金鑰與渠道密鑰。更換後已儲存的密鑰將無法解密 |
| `MAX_CHECKS_PER_TICK` | `35` | 每次排程呼叫內執行的檢查數，其餘透過 `SELF` service binding 分派 |
| `BEATS_RETENTION_H` | `36` | 原始批次結果保留時數 |
| `AGENT_METRICS_RETENTION_H` | `48` | Agent 取樣保留時數 |
| `DEFAULT_LANG` | `en` | 瀏覽器未提供可用語言時的頁面語言 |
| `OFFICIAL_REPO` | 本倉庫的 `subscriptions/index.json` | 官方訂閱倉庫 |

`SELF` service binding 指向名為 `vigil` 的 Worker；若改了 Worker 名稱，`service` 也要一起改。

Agent 與探針的環境變數：

| 名稱 | 使用者 | 用途 |
| --- | --- | --- |
| `VIGIL_SERVER` | agent、探針 | 你的 Vigil 網址（必填） |
| `VIGIL_TOKEN` | agent、探針 | 在 **後台 → 機器／探針** 取得的 Token（必填） |
| `VIGIL_CONFIG` | agent | `KEY=VALUE` 設定檔路徑；另外也會讀 `/etc/vigil-agent.env` 與執行檔旁的 `vigil-agent.env` |
| `VIGIL_HOST_ROOT` | agent | 在 Docker 中執行時主機檔案系統的掛載點（例如 `/host`） |
| `VIGIL_RELEASES` | 安裝腳本 | 執行檔的替代下載位置（等同 `--releases URL`） |

## 監控類型

| type | target | runner | 選項（`config` JSON） |
| --- | --- | --- | --- |
| `http` / `keyword` | 網址 | worker、prober、agent | `method`、`headers`、`body`、`expect_status`（"200-299,301"）、`keyword`、`keyword_invert`、`follow_redirects`、`degraded_ms`、`ssl_check`、`domain_check`、`cert_warn_days`、`domain_warn_days` |
| `tcp` | host:port | worker、prober、agent | —（Workers 封鎖 25 埠） |
| `push` | （自動產生的 token） | worker | `grace_s`。呼叫 `GET/POST /api/push/<token>?status=up|down&msg=…&ping=ms` |
| `dns` | 名稱 | worker（DoH）、prober | `record`（A、AAAA、CNAME、MX、TXT、NS）、`expect`、`resolver`（DoH 網址）／`server`（探針） |
| `ssl` | 主機 | worker（CT 紀錄）、prober | `warn_days` |
| `domain` | 主機 | worker（RDAP） | `warn_days` |
| `udp` | host:port | prober | `payload` / `payload_hex`、`expect_response`、`expect` |
| `icmp` | 主機 | prober、agent | — |
| `tls` | host[:port] | prober | `sni`、`warn_days`、`ignore_verify` |
| `ws` | ws:// 或 wss:// 網址 | prober | `origin` |
| `ai` | 模型 id | worker | `channel_id`、`model`、`prompt`、`max_tokens`、`stream`（量測首字延遲）、`expect`、`params`（合併進請求）、`degraded_ms` |

UDP：未設定 `expect_response` 時，逾時沒有回應視為正常（"open|filtered"）；要求必須收到回應請設 `expect_response: true`。

`retries` 為連續失敗幾次才判定為中斷。維護時段會讓全部或指定監控靜音，可設定每天或每週重複。

## Go 探針

```bash
curl -fsSL https://status.example.com/install/prober.sh | sudo sh -s -- --token <TOKEN>
# 或
docker run -d --restart=always --cap-add=NET_RAW -e VIGIL_SERVER=https://status.example.com -e VIGIL_TOKEN=<TOKEN> ghcr.io/heartnathan/vigil-prober
# 除錯：把所有指派的監控各跑一次
VIGIL_SERVER=… VIGIL_TOKEN=… vigil-prober once
```

在 **後台 → 探針** 建立探針並取得 Token，再把監控的 `runner` 設為 `prober`。

## 主機 Agent

```bash
curl -fsSL https://status.example.com/install/agent.sh | sudo sh -s -- --token <TOKEN>     # Linux（systemd）／macOS（launchd）
docker run -d --name vigil-agent --restart=always --net=host --pid=host -v /:/host:ro \
  -e VIGIL_SERVER=https://status.example.com -e VIGIL_TOKEN=<TOKEN> -e VIGIL_HOST_ROOT=/host ghcr.io/heartnathan/vigil-agent
# Windows（以系統管理員身分開啟 PowerShell）：安裝開機時以 SYSTEM 執行的排程工作
$env:VIGIL_SERVER="https://status.example.com"; $env:VIGIL_TOKEN="<TOKEN>"; .\vigil-agent.exe --install
```

每台機器的門檻：`{"cpu":90,"mem":90,"disk":90,"load":4}`（0 代表停用）。最近三次取樣的平均值超過門檻時發出警報，低於門檻 5 點後解除。公開頁面永遠不會顯示主機名稱與 IP。

## AI 模型

1. **後台 → AI 渠道**：新增渠道並選擇協定與 Base URL（`https://api.openai.com/v1`、`https://api.anthropic.com/v1`、`https://generativelanguage.googleapis.com/v1beta`、`http://your-ollama:11434/v1` 或任何閘道）。金鑰以 `SECRET_KEY` 加密。
2. **匯入模型**：列出渠道的模型，勾選要監控的項目。預設間隔 15 分鐘（每次檢查都是一次真實的小型 API 呼叫，請留意用量費用）。
3. 模型會出現在 `/ai`，顯示狀態、延遲、首字延遲、可用率與 30 天紀錄。`page = ai` 的訂閱（例如 OpenAI、Claude 範本）也會顯示在這裡。

## 訂閱

**後台 → 訂閱 → 瀏覽範本** 會列出官方倉庫（Uptime Kuma、Vigil、Statuspage、純 JSON，以及現成的 OpenAI、Claude、GitHub、Discord、Cloudflare）。第三方倉庫可在 **後台 → 訂閱倉庫** 新增。倉庫與 JSON 描述檔格式見 [subscriptions/README.md](subscriptions/README.md)。每個元件都會變成唯讀監控，擁有自己的可用率紀錄與變更警報（`sub_change` 事件）。

其他 Vigil 實例也能訂閱你的狀態：公開 JSON 位於 `/api/public/monitors.json` 與 `/api/public/ai.json`。

## 主題

內建 `default`（自動淺色／深色）、`midnight`、`paper`。主題包是一個 JSON 描述檔，包含 CSS 變數、可選的深色變數，以及最多 24 KB 的額外 CSS，可從網址安裝或在 **後台 → 主題** 貼上。範例：[themes/aurora/theme.json](themes/aurora/theme.json)。

## 公開 API

`/api/public/monitors.json`、`/api/public/ai.json`、`/api/public/servers.json`、`/api/public/servers/<id>/metrics?hours=6`、`/api/public/incidents.json`、`/api/public/maintenance.json`、`/api/badge/<monitor-id>`（`?type=uptime`）。CORS 全開。

## 發布版本

推送以 `v` 開頭的標籤會執行 `.github/workflows/release.yml`：

- `vigil-agent-{linux-amd64,linux-arm64,linux-armv7,darwin-amd64,darwin-arm64,windows-amd64.exe}` 與對應的 `vigil-prober-*` 執行檔會附加到 GitHub Release；一行安裝指令從 `releases/latest/download` 下載。
- 推送 `ghcr.io/heartnathan/vigil-agent` 與 `ghcr.io/heartnathan/vigil-prober` 映像（amd64＋arm64）。新的 GHCR 套件預設為私人，請在套件設定改為公開，`docker run` 才不需登入。

```bash
git tag v0.1.0 && git push origin v0.1.0
```

從原始碼建置：

```bash
(cd prober && CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o vigil-prober .)   # Go 1.22+
(cd agent && cargo build --release)                                                  # Rust stable；執行檔在 agent/target/release/
```

## 安全性

- 後台登入：HMAC 簽章的 `HttpOnly; Secure; SameSite=Strict` Cookie，寫入請求必須帶 `x-vigil` 標頭（防 CSRF），每個 IP 每 15 分鐘最多失敗 10 次。
- API 金鑰、Bot Token、Webhook 網址與密碼都以 AES-GCM 加密存入 D1，後台 API 一律遮罩。
- Agent 與探針 Token 以 SHA-256 雜湊儲存，只顯示一次。
- Webhook 渠道：設定 `secret` 會加上 `x-vigil-signature: sha256=…` HMAC 標頭。

## 資料保留

原始批次結果 36 小時（`BEATS_RETENTION_H`）、Agent 取樣 48 小時、每小時彙總 8 天、每日彙總 400 天、已解決事件 120 天。

## 授權

[MIT](LICENSE)
