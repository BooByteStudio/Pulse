# Security & Privacy Architecture

BooByte Pulse runs as a single-user local server bound strictly to `127.0.0.1`. There is no hosted backend, no cloud sync, and no outbound analytics or telemetry.

## Network & Browser Hardening

- **Loopback-Only Binding:** Listens exclusively on `127.0.0.1` (default port `8791`), never `0.0.0.0`.
- **DNS-Rebinding Defense:** Every request must carry an exact `Host` header matching `127.0.0.1:<port>` or `localhost:<port>`. Any other `Host` value is rejected with `HTTP 403`.
- **Layered CSRF Defense:** Every mutating route (`POST`, `PUT`, `DELETE`) enforces:
  1. Custom header `X-Pulse-Request: 1` and `Content-Type: application/json` (neither can be sent cross-origin by an HTML `<form>` or browser `fetch` without a CORS preflight, and the server emits zero `Access-Control-Allow-Origin` headers).
  2. Strict `Origin` validation against `http://127.0.0.1:<port>` and `http://localhost:<port>` (`HTTP 403` on mismatch).
  3. Request payload cap of `32 KiB` (`HTTP 413`).
- **Strict Content-Security-Policy:** `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; connect-src 'self'; object-src 'none'; frame-ancestors 'none'`. Zero inline scripts, zero inline event handlers, and zero external CDNs or fonts.
- **Cross-Origin Redirect Stripping:** The built-in HTTP client strips `Authorization`, `Cookie`, and `Proxy-Authorization` headers automatically if an upstream redirect ever crosses origins.

## Credential Storage & Honest Threat Model

- **At-Rest Encryption (`credentials.vault.json`):** Optional API keys and OAuth refresh tokens are encrypted with `AES-256-GCM` inside your OS user-data directory (`%LOCALAPPDATA%\BooBytePulse` on Windows, `~/Library/Application Support/BooBytePulse` on macOS, `~/.config/boobyte-pulse` on Linux).
- **Master Key Protection (`.vault.key`):**
  - **Windows:** The 256-bit vault key is wrapped using **Windows DPAPI (`CurrentUser` scope)** via `System.Security.Cryptography.ProtectedData` (`dpapi:...`) and restricted to your Windows user SID via `icacls.exe`. Key material is passed over `stdin`/`stdout` (never command-line arguments) and cached in memory while running.
  - **macOS & Linux:** `.vault.key` is created atomically with `0600` owner-only file permissions.
- **Write-Only HTTP Boundary:** `GET /api/credentials` and `GET /api/config` return boolean presence flags only (`true` / `false`) and never return raw secret strings back to the browser.
- **Scope of Local Threat Model:**
  - *What this protects against:* Accidental screen-share leaks in Settings, browser devtools/XSS secret scraping, cross-origin web attacks against `localhost`, other non-admin users on a shared workstation, and accidental copy/backup of `credentials.vault.json` alone.
  - *What this does not protect against:* Malicious code already executing on your machine under your own logged-in OS user account (any process running as your user inherently shares `CurrentUser` DPAPI access and `0600` file ownership, just like `~/.aws/credentials` or `~/.ssh`). Use least-privilege API scopes (`public_repo` / read-only tokens where possible).

## Reporting a Vulnerability
Email `support@boobyte.com` with subject `[SECURITY] BooByte Pulse` and reproduction steps.
