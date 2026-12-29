// Loopback PKCE S256 & single-use state manager for 2-Click Stateless Social Connect.
// Supports both direct local Google OAuth PKCE (when client ID is in local vault)
// and stateless broker handoff via https://boobyte.com/pulse/oauth (zero cloud token storage).
import crypto from 'node:crypto';
import { httpRequest } from './http-client.mjs';
import { GMAIL_READONLY_SCOPE } from './providers/gmail.mjs';

export const DEFAULT_OAUTH_BROKER_URL = 'https://boobyte.com/pulse/oauth';
const SESSION_TTL_MS = 10 * 60 * 1000;
const MAX_PENDING_SESSIONS = 16;

export const OAUTH_PROVIDERS = {
  youtube: {
    id: 'youtube',
    label: 'YouTube (Read + Held Comments)',
    authEndpoint: 'https://accounts.google.com/o/oauth2/v2/auth',
    tokenEndpoint: 'https://oauth2.googleapis.com/token',
    scope: 'https://www.googleapis.com/auth/youtube.readonly https://www.googleapis.com/auth/youtube.force-ssl',
    clientIdKeys: ['GOOGLE_OAUTH_CLIENT_ID'],
    clientSecretKeys: ['GOOGLE_OAUTH_CLIENT_SECRET'],
    refreshSecretKey: 'YOUTUBE_OAUTH_REFRESH_TOKEN',
    accessSecretKey: 'YOUTUBE_OAUTH_ACCESS_TOKEN',
  },
  gmail_readonly: {
    id: 'gmail_readonly',
    label: 'Gmail Support Inbox (Read-Only)',
    authEndpoint: 'https://accounts.google.com/o/oauth2/v2/auth',
    tokenEndpoint: 'https://oauth2.googleapis.com/token',
    scope: GMAIL_READONLY_SCOPE,
    clientIdKeys: ['GMAIL_OAUTH_CLIENT_ID', 'GOOGLE_OAUTH_CLIENT_ID'],
    clientSecretKeys: ['GMAIL_OAUTH_CLIENT_SECRET', 'GOOGLE_OAUTH_CLIENT_SECRET'],
    refreshSecretKey: 'GMAIL_OAUTH_REFRESH_TOKEN',
    accessSecretKey: 'GMAIL_OAUTH_ACCESS_TOKEN',
  },
};

