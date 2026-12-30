# Changelog

All notable changes to **BooByte Pulse (`boobyte-pulse`)** are documented in this file.

## [1.1.1] - 2026-12-30

### Added
- **Live README SVG Card Tab (`Flex Card Studio -> Live README SVG`):** Generates a 1-click `<picture>` Markdown snippet pointing to `https://boobyte.com/card/<owner>/<repo>.svg` that automatically renders **Daylight Paper** in GitHub Light Mode and **Signal OLED** in GitHub Dark Mode.
- **OS Light-Mode Auto-Detection (`ui/theme-init.js`):** First-time visitors without a saved theme automatically start in **Daylight Paper** when their OS uses `prefers-color-scheme: light` (dark-mode OS stays on **Signal OLED**).
- **Post-Aha Non-Nagging Star Toast:** Shows a single subtle 1-line toast with a direct GitHub Star link only after exporting/copying a Flex Card PNG or copying an MCP config snippet (zero popups, at most once per session).
- **Ecosystem & Commercial License Cross-Link:** Added a quiet monochrome strip in Settings and `README.md` listing BooByte's other local-first tools (`ThreadDrift`, `JOAT`, `FireFly`, `Beam`, `Vox`) and the unified `$29.99` Founding Studio Pass (including the Pulse Commercial / Non-AGPL Rider + watermark-free SVG cards).

### Fixed
- **Parallelized GitHub Repo Traffic + 10s Timeout Budget:** Probes repo #1 for `403` scope short-circuiting and fetches remaining repos concurrently via `Promise.all` with a `10000ms` GitHub provider timeout so authenticated 6-repo refreshes no longer clip the `4500ms` ceiling on cold cache.
- **Stranger-First Above-the-Fold Priority:** Automatically collapses an empty `Cross-Platform Video Showdown` below GitHub Releases / Packages / MCP whenever 0 video platforms are connected so GitHub/npm/MCP developers see their live repos and `[MCP]` controls immediately.
- **Zero P0/P1 Inbox Scroll-Off (`src/providers/gmail.mjs`):** Runs a dedicated parallel pinned priority query (`PINNED_PRIORITY_GMAIL_QUERY`) so unresolved `P0` and `P1` threads (including `Outreach Bounce` alerts) never silently scroll off past the newest 20 messages.

## [1.1.0] - 2026-12-30

### Added
- **Zero-Dependency Read-Only OTP-Safe MCP Server (`npx boobyte-pulse --mcp`):** Pure Node.js JSON-RPC 2.0 stdio server (`src/mcp-server.mjs`) with zero external npm dependencies, zero `stdout` log pollution, and an Official MCP Registry manifest (`server.json` + `package.json` `mcpName`). Exposes 5 strictly read-only tools (`pulse_get_snapshot`, `pulse_get_inbox`, `pulse_get_showdown`, `pulse_get_growth`, `pulse_get_drafts`), reuses the live `127.0.0.1:8791` cache when running or falls back in-process automatically, and recursively scrubs credential keys, raw tokens, 4-to-8-digit OTP/2FA codes (`[REDACTED-OTP]`), and verification/magic-login links (`[REDACTED-VERIFY-LINK]`).
- **Local AI / MCP Quick-Connect (Settings & Command Palette):** Added 1-click copy controls in Settings (`Copy Standard MCP JSON`, `Copy OpenCode MCP JSON`, `Copy Snapshot curl`), utility bar `[MCP]`, and `Ctrl+K` Command Palette for Claude Code, Cursor, Antigravity, LM Studio (`mcpServers`), and OpenCode (`mcp`).
- **4-Preset Precision Instrument Theme Switcher (Dark OLED + Light Daylight):** Added zero-flash `ui/theme-init.js` persistence across 4 curated architectural presets (`Signal OLED`, `Daylight Paper`, `Lab Ice`, `Swiss Mono`) via `[THEME: ...]` button, `[T]` hotkey, and Command Palette, with theme-matched SVG sparklines and HTML5 Canvas Flex Cards.
- **7 Custom-Coder Craft Touches:** Keyboard-first `Ctrl+K` / `/` Command Palette, `[?]` Shortcuts cheat-sheet, `[1]`-`[5]` section jumps, Live Runtime Telemetry Instrument Rail (`/api/snapshot` `runtime`), 1-click `[Copy curl]` & `[Copy JSON]` micro-actions, client-side sortable Video Showdown table with `2px` accent left hover bar, persisted `[DENSE]` compact mode (`[D]`), `tabular-nums` with tactile `SYNCED XXms` refresh flash, and zero-library `shape-rendering="crispEdges"` SVG sparklines.
- **GitHub Repo Traffic API (14-Day Unique Visitors, Clones & Referrers):** Added `/repos/:owner/:repo/traffic/{views,clones,popular/referrers}` support with least-privilege **Fine-Grained GitHub PAT** guidance (`Selected repositories`, `Administration: Read-only` + `Metadata: Read-only`, short expiry, zero write access) and clean `trafficUnavailable` + `scopeHint` fallback.
- **Headless Read-Only Support Inbox, Local Draft Queue & Growth Monitor:** Added `gmail.readonly` GET-only Support Inbox with OTP redaction and P0/P1/P2/NOISE classification, YouTube `heldForReview` moderation comments, local `drafts.json` queue with `captions.json` export and idempotent publish-pack import, 5-pillar Growth & Distribution Monitor (`growth-tracker.json`), 2-click loopback PKCE OAuth connect, and subtle `Star on GitHub` links in header, footer, and CLI banner.

