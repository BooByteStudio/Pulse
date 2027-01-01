# BooByte Pulse

[![CI](https://github.com/BooByteStudio/Pulse/actions/workflows/ci.yml/badge.svg)](https://github.com/BooByteStudio/Pulse/actions/workflows/ci.yml)
[![License: AGPL-3.0-only](https://img.shields.io/badge/License-AGPL--3.0--only-FF4F17.svg)](./LICENSE)
[![Zero Dependencies](https://img.shields.io/badge/dependencies-0-22E58A.svg)](./package.json)
[![MCP Security Grade A+](https://boobyte.com/badge/mcp-audit/BooByteStudio/Pulse.svg)](https://boobyte.com/mcp-audit?repo=BooByteStudio%2FPulse)
[![BooByte Pulse MCP server - quality and maintenance score on Glama](https://glama.ai/mcp/servers/BooByteStudio/Pulse/badges/score.svg)](https://glama.ai/mcp/servers/BooByteStudio/Pulse)

<a href="https://boobyte.com/card">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://boobyte.com/card/BooByteStudio/Pulse.svg?theme=signal-oled&npm=boobyte-pulse">
    <source media="(prefers-color-scheme: light)" srcset="https://boobyte.com/card/BooByteStudio/Pulse.svg?theme=daylight-paper&npm=boobyte-pulse">
    <img alt="BooByte Pulse Live Telemetry Card" src="https://boobyte.com/card/BooByteStudio/Pulse.svg?theme=signal-oled&npm=boobyte-pulse">
  </picture>
</a>

**Zero-dependency local-first analytics dashboard + read-only OTP-safe MCP server (`AGPL-3.0-only`).**

BooByte Pulse runs strictly on `127.0.0.1` with **0 runtime npm dependencies**, **zero cloud backend**, **zero signup**, and **zero telemetry**. Track **GitHub Asset Hits & 14-day Repo Traffic** (zero token needed for public stars/releases; optional **Fine-Grained PAT** with `Administration: Read-only` + `Metadata: Read-only`, zero write access), **npm / PyPI / Docker Hub**, **YouTube**, **Instagram / Facebook Reels**, **TikTok**, **X**, and a **read-only Gmail support inbox** (`OTP_LEAK_COUNT=0`) across **4 Precision Instrument themes** (`Signal OLED`, `Daylight Paper` light mode, `Lab Ice`, `Swiss Mono`) using 100% OS system fonts.

- **Try instantly in Demo Mode:** `npx -y boobyte-pulse --demo`
- **Start live local dashboard (`127.0.0.1:8791`):** `npx -y boobyte-pulse`
- **Connect local AI agents (read-only OTP-safe 6-tool MCP server):** `npx -y boobyte-pulse --mcp`

**Watch the 2-minute 4K walkthrough (v1.0.0 Windows installer & setup):** [BooByte Pulse v1.0.0 Launch Demo on YouTube](https://www.youtube.com/watch?v=mdaYaF6TC1Y) | [Windows Installer Release (`v1.0.0`)](https://github.com/BooByteStudio/Pulse/releases/tag/v1.0.0)

![BooByte Pulse Live Demo (Signal OLED, Daylight Paper Light Mode, Flex Card, and MCP)](docs/demo.gif)

![BooByte Pulse Dashboard](docs/screenshot-dashboard.png)

---

## Quickstart

Requires **Node.js 20.11+** (`0` external npm packages installed):

```bash
# Preview every panel, all 4 themes, and the PNG Flex Card Studio with sample data
npx -y boobyte-pulse --demo

# Start live on http://127.0.0.1:8791/ (opens 10-second zero-key setup on first run)
npx -y boobyte-pulse

# Or run as a read-only, OTP-safe MCP stdio server for local AI agents (OTP_LEAK_COUNT=0)
npx -y boobyte-pulse --mcp
```

Run from source:

```bash
git clone https://github.com/BooByteStudio/Pulse.git
cd Pulse
npm start
```

### CLI Flags

| Flag | Description |
| :--- | :--- |
| `--port <num>` | Loopback port (default: `8791`, env: `BOOBYTE_PULSE_PORT`; auto-detects existing instance) |
| `--demo` | Start in Demo Mode with sample repo, package, and multi-platform video data |
| `--no-open` | Start the loopback server without opening a browser tab |
| `--check-only` | Print compact JSON deltas since your last saved baseline and exit |
| `--mark-seen` | Save current totals and comment IDs as the seen baseline and exit |
| `--mcp` | Run zero-dependency, read-only, OTP-safe MCP server over stdio for local AI agents |
| `--data-dir <dir>` | Custom directory for local config and encrypted vault (`BOOBYTE_PULSE_DATA_DIR`) |

---

## Use With Local AI Agents (Zero-Dependency Read-Only MCP Server)

Give **Claude Code**, **Cursor**, **Antigravity**, **OpenCode / SAI**, **LM Studio**, or **Ollama** agents direct, token-cheap access to your release stats, Video Showdown, Growth Monitor, and triaged support inbox without ever handing an LLM your raw OAuth tokens, vault keys, or 2FA codes:

- **Zero scraping tokens & zero runtime dependencies:** Pure Node.js JSON-RPC 2.0 over stdio (`0` external npm packages). Reads from your live `127.0.0.1:8791` cache when running, or runs in-process automatically when the web UI is closed.
- **Strictly read-only (0 write/mutation tools):** No tool can post comments, edit drafts, modify config, or send email.
- **Automatic OTP / 2FA, URL & Token Scrubbing:** Default-deny URL allowlist + deep scrubber strips zero-width-split, HTML-entity-obfuscated, hyphenated, and prefixed OTP codes (`G-123456`, `123-456`), percent-encoded & Markdown-wrapped magic/reset links, standalone JWTs, Base64 tokens, and credential keys before returning JSON to the LLM (`OTP_LEAK_COUNT=0`).

Drop this single block into your MCP client config (or copy standard `mcpServers`, OpenCode `"mcp"`, or `curl` from `[MCP]` / **Settings -> Local AI / MCP Quick-Connect** / `Ctrl+K`):

```json
{
  "mcpServers": {
    "boobyte-pulse": {
      "command": "npx",
      "args": ["-y", "boobyte-pulse", "--mcp"]
    }
  }
}
```

OpenCode (`opencode.json`) format:

```json
{
  "mcp": {
    "boobyte-pulse": {
      "type": "local",
      "command": ["npx", "-y", "boobyte-pulse", "--mcp"],
      "enabled": true
    }
  }
}
```

### Read-Only MCP Tools

| Tool | Arguments | What It Returns |
| :--- | :--- | :--- |
| `pulse_get_snapshot` | `refresh?: boolean`, `demo?: boolean`, `format?: "json"\|"markdown"` | Full sanitized metrics, deltas, GitHub Asset Hits & 14-day Repo Traffic, npm/PyPI/Docker, YouTube, Meta, TikTok, X, Funnel Referrer Integrity, and runtime telemetry (or concise OTP-scrubbed Markdown digest with `format: "markdown"`) |
| `pulse_get_inbox` | `priority?: "all"\|"P0"\|"P1"`, `limit?: number` | Read-only support triage inbox + outside social comments with OTP/2FA codes and verification links strictly redacted |
| `pulse_get_showdown` | `sortBy?: "total"\|"yt"\|"ig"\|"fb"\|"tt"\|"x"` | Cross-Platform Video Showdown matrix sorted by chosen metric |
| `pulse_get_growth` | *(none)* | Growth & Distribution Monitor (`winget` PRs, directories, outreach waves, funnel health, wait-walls) |
| `pulse_get_drafts` | *(none)* | Locally staged drafts from `drafts.json` with hygiene lint status |
| `pulse_get_tech_wire` | `category?: "all"\|"benchmarks"\|"coding-agents"\|"local-ai"\|"models"\|"hardware"\|"devtools"`, `limit?: number` | Twice-daily BooByte AI Tech Wire (`boobyte.com/news`) benchmarks, coding-agent leaderboards, local-AI hardware dispatches, and model releases (`score`, `upvoteCount`, `commentCount`, `discussUrl`, `externalUrl`, `whyItMatters`) |

---

## What It Does

- **Zero-Key Release & Package Tracking:** Paste a bare handle or a full URL for GitHub (`torvalds` or `https://github.com/org/repo`), YouTube (`@handle` or channel URL), npm (`vite`, `@scope/pkg`, or `npmjs.com` URL), PyPI, or Docker Hub to load live numbers immediately without creating developer portal apps.
- **Honest GitHub Asset Hits & 14-Day Repo Traffic:** Separates binary installers from checksums/manifests while transparently disclosing that public GitHub Release counts include automated `winget` validation VMs, AV scanners, and mirror bots. Public stars and releases need no token at all; when configured with an optional **Fine-Grained GitHub PAT** (`Selected repositories`, `Administration: Read-only` + `Metadata: Read-only`, short expiry, zero Code/Contents write access), Pulse also queries the GitHub Repo Traffic API for real **14-day unique visitors, clones, and top referrers**. Also tracks open/merged PRs in external package repos such as `microsoft/winget-pkgs`.
- **Cross-Platform Video Showdown:** Clusters the same video across YouTube, Instagram Reels, Facebook Reels, TikTok, and X by normalized title tokens and a 72-hour publish window so you can compare views side by side in one row.
- **Precision Instrument UI & 4 Curated Themes (`[T]` / `Ctrl+K`):** Switch effortlessly between **Signal OLED** (default `#000000` + Signal Orange `#FF4F17`), **Daylight Paper** (light mode), **Lab Ice** (dark `#38BDF8`), and **Swiss Mono** (light black-on-white), with `[DENSE]` compact mode (`[D]`), sortable hairline tables, `[Copy curl]`/`[Copy JSON]`/`[MCP]` micro-actions, live runtime telemetry rail, zero-library `crispEdges` SVG sparklines, and 100% OS system fonts.
- **Local HTML5 Canvas Share Cards (`1200x675` & `1080x1080`):** Exports theme-matched Precision Instrument PNG milestone cards locally in your browser (Dark OLED or Light Daylight). Revenue metrics are unchecked by default, and the `boobyte.com/pulse` footer credit is a persisted 1-click toggle.

![BooByte Pulse Flex Card Studio](docs/screenshot-flex-card.png)

- **Unified Official-API Comment Inbox:** Aggregates outside comments from YouTube Data API v3, Instagram, Facebook, and X, with direct 1-click replies on Meta Graph API v22.0 and X API v2.
- **Optional Aggregate Store Funnel & Markdown Digest:** Reads any aggregate JSON endpoint returning order, download, checkout-click, and referrer-host counts while discarding non-numeric and PII fields, flagging `clicks > downloads` / direct-hit skew cleanly. Export a concise, OTP-scrubbed founder briefing anytime via `GET /api/digest.md`, `[Copy Markdown]` (`[M]`), `Ctrl+K`, or MCP `pulse_get_snapshot({ format: "markdown" })`.

---

## How GitHub Asset Hits & 14-Day Repo Traffic Work

GitHub's public `/releases` REST API exposes an integer `download_count` per release asset and does **not** expose CDN User-Agent logs. Public GitHub asset totals routinely include automated downloads from `winget-pkgs` validation VMs, antivirus scanners, and release mirror bots, so Pulse labels them honestly as **GitHub Asset Hits** rather than verified human installs.

To give you the clearest signal possible, Pulse shows both release asset breakdown and optional Repo Traffic side by side:

1. **Separates binary installers from metadata:** Checksums and updater files (`SHA256SUMS.txt`, `.sha256`, `.sig`, `.blockmap`, `latest.yml`, manifests) are isolated under `CHK`, while actual packages/archives (`.exe`, `.msi`, `.msix`, `.apk`, `.aab`, `.dmg`, `.pkg`, `.AppImage`, `.deb`, `.rpm`, `.flatpak`, `.snap`, `.zip`, `.tar.gz`, `.7z`) are totaled under `Installer Asset Hits`, alongside a filtered figure that subtracts `crawlerHitsPerAsset` (default `3`, configurable from `0` to `20` in Settings).
2. **Optional 14-day Unique Repo Traffic (Least-Privilege PAT):** Public stars and release asset hits require **zero token**. To unlock `/repos/:owner/:repo/traffic/views`, `/traffic/clones`, and `/traffic/popular/referrers` for real **14-day unique GitHub visitors, unique cloners, and top referrers**, create a **Fine-Grained GitHub PAT** scoped strictly to **Selected repositories**, **`Administration: Read-only`** + **`Metadata: Read-only`**, with a **short expiration** and **zero Code/Contents write access**. Without a token or on `403`, Pulse degrades cleanly with zero errors.

---

## Data Sources

| Source | Auth Required? | Endpoints & Scope |
| :--- | :--- | :--- |
| **GitHub Releases, Traffic & PRs** | Zero-key (`60/hr`, public stars/releases), optional Fine-Grained PAT (`5,000/hr` + 14d traffic; Selected repos, `Administration: Read-only` + `Metadata: Read-only`, short expiry, zero write) | Public repos, release asset hits, optional 14-day unique visitors/clones/referrers (`/traffic/*`), stars/forks/issues, external PR search, ETag `304` + rate-limit disk cache |
| **npm / PyPI / Docker Hub** | Zero-key | `api.npmjs.org` (30d/7d, scoped & unscoped), `pypistats.org` (30d/7d), `hub.docker.com` (pulls & stars) |
| **YouTube** | Zero-key Atom feed, optional `YOUTUBE_DATA_API_KEY` | Resolves `@handle`, channel URL, or `UC...` ID; Data API v3 adds subscriber count and comment inbox |
| **Instagram Business** | Optional Meta Graph API v22.0 | Auto-detects IG Business ID from Meta token; Reel `views` & `reach` (`instagram_manage_insights`), comments, direct replies |
| **Facebook Page** | Optional Meta Graph API v22.0 | Auto-detects Page ID from Meta token; Page followers, Facebook Reels views/likes/comments, direct replies |
| **TikTok** | Optional TikTok Display API v2 | `user.info.basic`, `user.info.stats`, `video.list` (`max_count: 20`), single-flight rotating refresh token |
| **X / Twitter** | Optional BYOK X API v2 OAuth 2.0 | User metrics, recent post impressions/likes, mentions, direct replies, rotating refresh token |
| **Custom Store Funnel** | Optional JSON URL | Aggregate orders, gross cents, checkout clicks, conversion rate (all non-numeric/PII keys stripped) |

---

## Local Encryption & At-Rest Storage Architecture

All local files live under `%LOCALAPPDATA%\BooBytePulse` (Windows), `~/Library/Application Support/BooBytePulse` (macOS), or `~/.config/boobyte-pulse` (Linux), overridable via `--data-dir` / `BOOBYTE_PULSE_DATA_DIR`.

BooByte Pulse protects **both** API credentials and cached metrics, baselines, drafts, and feed caches at rest with `AES-256-GCM`, while keeping support and social inbox messages strictly ephemeral in RAM (`0` inbox message bodies written to disk):

| Local Path / Resource | At-Rest Storage & Encryption | Contents & Lifecycle |
| :--- | :--- | :--- |
| `credentials.vault.json` | **`AES-256-GCM`** (`96-bit` random IV, `128-bit` auth tag) + OS ACL (`icacls` / `0600`) | Optional API keys and OAuth refresh tokens (`GET /api/credentials` returns boolean presence flags only; raw secrets never leave the vault over HTTP) |
| `snapshot-cache.json` | **`AES-256-GCM`** (`96-bit` random IV, `128-bit` auth tag) + OS ACL (`icacls` / `0600`) | Cached aggregate release, package, funnel, and channel metrics (inbox emails and social comment bodies are stripped before disk encryption; legacy plaintext caches auto-migrate in place) |
| `github-cache.json` | **`AES-256-GCM`** (`96-bit` random IV, `128-bit` auth tag) + OS ACL (`icacls` / `0600`) | GitHub ETag `304` and rate-limit (`403`/`429`) response cache (`schemaVersion: 5`, auto-migrates legacy plaintext) |
| `state.json` | **`AES-256-GCM`** (`96-bit` random IV, `128-bit` auth tag) + OS ACL (`icacls` / `0600`) | 14-day aggregate delta baseline and opaque seen comment IDs (`seenCommentIds`, zero message bodies or emails) |
| `drafts.json` | **`AES-256-GCM`** (`96-bit` random IV, `128-bit` auth tag) + OS ACL (`icacls` / `0600`) | Locally staged post and video drafts (`createDraftStore`, auto-migrates legacy plaintext) |
| `growth-tracker.json` & `growth-cache.json` | **`AES-256-GCM`** (`96-bit` random IV, `128-bit` auth tag) + OS ACL (`icacls` / `0600`) | Local PR/directory/outreach/wait-wall tracker items and 5-minute PR/route status cache (Gmail reply cross-matching runs strictly in RAM) |
| `tech-wire-cache.json` | **`AES-256-GCM`** (`96-bit` random IV, `128-bit` auth tag) + OS ACL (`icacls` / `0600`) | 15-minute offline fallback cache for public `boobyte.com/news` benchmark dispatches |
| `.vault.key` | **Windows `DPAPI (CurrentUser)`** (`ProtectedData.Protect` `dpapi:...`) + `icacls` user-SID ACL; **POSIX `0600`** on macOS/Linux | `256-bit` master key shared by the credential vault and encrypted local caches (passed via `stdin`/`stdout`, never CLI arguments) |
| **Support & Social Inbox** *(Gmail, YouTube Held, Social Comments)* | **Ephemeral in-memory RAM only (`0` disk cache files)** | Fetched read-only on demand (`gmail.readonly` GET-only + official comment APIs), held strictly in process memory, stripped before `snapshot-cache.json` writes, and recursively OTP/secret-scrubbed on MCP outputs (`OTP_LEAK_COUNT=0`) |
| `pulse.config.json` | Plain JSON (non-secret configuration) | Public channel handles, repository names, package names, and UI theme/watermark preferences (`0` tokens, `0` metrics, `0` inbox messages) |
| `exports/*.png` | User-initiated PNG image files | Created only when you explicitly click Flex Card PNG export / Beam handoff |

---

## Security & Local Threat Model

- **Loopback Only:** Binds strictly to `127.0.0.1` (never `0.0.0.0`).
- **Zero Startup Phone-Home:** Makes zero outbound network requests until you configure a data source, and never pings `boobyte.com` for update checks, license checks, or usage analytics.
- **DNS-Rebinding & CSRF Guards:** Rejects unexpected `Host` headers outside `127.0.0.1:<port>`, `localhost:<port>`, and `[::1]:<port>` (`403`), blocks `TRACE`/`TRACK` (`405`), enforces `Origin` (including `Origin: null` rejection), `Referer`, `Sec-Fetch-Site` (`same-origin`/`none` only), `X-Pulse-Request: 1`, and `Content-Type: application/json` on all mutating routes (`403`/`415`), blocks cross-site `GET /api/*` probes (`403`), and caps JSON bodies at `32 KiB` (`413`).
- **Strict CSP, CORP & Redirect Hygiene:** `script-src 'self'; style-src 'self'; object-src 'none'; frame-ancestors 'none'` plus `Cross-Origin-Resource-Policy: same-origin` (zero inline scripts or inline handlers). Upstream HTTP redirects across origins automatically strip `Authorization` and `Cookie` headers.
- **Honest Local Threat Boundary:**
  - `AES-256-GCM` at-rest encryption (`.vault.key` wrapped via Windows `DPAPI CurrentUser` / POSIX `0600`) + RAM-only inbox handling protects against browser/XSS inspection, cross-origin `localhost` attacks, accidental screen-shares, LLM/MCP OTP exfiltration, unencrypted file-copy leaks, and other non-admin OS accounts on a shared machine.
  - It does **not** claim to defend against malicious code already executing as your own logged-in OS user (which shares `CurrentUser` DPAPI and `0600` ownership, just like `~/.ssh` or `~/.aws/credentials`). Use least-privilege tokens (such as Fine-Grained GitHub PATs with `Administration: Read-only` + `Metadata: Read-only` and zero write access). See [SECURITY.md](./SECURITY.md) for the complete threat model.

---

## Optional Windows Background Toast Watcher

Run `scripts/pulse-notify.ps1` on a Windows Task Scheduler interval to show a native tray notification only when new comments, installs, stars, or orders arrive:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\pulse-notify.ps1
```

---

## Tests

```bash
npm test
```

Runs the built-in `node:test` suite covering `AES-256-GCM` + Windows DPAPI key wrapping, cross-origin redirect auth stripping, DNS-rebinding and `X-Pulse-Request` CSRF guards, GitHub ETag/403 caching and 14-day Repo Traffic API, npm/PyPI/Docker Hub counters, YouTube `@handle` resolution, Meta insight short-circuiting, TikTok/X token rotation, Video Showdown clustering, read-only Gmail Support Inbox triage + OTP redaction (`OTP_LEAK_COUNT=0`), 4 Precision Instrument themes + strict CSP, BooByte AI Tech Wire (`GET /api/tech-wire` + `[W]` blade), and the 6-tool read-only stdio MCP server (`--mcp`).

---

## More Local-First Tools & Commercial License

BooByte Pulse is part of BooByte Studio's zero-telemetry local-first suite alongside [ThreadDrift](https://boobyte.com/mcp) (AI drift/context-loss detector & MCP), [JOAT](https://boobyte.com/joat), [FireFly](https://boobyte.com/firefly), [Beam](https://boobyte.com/beam), and [Vox](https://boobyte.com/vox). You can also browse desktop releases on our indie storefront at [boobyte.itch.io](https://boobyte.itch.io).

Pulse is free forever under `AGPL-3.0-only` for personal and open-source local use. Teams, agencies, or supporters who want the **Pulse Commercial / Non-AGPL Rider**, watermark-free Live README SVG cards, and all BooByte Pro desktop apps can grab the unified **[$29.99 Founding Studio Pass](https://boobyte.com/pricing)**.

---

## License & Trademarks

- **Code:** GNU Affero General Public License v3.0 (`AGPL-3.0-only`). See [LICENSE](./LICENSE).
- **Trademarks:** `BooByte`, `BooByte Studio`, and `BooByte Pulse` are trademarks of BOOBYTE LLC and are not granted under the AGPL-3.0 copyright license. Modified forks or third-party hosted deployments must follow [TRADEMARK.md](./TRADEMARK.md) and AGPL-3.0 source disclosure terms.

Built by [BooByte Studio](https://boobyte.com) | [boobyte.com/pulse](https://boobyte.com/pulse) | [boobyte.itch.io](https://boobyte.itch.io) | [CHANGELOG.md](./CHANGELOG.md)
