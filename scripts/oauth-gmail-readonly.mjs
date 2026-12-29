#!/usr/bin/env node
// One-time local loopback PKCE helper for strictly read-only Gmail Support Inbox (gmail.readonly ONLY).
// Saves OAuth refresh/access tokens strictly into BooByte Pulse's encrypted Windows DPAPI / 0600 local vault.
// Never prints raw tokens and never requests send/modify/delete Gmail scopes.
import { spawn } from 'node:child_process';
import http from 'node:http';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { createConfigStore } from '../src/config-store.mjs';
import { createOAuthSessionManager, renderCallbackHtml } from '../src/oauth-broker.mjs';
import { GMAIL_READONLY_SCOPE } from '../src/providers/gmail.mjs';

function parseArgs(argv) {
  const out = { clientId: '', clientSecret: '', dataDir: '', noOpen: false };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--client-id' && argv[i + 1]) out.clientId = String(argv[++i]).trim();
    else if (a === '--client-secret' && argv[i + 1]) out.clientSecret = String(argv[++i]).trim();
    else if (a === '--data-dir' && argv[i + 1]) out.dataDir = String(argv[++i]).trim();
    else if (a === '--no-open') out.noOpen = true;
  }
  return out;
}

export function buildOpenBrowserCommand(url, platform = process.platform) {
  const safeUrl = String(url || '').trim();
  if (!/^https?:\/\//i.test(safeUrl)) {
    throw new Error('Only http:// or https:// URLs can be opened in the browser.');
  }
  if (platform === 'win32') {
    // Use PowerShell Start-Process with an env var (zero cmd.exe shell parsing so &state= is never truncated).
    return {
      command: 'powershell.exe',
      args: ['-NoProfile', '-NonInteractive', '-Command', 'Start-Process -FilePath $env:PULSE_OPEN_URL'],
      env: { PULSE_OPEN_URL: safeUrl },
    };
  }
  if (platform === 'darwin') {
    return { command: 'open', args: [safeUrl], env: {} };
  }
  return { command: 'xdg-open', args: [safeUrl], env: {} };
}

export function openBrowser(url, platform = process.platform) {
  try {
    const spec = buildOpenBrowserCommand(url, platform);
    spawn(spec.command, spec.args, {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
      env: { ...process.env, ...spec.env },
    }).unref();
    return true;
  } catch {
    // Non-fatal; user can copy the URL from stdout
    return false;
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const store = createConfigStore(args.dataDir || undefined);
  const secrets = store.readSecrets();

  const clientId =
    args.clientId ||
    String(process.env.GMAIL_OAUTH_CLIENT_ID || process.env.GOOGLE_OAUTH_CLIENT_ID || '').trim() ||
    String(secrets.GMAIL_OAUTH_CLIENT_ID || secrets.GOOGLE_OAUTH_CLIENT_ID || '').trim();
  const clientSecret =
    args.clientSecret ||
    String(process.env.GMAIL_OAUTH_CLIENT_SECRET || process.env.GOOGLE_OAUTH_CLIENT_SECRET || '').trim() ||
    String(secrets.GMAIL_OAUTH_CLIENT_SECRET || secrets.GOOGLE_OAUTH_CLIENT_SECRET || '').trim();

  if (!clientId) {
    console.error('Missing Google OAuth Client ID.');
    console.error('Set GOOGLE_OAUTH_CLIENT_ID (or GMAIL_OAUTH_CLIENT_ID) in Pulse Settings Vault, env, or pass --client-id <id>.');
    process.exit(1);
  }

  const vaultUpdates = { GMAIL_OAUTH_CLIENT_ID: clientId };
  if (clientSecret) vaultUpdates.GMAIL_OAUTH_CLIENT_SECRET = clientSecret;
  store.writeSecrets(vaultUpdates);

  let activePort = 0;
  let settled = false;
  const oauth = createOAuthSessionManager({
    store,
    getCallbackUrl: () => `http://127.0.0.1:${activePort}/oauth/callback`,
  });

  const server = http.createServer(async (req, res) => {
    const reqUrl = new URL(req.url || '/', `http://127.0.0.1:${activePort}`);
    if (req.method === 'GET' && reqUrl.pathname === '/oauth/callback') {
      const result = await oauth.handleCallback({ searchParams: reqUrl.searchParams });
      const html = renderCallbackHtml({
        ok: result.ok,
        title: result.title,
        message: result.message,
        dashboardUrl: 'http://127.0.0.1:8791/',
      });
      res.writeHead(result.status, {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Security-Policy': "default-src 'self'; script-src 'none'; style-src 'none'",
        'Cache-Control': 'no-store',
      });
      res.end(html);
      settled = true;
      console.log(result.ok ? 'OK: Gmail read-only token saved into encrypted local Pulse vault.' : `ERROR: ${result.message}`);
      setTimeout(() => server.close(() => process.exit(result.ok ? 0 : 1)), 250);
      return;
    }
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      activePort = server.address().port;
      resolve();
    });
  });

  const flow = oauth.startFlow({ provider: 'gmail_readonly' });
  console.log('BooByte Pulse - Read-Only Gmail OAuth Helper');
  console.log(`Scope: ${GMAIL_READONLY_SCOPE} (read-only; never sends or modifies mail)`);
  console.log(`Vault: ${store.rootDir}`);
  console.log(`Open this URL to authorize:\n${flow.authUrl}\n`);
  if (!args.noOpen) openBrowser(flow.authUrl);

  setTimeout(() => {
    if (!settled) {
      console.error('Timed out waiting for OAuth callback (5 minutes).');
      server.close(() => process.exit(1));
    }
  }, 5 * 60 * 1000).unref();
}

const isDirectRun = Boolean(process.argv[1]) && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  main().catch((err) => {
    console.error(err?.message || err);
    process.exit(1);
  });
}