### Changed
- **Honest GitHub Asset Hits Labeling:** Replaced `"Est. Human Installs"` / `"Human Installs"` across KPIs, Releases panel, per-repo cards, Flex Cards, Milestone presets, and `README.md` with honest **GitHub Asset Hits** plus an explicit factual note explaining that public GitHub Release counts include automated `winget` validation VMs, AV scanners, and mirror bots (preserving backwards-compatible internal JSON keys).
- **Precision Instrument UI & OS System Font Stacks:** Replaced legacy dark-navy rounded bento cards and multi-color top stripes with pure `#000000` OLED hairline grids (`1px` dividers, `0px` to `2px` corners, 95% monochrome + surgical Signal Orange `#FF4F17`) and 100% OS system font stacks (`system-ui` + `ui-monospace`, zero third-party font binaries or CDN loads).
- **Windows Icon & Packaging Hardening:** Rebuilt `ui/boobyte-pulse.ico` with all 7 standard Windows scaling sizes (`16..256`) as GDI+-verified 32-bit BGRA BMP DIBs, added `<24h` new npm package fallback (`registry.npmjs.org/<pkg>/latest`), and added multi-page cursor pagination for TikTok Display API v2.

## [1.0.0] - 2026-12-28

### Added
- Initial public `AGPL-3.0-only` release of **BooByte Pulse (`boobyte-pulse`)**: zero-dependency local-first Node.js server bound strictly to `127.0.0.1:8791` with zero telemetry and zero cold-start phone-home.
- Zero-key tracking for GitHub Releases & external package PRs (`microsoft/winget-pkgs`), npm, PyPI, Docker Hub, and YouTube Atom feeds (`@handle` / channel URL resolution).
- Optional official API connectors for YouTube Data API v3, Instagram Business & Facebook Page Reels (Meta Graph API v22.0 with auto-ID discovery), TikTok Display API v2, X API v2 OAuth 2.0 (BYOK), and custom zero-PII store funnels.
- Cross-Platform Video Showdown matrix, local HTML5 Canvas Flex Card PNG Studio (`1200x675` & `1080x1080`), unified official-API Comment Inbox with direct replies, and optional Windows toast watcher (`scripts/pulse-notify.ps1`).
- Hardened local security model: `AES-256-GCM` credential vault with Windows DPAPI (`CurrentUser`) key wrapping and `0600` POSIX permissions, exact `Host` DNS-rebinding guard, `Origin` + `X-Pulse-Request: 1` CSRF guard, strict CSP (`script-src 'self'; style-src 'self'`), and cross-origin redirect auth stripping.
