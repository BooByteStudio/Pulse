# BooByte Pulse

**Local-first, `$0/mo` open-source analytics & unified inbox cockpit for indie developers and creators.**

Track **GitHub Releases + Est. Human Installs** (filtering out SHA256/manifest files and CI crawler noise), **npm / PyPI / Docker Hub downloads**, **zero-key YouTube stats**, plus optional official-API **Instagram Reels, Facebook Reels, TikTok, and X** in one pure `#000000` OLED desktop cockpit running strictly on `127.0.0.1`.

Zero cloud database. Zero telemetry. Zero npm runtime dependencies.

---

## Why Indie Devs & Creators Use BooByte Pulse

- **Works in 10 Seconds With Zero API Keys:** Enter your GitHub handle, YouTube `@handle`, and optional npm/PyPI/Docker packages to get live telemetry immediately, or run `--demo` to explore everything in 1 second.
- **Est. Human Installs (Bot-Filtered GitHub Releases):** Separates real installers (`.exe`, `.msi`, `.msix`, `.apk`, `.dmg`, `.AppImage`, `.deb`, `.rpm`, `.zip`) from checksums/manifests and subtracts configurable CI/mirror crawler hits per asset.
- **Cross-Platform Video Showdown:** Automatically matches the same clip across YouTube, Instagram Reels, Facebook Reels, TikTok, and X into one side-by-side matrix with a **Platform Winner** badge and share percentage.
- **1-Click OLED Launch / Growth Flex Card Studio:** Generate crisp pure `#000000` OLED PNG milestone cards (`1200x675` landscape for X/LinkedIn/Show HN/Discord or `1080x1080` square for Instagram) directly on local HTML5 Canvas, with toggleable metrics so you never leak private revenue.
- **Unified Official-API Comment Inbox:** Read outside comments across connected accounts and send 1-click replies via official Meta Graph API v22.0 (Instagram & Facebook) and X API v2.
- **Zero-PII Optional Store Funnel:** Point at any aggregate JSON endpoint (such as `/api/v1/pulse-metrics`) to pair installer downloads with conversion rates while strictly stripping emails, names, and license keys.

---

## 10-Second Quickstart

Requires **Node.js 20.11+** (zero external packages installed):

```bash
# Launch your own local cockpit (opens on http://127.0.0.1:8791/)
npx boobyte-pulse

# Or explore the full interactive OLED dashboard & Flex Card Studio immediately in Demo Mode
npx boobyte-pulse --demo
```

Or run from a local clone:

```bash
git clone https://github.com/BooByteStudio/Pulse.git
cd Pulse
npm start
# or
npm run demo
```

### CLI Options

| Flag | Description |
| :--- | :--- |
| `--port <num>` | Loopback port (default: `8791`, env: `BOOBYTE_PULSE_PORT`) |
| `--demo` | Launch directly in Live Demo Mode with realistic sample telemetry |
| `--no-open` | Start the loopback server without auto-opening a browser tab |
| `--check-only` | Print compact JSON deltas since your last baseline (great for background toast watchers) |
| `--mark-seen` | Save the current snapshot as your baseline and mark comments seen |
| `--data-dir <dir>` | Override local config & encrypted vault directory (`BOOBYTE_PULSE_DATA_DIR`) |

---

## Official Data Sources

| Source | Auth Required? | What It Tracks |
| :--- | :--- | :--- |
| **GitHub Releases & PRs** | Zero-key (optional `GITHUB_TOKEN` for 5,000 req/hr) | Auto-discovered public repos, installer-only Est. Human Installs, OS breakdown, stars/forks/issues, tracked PRs (e.g. `microsoft/winget-pkgs`), ETag `304` + rate-limit cache |
| **npm / PyPI / Docker Hub** | Zero-key | 30-day & 7-day npm/PyPI package downloads + Docker Hub total pulls & stars |
| **YouTube** | Zero-key Atom feed (optional `YOUTUBE_DATA_API_KEY`) | Video views/likes via `@handle` or `UC...` ID; add Data API key for subscribers + comment inbox |
| **Instagram Business** | Optional Meta Graph API v22.0 | Followers, posts, likes, comments, Reel `views` & `reach` insights (`instagram_manage_insights`), 1-click official replies |
| **Facebook Page** | Optional Meta Graph API v22.0 | Page followers, Facebook Reels views/likes/comments, 1-click official replies |
| **TikTok** | Optional TikTok Display API v2 | Profile stats (`user.info.stats`), recent videos (`video.list`), views/likes/comments/shares, auto-rotating refresh tokens |
| **X / Twitter** | Optional BYOK X API v2 OAuth2 | Impressions, likes, followers, mentions, 1-click official replies |
| **Custom Store Funnel** | Optional public/local JSON URL | Aggregate orders, gross revenue, checkout clicks, download-to-order conversion (strictly zero PII) |

---

## Local-First Security & Privacy

BooByte Pulse is engineered for security-conscious developers:

- **Loopback-Only Binding:** Listens exclusively on `127.0.0.1` (never `0.0.0.0`).
- **DNS-Rebinding & CSRF Defenses:** Enforces exact `Host` allowlist (`403`) and strict `POST`/`PUT`/`DELETE` `Origin` checks (`403`), plus a `32 KiB` JSON body cap (`413`).
- **Strict Content Security Policy:** `script-src 'self'; style-src 'self'; object-src 'none'; frame-ancestors 'none'` with zero inline scripts or inline event handlers.
- **Encrypted Local Credential Vault:** API keys and OAuth tokens are encrypted at rest with `AES-256-GCM` in your OS user-data directory (`%LOCALAPPDATA%\BooBytePulse`, `~/Library/Application Support/BooBytePulse`, or `~/.config/boobyte-pulse`) backed by an owner-only ACL key file. Secrets are never returned by `/api/credentials` (boolean presence flags only).
- **100% Official APIs:** Zero browser-cookie scraping, zero headless browser spoofing, zero undocumented endpoints.

See `SECURITY.md` for full details and vulnerability reporting.

---

## Optional Windows Silent Activity Watcher

On Windows, you can run `scripts/pulse-notify.ps1` manually or from Windows Task Scheduler to display a clean native toast notification only when new comments, installs, stars, or orders arrive:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\pulse-notify.ps1
```

---

## Development & Tests

```bash
npm test
```

Runs the full built-in `node:test` suite covering encrypted vault round-trips, GitHub installer filtering & ETag/403 caching, npm/PyPI/Docker Hub, YouTube Atom/Data API, Meta Reel insights short-circuiting, TikTok/X token rotation, zero-PII funnel stripping, Video Showdown clustering, and loopback HTTP security guards.

---

## License & Trademarks

- **Source Code:** Licensed under the **GNU Affero General Public License v3.0 (`AGPL-3.0-only`)**. See `LICENSE`.
- **Brand & Trademarks:** `BooByte`, `BooByte Studio`, and `BooByte Pulse` names and logos are trademarks of BOOBYTE LLC. If you redistribute a modified fork or hosted SaaS version, please follow `TRADEMARK.md` and AGPL-3.0 source-availability requirements.

Built by [BooByte Studio](https://boobyte.com) | [boobyte.com/pulse](https://boobyte.com/pulse)
