# Security & Privacy Architecture

BooByte Pulse runs as a single-user local server bound strictly to `127.0.0.1`. There is no hosted backend, no cloud sync, and no outbound analytics or telemetry.

## Network & Browser Hardening

- **Loopback-Only Binding:** Listens exclusively on `127.0.0.1` (default port `8791`), never `0.0.0.0`.
- **DNS-Rebinding Defense:** Every HTTP request must carry an exact `Host` header matching `127.0.0.1:<port>`, `localhost:<port>`, or `[::1]:<port>`. Missing, malformed, or unexpected `Host` values (such as `evil.attacker.com`, `localhost.evil.com`, or `127.0.0.1.nip.io`) are rejected with `HTTP 403` and `Connection: close`. `TRACE`/`TRACK` requests are rejected with `HTTP 405`.
- **Layered CSRF & Cross-Site Defense:**
  - Every mutating route (`POST`, `PUT`, `DELETE`, `PATCH`) enforces:
    1. Exact `Origin` validation against `http://127.0.0.1:<port>`, `http://localhost:<port>`, and `http://[::1]:<port>` when present (rejects hostile origins and `Origin: null` with `HTTP 403`).
    2. Exact `Referer` origin validation when present (`HTTP 403` on mismatch).
    3. Strict `Sec-Fetch-Site` validation when present (only `same-origin` or `none` allowed; rejects `cross-site` and `same-site` with `HTTP 403`).
    4. Custom header `X-Pulse-Request: 1` (`HTTP 403`) and `Content-Type: application/json` (`HTTP 415`), with zero `Access-Control-Allow-Origin` headers ever emitted.
    5. Request payload cap of `32 KiB` default (`12 MiB` for local Flex Card PNG Beam handoff, `HTTP 413`).
  - Read-only JSON routes (`/api/*`) also reject cross-site browser requests (`Sec-Fetch-Site: cross-site` or non-loopback `Origin`) with `HTTP 403` while remaining accessible to same-origin UI requests, direct local `curl`, and the local stdio MCP bridge.
- **Strict Browser Isolation Headers:** `Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'self'`, plus `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Cross-Origin-Resource-Policy: same-origin`, and `Permissions-Policy: camera=(), microphone=(), geolocation=()`. Zero inline scripts, zero inline styles, zero inline event handlers, and zero external CDNs or web fonts.
- **Cross-Origin Redirect Stripping:** The built-in zero-dependency HTTP client caps responses at `5 MiB`, limits redirects to `3`, and automatically strips `Authorization`, `Cookie`, and `Proxy-Authorization` headers whenever a redirect crosses origins.

## Read-Only MCP Server (`--mcp`) & Deep Scrubber

- **Strict Stdio Purity:** `npx -y boobyte-pulse --mcp` speaks pure JSON-RPC 2.0 over `stdin`/`stdout` with zero startup banners, redirects any `console.*` diagnostics to `stderr`, and handles `SIGINT`/`SIGTERM`/`EPIPE` cleanly without emitting non-JSON-RPC bytes to `stdout`.
- **Read-Only Surface:** Exposes exactly 6 read-only tools (`readOnlyHint: true`, `destructiveHint: false`, `0` write/mutation tools) with strict JSON Schema validation (`additionalProperties: false`, `-32602` on invalid parameters).
- **Recursive Payload Sanitization (`OTP_LEAK_COUNT=0`):** Before returning tool results to an AI agent, Pulse recursively strips forbidden credential keys and runs multi-layer text scrubbing for:
  - Zero-width-character-split and HTML-entity-obfuscated OTPs (`1\u200b2\u200b3\u200b4\u200b5\u200b6`, `1&#8203;2...`), hyphenated/spaced OTPs (`123-456`, `12 34 56`, `1 2 3 4 5 6`), and prefixed codes (`G-123456`, `g-123938`, `OTP-9381`).
  - Default-deny URL allowlisting: strips opaque email click-tracking redirects (SendGrid, AWS SES, Mailgun, Postmark), percent-encoded redirect URLs (`https%3A%2F%2F...`), HTML-entity-obfuscated links, Markdown link wrappers (`[Verify](https://...)`), and open-redirect / verification query parameters (`[REDACTED-VERIFY-LINK]` / `[REDACTED-URL]`).
  - Provider secrets (`ghp_`, `github_pat_`, `EAA...`, `AIza...`, `sk_live_`, `AKIA...`, `xoxb-`, `npm_`, `ya29.`, `1//0...`, PEM private keys), standalone JWTs (`eyJ...`), and Base64 tokens inside query parameters or plain text (`[REDACTED-SECRET]`).

## Local Encryption, At-Rest Caches & Honest Threat Model

- **At-Rest `AES-256-GCM` Encryption Across Vault & Local Caches:**
  - `credentials.vault.json` (API keys and OAuth refresh tokens), `snapshot-cache.json` (cached aggregate metrics), `github-cache.json` (ETag and rate-limit cache), `state.json` (14-day delta baseline and opaque `seenCommentIds`), `drafts.json` (local post drafts), `growth-tracker.json` & `growth-cache.json` (local distribution tracker and PR/route cache), and `tech-wire-cache.json` (15-minute AI Tech Wire cache) are all encrypted at rest using `AES-256-GCM` (`96-bit` random IV, `128-bit` auth tag) inside `%LOCALAPPDATA%\BooBytePulse` (Windows), `~/Library/Application Support/BooBytePulse` (macOS), or `~/.config/boobyte-pulse` (Linux). Legacy plaintext cache files from earlier installs are transparently re-encrypted in place on read.
  - **Ephemeral RAM-Only Support & Social Inbox:** Gmail support threads (`gmail.readonly` GET-only), YouTube `heldForReview` moderation comments, and social inbox comment bodies are held strictly in process memory (`0` disk cache files written) and stripped before `snapshot-cache.json` is encrypted to disk.
  - `pulse.config.json` stores only non-secret public channel handles, repo names, and UI preferences (`0` tokens, `0` metrics, `0` inbox messages).
- **Master Key Protection (`.vault.key`):**
  - **Windows:** The 256-bit vault key is wrapped using **Windows DPAPI (`CurrentUser` scope)** via `System.Security.Cryptography.ProtectedData` (`dpapi:...`) and restricted to your Windows user SID via `icacls.exe`. Key material is passed over `stdin`/`stdout` (never command-line arguments) and cached in memory while running.
  - **macOS & Linux:** `.vault.key` is created atomically with `0600` owner-only file permissions.
- **Write-Only HTTP Boundary:** `GET /api/credentials` and `GET /api/config` return boolean presence flags only (`true` / `false`) and never return raw secret strings back to the browser.
- **Scope of Local Threat Model:**
  - *What this protects against:* Accidental screen-share leaks in Settings, browser devtools/XSS secret scraping, cross-origin and DNS-rebinding web attacks against `localhost`, LLM/MCP prompt-injection exfiltration of OTPs or reset links, other non-admin users on a shared workstation, and accidental copy/backup of `credentials.vault.json` alone.
  - *What this does not protect against:* Malicious code already executing on your machine under your own logged-in OS user account (any process running as your user inherently shares `CurrentUser` DPAPI access and `0600` file ownership, just like `~/.aws/credentials` or `~/.ssh`). Use least-privilege API scopes (such as Fine-Grained GitHub PATs with `Administration: Read-only` + `Metadata: Read-only` and zero write access).

## Reporting a Vulnerability
Email `support@boobyte.com` with subject `[SECURITY] BooByte Pulse` and reproduction steps.