function base64Url(buf) {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function generatePkcePair() {
  const verifier = base64Url(crypto.randomBytes(32));
  const challenge = base64Url(crypto.createHash('sha256').update(verifier).digest());
  return { verifier, challenge };
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function renderCallbackHtml({ ok, title, message, dashboardUrl = '/' }) {
  const safeTitle = escapeHtml(title);
  const safeMessage = escapeHtml(message);
  const safeUrl = escapeHtml(dashboardUrl);
  const pillClass = ok ? 'pill pill-green' : 'pill pill-red';
  const pillLabel = ok ? 'CONNECTED' : 'AUTH ERROR';

  return [
    '<!DOCTYPE html>',
    '<html lang="en">',
    '<head>',
    '  <meta charset="utf-8">',
    '  <meta name="viewport" content="width=device-width, initial-scale=1">',
    `  <title>${safeTitle} | BooByte Pulse</title>`,
    '  <link rel="stylesheet" href="/styles.css">',
    '</head>',
    '<body>',
    '  <main class="app-shell">',
    '    <section class="panel oauth-result-panel">',
    '      <div class="panel-head">',
    '        <div class="panel-title-wrap">',
    `          <h1 class="panel-title">${safeTitle}</h1>`,
    `          <div class="panel-desc">${safeMessage}</div>`,
    '        </div>',
    `        <span class="${pillClass}">${pillLabel}</span>`,
    '      </div>',
    '      <div class="topbar-actions">',
    `        <a class="btn btn-primary" href="${safeUrl}">Return to BooByte Pulse</a>`,
    '      </div>',
    '    </section>',
    '  </main>',
    '</body>',
    '</html>',
  ].join('\n');
}

function pickFirstSecret(secrets, keys) {
  for (const k of keys) {
    const val = String(secrets?.[k] || '').trim();
    if (val) return val;
  }
  return '';
}

export function createOAuthSessionManager({
  store,
  getCallbackUrl,
  http = httpRequest,
  now = () => Date.now(),
  onVaultUpdated = null,
} = {}) {
  const pending = new Map();

  function pruneExpired() {
    const t = now();
    for (const [st, sess] of pending.entries()) {
      if (sess.expiresAt <= t) pending.delete(st);
    }
    while (pending.size >= MAX_PENDING_SESSIONS) {
      const oldestKey = pending.keys().next().value;
      if (!oldestKey) break;
      pending.delete(oldestKey);
    }
  }

  function startFlow({ provider }) {
    const spec = OAUTH_PROVIDERS[String(provider || '').trim()];
    if (!spec) {
      const err = new Error('Unsupported OAuth provider. Supported: youtube, gmail_readonly.');
      err.statusCode = 400;
      throw err;
    }

    pruneExpired();
    const secrets = store?.readSecrets() || {};
    const config = store?.loadConfig() || {};
    const callbackUrl = getCallbackUrl();
    if (!/^http:\/\/127\.0\.0\.1:\d+\/oauth\/callback$/.test(callbackUrl)) {
      const err = new Error('OAuth callback URL must bind strictly to 127.0.0.1.');
      err.statusCode = 500;
      throw err;
    }

    const state = base64Url(crypto.randomBytes(24));
    const { verifier, challenge } = generatePkcePair();
    const localClientId = pickFirstSecret(secrets, spec.clientIdKeys);
    const localClientSecret = pickFirstSecret(secrets, spec.clientSecretKeys);
    const brokerBase = String(config?.oauth?.brokerUrl || DEFAULT_OAUTH_BROKER_URL).replace(/\/+$/, '');
    const mode = localClientId ? 'local_pkce' : 'stateless_broker';

    let authUrl = '';
    if (mode === 'local_pkce') {
      const qs = new URLSearchParams({
        client_id: localClientId,
        redirect_uri: callbackUrl,
        response_type: 'code',
        scope: spec.scope,
        access_type: 'offline',
        prompt: 'consent',
        include_granted_scopes: 'true',
        state,
        code_challenge: challenge,
        code_challenge_method: 'S256',
      });
      authUrl = `${spec.authEndpoint}?${qs.toString()}`;
    } else {
      const qs = new URLSearchParams({
        redirect_uri: callbackUrl,
        state,
        scope: spec.scope,
        code_challenge: challenge,
        code_challenge_method: 'S256',
      });
      authUrl = `${brokerBase}/${encodeURIComponent(spec.id)}/start?${qs.toString()}`;
    }

    pending.set(state, {
      provider: spec.id,
      mode,
      verifier,
      callbackUrl,
      brokerBase,
      localClientId,
      localClientSecret,
      createdAt: now(),
      expiresAt: now() + SESSION_TTL_MS,
    });

    return {
      ok: true,
      provider: spec.id,
      label: spec.label,
      mode,
      scope: spec.scope,
      callbackUrl,
      authUrl,
      state,
    };
  }

  async function handleCallback({ searchParams }) {
    pruneExpired();
    const state = String(searchParams.get('state') || '').trim();
    const code = String(searchParams.get('code') || '').trim();
    const oauthErr = String(searchParams.get('error') || '').trim();

    if (!state || !pending.has(state)) {
      return {
        status: 400,
        ok: false,
        title: 'Invalid or Expired OAuth State',
        message: 'This OAuth callback state is missing, expired, or already used. Start the connection again from Settings.',
      };
    }

    // Consume state immediately (strict single-use anti-replay)
    const session = pending.get(state);
    pending.delete(state);
    const spec = OAUTH_PROVIDERS[session.provider];

    if (oauthErr) {
      return {
        status: 400,
        ok: false,
        title: `${spec.label} Authorization Cancelled`,
        message: `Provider returned OAuth error: ${oauthErr}. No credentials were modified.`,
      };
    }

    if (!code) {
      return {
        status: 400,
        ok: false,
        title: 'Missing Authorization Code',
        message: 'No authorization code was received from the OAuth callback.',
      };
    }

    try {
      let tokenRes;
      if (session.mode === 'local_pkce') {
        const body = new URLSearchParams({
          client_id: session.localClientId,
          code,
          code_verifier: session.verifier,
          grant_type: 'authorization_code',
          redirect_uri: session.callbackUrl,
        });
        if (session.localClientSecret) body.set('client_secret', session.localClientSecret);
        tokenRes = await http(spec.tokenEndpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: body.toString(),
          timeoutMs: 10000,
        });
      } else {
        tokenRes = await http(`${session.brokerBase}/${encodeURIComponent(spec.id)}/exchange`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            code,
            code_verifier: session.verifier,
            redirect_uri: session.callbackUrl,
          }),
          timeoutMs: 10000,
        });
      }

      if (!tokenRes.ok || (!tokenRes.json?.refresh_token && !tokenRes.json?.access_token)) {
        const errMsg = tokenRes.json?.error_description || tokenRes.json?.error || `HTTP ${tokenRes.status}`;
        return {
          status: 502,
          ok: false,
          title: `${spec.label} Token Exchange Failed`,
          message: `Could not exchange authorization code (${errMsg}). Existing vault keys were left unchanged.`,
        };
      }

      const updates = {};
      if (tokenRes.json.refresh_token) updates[spec.refreshSecretKey] = String(tokenRes.json.refresh_token).trim();
      if (tokenRes.json.access_token) updates[spec.accessSecretKey] = String(tokenRes.json.access_token).trim();
      store?.writeSecrets(updates);
      if (onVaultUpdated) onVaultUpdated(spec.id);

      return {
        status: 200,
        ok: true,
        provider: spec.id,
        title: `${spec.label} Connected`,
        message: 'OAuth credentials were saved directly into your encrypted local vault (127.0.0.1). You can return to BooByte Pulse now.',
      };
    } catch (err) {
      return {
        status: 502,
        ok: false,
        title: `${spec.label} Token Exchange Failed`,
        message: err?.message || 'Unexpected OAuth exchange error.',
      };
    }
  }

  return {
    startFlow,
    handleCallback,
    getPendingCount: () => {
      pruneExpired();
      return pending.size;
    },
  };
}
