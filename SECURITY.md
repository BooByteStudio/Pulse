# Security & Privacy Architecture - BooByte Pulse

**BooByte Pulse** is built local-first from line one:

- **100% Loopback-Only Server:** Binds strictly to `127.0.0.1` (never `0.0.0.0`).
- **DNS-Rebinding Protection:** Every HTTP request must carry an exact `Host` header matching `127.0.0.1:<port>` or `localhost:<port>`. Any other `Host` header is rejected with `HTTP 403`.
- **CSRF Origin Guard:** All mutating `POST` / `DELETE` routes validate the `Origin` header against the exact loopback origin (`HTTP 403` on cross-origin requests).
- **Strict Content-Security-Policy:** Zero inline `<script>` tags, zero inline `on*=` event handlers, `script-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'`.
- **Zero Plaintext Credential Exposure:**
  - API keys and OAuth tokens are encrypted at rest inside your local OS user data directory (`Windows DPAPI` on Windows; `AES-256-GCM` with `0600` owner-only permissions on macOS/Linux).
  - The local HTTP API NEVER returns raw credential values back to the browser (`GET /api/credentials` returns booleans only).
- **Zero Scraping & Zero Telemetry:**
  - Every data source uses official public or authorized REST APIs.
  - BooByte Pulse sends zero analytics, zero crash telemetry, and zero third-party ad/tracking beacons.

## Reporting a Vulnerability
Email `support@boobyte.com` with subject `[SECURITY] BooByte Pulse` and steps to reproduce.
