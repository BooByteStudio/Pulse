// Loopback HTTP server (127.0.0.1 only) with Host allowlist, custom-header CSRF guard, and CSP.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createConfigStore } from './config-store.mjs';
import { buildMarkdownDigest } from './digest.mjs';
import {
  DRAFT_HOOK_VARIANTS,
  DRAFT_LIMITS,
  DRAFT_PLATFORMS,
  DRAFT_STATUSES,
  OFFICIAL_BRAND_SLOGAN,
  buildDemoDrafts,
  createDraftStore,
  exportDraftAsReadyPack,
  lintDraft,
} from './drafts.mjs';
import { DEFAULT_BEAM_ECOSYSTEM_URL, beamFlexCardToPhone } from './ecosystem-beam.mjs';
import {
  DIRECTORY_STATUSES,
  OUTREACH_STATUSES,
  WAITWALL_STATUSES,
  buildDemoGrowthTracker,
  createGrowthTrackerStore,
} from './growth-tracker.mjs';
import { createOAuthSessionManager, renderCallbackHtml } from './oauth-broker.mjs';
import {
  PULSE_VERSION,
  buildRuntimeTelemetry,
  collectSnapshot,
  createSnapshotCacheController,
  replyToOfficialComment,
  saveState,
} from './pulse-engine.mjs';
import { createTechWireStore } from './tech-wire.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const UI_DIR = path.resolve(__dirname, '..', 'ui');
const MAX_JSON_BODY = 32768;
const MAX_FLEX_BODY = 12 * 1024 * 1024;

const CSP_HEADER = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data: blob:",
  "connect-src 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
].join('; ');

const SECURITY_HEADERS = {
  'Content-Security-Policy': CSP_HEADER,
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
};

function sendJson(res, data, status = 200) {
  const headers = {
    ...SECURITY_HEADERS,
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  };
  if (status === 403 || status === 405 || status === 413 || status === 415) {
    headers.Connection = 'close';
  }
  res.writeHead(status, headers);
  res.end(JSON.stringify(data));
}

function parseOriginHeader(rawValue) {
  const trimmed = String(rawValue || '').trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '__invalid__';
    return parsed.origin.toLowerCase();
  } catch {
    return '__invalid__';
  }
}

function readJsonBody(req, maxBytes = MAX_JSON_BODY) {
  return new Promise((resolve) => {
    const chunks = [];
    let size = 0;
    let tooLarge = false;
    req.on('data', (c) => {
      size += c.length;
      if (size <= maxBytes) {
        chunks.push(c);
      } else {
        tooLarge = true;
      }
    });
    req.on('end', () => {
      if (tooLarge) return resolve({ __tooLarge: true });
      if (chunks.length === 0) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        resolve(null);
      }
    });
    req.on('error', () => resolve(null));
  });
}

export function createPulseServer({
  port = 8791,
  store = createConfigStore(),
  demoMode = false,
  collectFn = collectSnapshot,
  oauthHttp = undefined,
  growthHttp = undefined,
  techWireHttp = undefined,
  beamUrl = DEFAULT_BEAM_ECOSYSTEM_URL,
  beamTransport = undefined,
  onShutdown = null,
} = {}) {
  const host = '127.0.0.1';
  const cache = createSnapshotCacheController({
    store,
    collectFn,
    defaultDemoMode: Boolean(demoMode),
  });

  let activePort = port;
  const draftStore = createDraftStore(store.draftsPath);
  const growthStore = createGrowthTrackerStore(store.growthTrackerPath, store.growthCachePath);
  const techWireStore = createTechWireStore(store.techWireCachePath);
  const isDpapiLocked = () => {
    if (process.platform !== 'win32') return false;
    try {
      if (store?.keyPath && fs.existsSync(store.keyPath)) {
        return fs.readFileSync(store.keyPath, 'utf8').trimStart().startsWith('dpapi:');
      }
    } catch { /* non-fatal */ }
    return true;
  };
  const withRuntime = (snap, elapsedMs) => {
    if (!snap || typeof snap !== 'object') return snap;
    return {
      ...snap,
      runtime: buildRuntimeTelemetry({
        port: activePort,
        fetchMs: Math.max(1, Math.round(elapsedMs)),
        dpapiLocked: isDpapiLocked(),
      }),
    };
  };
  const oauth = createOAuthSessionManager({
    store,
    getCallbackUrl: () => `http://127.0.0.1:${activePort}/oauth/callback`,
    http: oauthHttp,
    onVaultUpdated: () => cache.invalidate(),
  });

  const server = http.createServer(async (req, res) => {
    const allowedHosts = new Set([
      `127.0.0.1:${activePort}`,
      `localhost:${activePort}`,
      `[::1]:${activePort}`,
    ]);
    if (activePort === 80) {
      allowedHosts.add('127.0.0.1');
      allowedHosts.add('localhost');
      allowedHosts.add('[::1]');
    }
    const allowedOrigins = new Set([
      `http://127.0.0.1:${activePort}`,
      `http://localhost:${activePort}`,
      `http://[::1]:${activePort}`,
    ]);

    const rawHost = req.headers.host;
    const hostHeader = typeof rawHost === 'string' ? rawHost.trim().toLowerCase() : '';
    if (!hostHeader || !allowedHosts.has(hostHeader)) {
      return sendJson(res, { ok: false, error: 'Forbidden host' }, 403);
    }

    const method = (req.method || 'GET').toUpperCase();
    if (method === 'TRACE' || method === 'TRACK') {
      return sendJson(res, { ok: false, error: 'Method not allowed' }, 405);
    }

    let url;
    try {
      url = new URL(req.url || '/', `http://${host}:${activePort}`);
    } catch {
      return sendJson(res, { ok: false, error: 'Invalid request URL' }, 400);
    }

    const originHeader = String(req.headers.origin || '').trim().toLowerCase();
    const refererHeader = String(req.headers.referer || '').trim();
    const fetchSite = String(req.headers['sec-fetch-site'] || '').trim().toLowerCase();
    const isMutating = method === 'POST' || method === 'PUT' || method === 'DELETE' || method === 'PATCH';
    const isApiRoute = url.pathname.startsWith('/api/');

    // Block cross-site browser requests to loopback JSON API routes (stops XS-Leaks / CORS probes)
    if (isApiRoute && !isMutating) {
      if (originHeader && !allowedOrigins.has(originHeader)) {
        return sendJson(res, { ok: false, error: 'Forbidden origin' }, 403);
      }
      if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none') {
        return sendJson(res, { ok: false, error: 'Forbidden Sec-Fetch-Site' }, 403);
      }
    }

    if (isMutating) {
      if (originHeader && !allowedOrigins.has(originHeader)) {
        return sendJson(res, { ok: false, error: 'Forbidden origin' }, 403);
      }
      if (refererHeader) {
        const refererOrigin = parseOriginHeader(refererHeader);
        if (!allowedOrigins.has(refererOrigin)) {
          return sendJson(res, { ok: false, error: 'Forbidden referer' }, 403);
        }
      }
      if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none') {
        return sendJson(res, { ok: false, error: 'Forbidden Sec-Fetch-Site' }, 403);
      }
      if (String(req.headers['x-pulse-request'] || '').trim() !== '1') {
        return sendJson(res, { ok: false, error: 'Missing X-Pulse-Request CSRF header' }, 403);
      }
      if (method === 'POST' || method === 'PUT' || method === 'PATCH') {
        const contentType = String(req.headers['content-type'] || '').toLowerCase();
        if (!contentType.startsWith('application/json')) {
          return sendJson(res, { ok: false, error: 'Expected application/json Content-Type' }, 415);
        }
      }
    }

    try {
      if (method === 'GET' && url.pathname === '/') {
        const html = fs.readFileSync(path.join(UI_DIR, 'index.html'), 'utf8');
        res.writeHead(200, { ...SECURITY_HEADERS, 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        return res.end(html);
      }

      if (method === 'GET' && url.pathname === '/styles.css') {
        const css = fs.readFileSync(path.join(UI_DIR, 'styles.css'), 'utf8');
        res.writeHead(200, { ...SECURITY_HEADERS, 'Content-Type': 'text/css; charset=utf-8', 'Cache-Control': 'no-store' });
        return res.end(css);
      }

      if (method === 'GET' && url.pathname === '/app.js') {
        const js = fs.readFileSync(path.join(UI_DIR, 'app.js'), 'utf8');
        res.writeHead(200, { ...SECURITY_HEADERS, 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'no-store' });
        return res.end(js);
      }

      if (method === 'GET' && url.pathname === '/theme-init.js') {
        const js = fs.readFileSync(path.join(UI_DIR, 'theme-init.js'), 'utf8');
        res.writeHead(200, { ...SECURITY_HEADERS, 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'no-store' });
        return res.end(js);
      }

      if (method === 'GET' && url.pathname === '/milestone-presets.js') {
        const js = fs.readFileSync(path.join(UI_DIR, 'milestone-presets.js'), 'utf8');
        res.writeHead(200, { ...SECURITY_HEADERS, 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'no-store' });
        return res.end(js);
      }

      if (method === 'GET' && url.pathname === '/favicon.svg') {
        const svg = fs.readFileSync(path.join(UI_DIR, 'favicon.svg'), 'utf8');
        res.writeHead(200, { ...SECURITY_HEADERS, 'Content-Type': 'image/svg+xml; charset=utf-8', 'Cache-Control': 'max-age=86400' });
        return res.end(svg);
      }

      if (method === 'GET' && url.pathname === '/api/health') {
        return sendJson(res, {
          ok: true,
          service: 'boobyte-pulse',
          version: PULSE_VERSION,
          port: activePort,
          demoMode: cache.isDemoMode(),
          hasCachedSnapshot: cache.hasCachedSnapshot(),
        });
      }

      if (method === 'GET' && url.pathname === '/api/config') {
        return sendJson(res, {
          ok: true,
          config: store.loadConfig(),
          credentials: store.getSecretStatus(),
          demoMode: cache.isDemoMode(),
          dataDir: store.rootDir,
        });
      }

      if (method === 'POST' && url.pathname === '/api/config') {
        const body = await readJsonBody(req);
        if (body?.__tooLarge) return sendJson(res, { ok: false, error: 'Request body too large.' }, 413);
        if (!body || typeof body !== 'object') return sendJson(res, { ok: false, error: 'Invalid JSON body.' }, 400);

        const nextConfig = store.saveConfig(body.config || body);
        if (body.credentials && typeof body.credentials === 'object') {
          store.writeSecrets(body.credentials);
        }
        if (body.exitDemo !== false && store.hasAnySourceConfigured(nextConfig)) {
          cache.setDemoMode(false);
        }
        cache.invalidate();
        return sendJson(res, {
          ok: true,
          config: nextConfig,
          credentials: store.getSecretStatus(),
          demoMode: cache.isDemoMode(),
        });
      }

      if (method === 'GET' && url.pathname === '/api/credentials') {
        return sendJson(res, { ok: true, status: store.getSecretStatus() });
      }

      if (method === 'POST' && url.pathname === '/api/credentials') {
        const body = await readJsonBody(req);
        if (body?.__tooLarge) return sendJson(res, { ok: false, error: 'Request body too large.' }, 413);
        if (!body || typeof body !== 'object') return sendJson(res, { ok: false, error: 'Invalid JSON body.' }, 400);
        const status = store.writeSecrets(body);
        cache.invalidate();
        return sendJson(res, { ok: true, status });
      }

      if (method === 'POST' && url.pathname === '/api/demo') {
        const body = await readJsonBody(req);
        if (body?.__tooLarge) return sendJson(res, { ok: false, error: 'Request body too large.' }, 413);
        if (!body || typeof body !== 'object') return sendJson(res, { ok: false, error: 'Invalid JSON body.' }, 400);
        const t0 = Date.now();
        cache.setDemoMode(Boolean(body.enabled));
        const snap = withRuntime(await cache.getSnapshot({ force: false }), Date.now() - t0);
        return sendJson(res, { ok: true, demoMode: cache.isDemoMode(), snapshot: snap });
      }

      if (method === 'GET' && url.pathname === '/api/snapshot') {
        const t0 = Date.now();
        const force = url.searchParams.get('refresh') === '1';
        const snap = withRuntime(await cache.getSnapshot({ force }), Date.now() - t0);
        return sendJson(res, snap);
      }

      if (method === 'GET' && url.pathname === '/api/digest.md') {
        const t0 = Date.now();
        const force = url.searchParams.get('refresh') === '1';
        const snap = withRuntime(await cache.getSnapshot({ force }), Date.now() - t0);
        const markdown = buildMarkdownDigest(snap);
        res.writeHead(200, {
          ...SECURITY_HEADERS,
          'Content-Type': 'text/markdown; charset=utf-8',
          'Cache-Control': 'no-store',
        });
        return res.end(markdown);
      }

      if (method === 'POST' && url.pathname === '/api/refresh') {
        const body = await readJsonBody(req);
        if (body?.__tooLarge) return sendJson(res, { ok: false, error: 'Request body too large.' }, 413);
        const t0 = Date.now();
        const snap = withRuntime(await cache.getSnapshot({ force: true }), Date.now() - t0);
        return sendJson(res, {
          ok: Boolean(snap?.ok),
          refreshedAt: snap?.checkedAt || new Date().toISOString(),
          snapshot: snap,
        });
      }

      if (method === 'GET' && url.pathname === '/api/inbox') {
        const force = url.searchParams.get('refresh') === '1';
        const snap = await cache.getSnapshot({ force });
        const supportInbox = snap.supportInbox || {
          ok: true,
          readOnly: true,
          gmailConfigured: false,
          gmailError: '',
          youtubeHeldAuthorized: false,
          youtubeHeldStatus: 'oauth_required',
          setupHint: 'Run node scripts/oauth-gmail-readonly.mjs or click Connect Gmail (Read-Only) in Settings.',
          counts: { total: 0, p0: 0, p1: 0, p2: 0, gmailTotal: 0, youtubeHeld: 0, spam: 0, promotions: 0, unread: 0 },
          items: [],
        };
        return sendJson(res, {
          ok: true,
          demoMode: Boolean(snap.demoMode),
          checkedAt: snap.checkedAt || new Date().toISOString(),
          supportInbox,
          comments: Array.isArray(snap.comments) ? snap.comments : [],
        });
      }

      if (method === 'GET' && url.pathname === '/api/drafts') {
        const isDemo = cache.isDemoMode();
        const data = isDemo ? buildDemoDrafts() : draftStore.listDrafts();
        return sendJson(res, {
          ok: true,
          demoMode: isDemo,
          draftsPath: store.draftsPath,
          statuses: DRAFT_STATUSES,
          platforms: DRAFT_PLATFORMS,
          hookVariants: DRAFT_HOOK_VARIANTS,
          limits: DRAFT_LIMITS,
          officialSlogan: OFFICIAL_BRAND_SLOGAN,
          counts: data.counts,
          drafts: data.drafts,
        });
      }

      if (method === 'POST' && url.pathname === '/api/drafts') {
        const body = await readJsonBody(req);
        if (body?.__tooLarge) return sendJson(res, { ok: false, error: 'Request body too large.' }, 413);
        if (!body || typeof body !== 'object') return sendJson(res, { ok: false, error: 'Invalid JSON body.' }, 400);
        if (cache.isDemoMode()) {
          return sendJson(res, { ok: false, error: 'Switch out of Demo Mode to save drafts to your local disk.' }, 400);
        }
        const created = draftStore.createDraft(body);
        return sendJson(res, { ok: true, ...created }, 201);
      }

      const draftExportMatch = url.pathname.match(/^\/api\/drafts\/([A-Za-z0-9_-]{3,80})\/export$/);
      if (method === 'GET' && draftExportMatch) {
        const draftId = draftExportMatch[1];
        const draft = cache.isDemoMode()
          ? buildDemoDrafts().drafts.find((d) => d.id === draftId) || null
          : draftStore.getDraftById(draftId);
        if (!draft) return sendJson(res, { ok: false, error: 'Draft not found.' }, 404);
        const pack = exportDraftAsReadyPack(draft);
        return sendJson(res, {
          ok: true,
          filename: 'captions.json',
          lint: lintDraft(draft),
          pack,
        });
      }

      const draftItemMatch = url.pathname.match(/^\/api\/drafts\/([A-Za-z0-9_-]{3,80})$/);
      if (draftItemMatch && (method === 'PUT' || method === 'DELETE')) {
        const draftId = draftItemMatch[1];
        if (method === 'DELETE') {
          if (cache.isDemoMode()) {
            return sendJson(res, { ok: false, error: 'Switch out of Demo Mode to modify local drafts.' }, 400);
          }
          const out = draftStore.deleteDraft(draftId);
          return sendJson(res, { ok: true, ...out });
        }
        const body = await readJsonBody(req);
        if (body?.__tooLarge) return sendJson(res, { ok: false, error: 'Request body too large.' }, 413);
        if (cache.isDemoMode()) {
          return sendJson(res, { ok: false, error: 'Switch out of Demo Mode to modify local drafts.' }, 400);
        }
        if (!body || typeof body !== 'object') return sendJson(res, { ok: false, error: 'Invalid JSON body.' }, 400);
        const updated = draftStore.updateDraft(draftId, body);
        return sendJson(res, { ok: true, ...updated });
      }

      if (method === 'POST' && url.pathname === '/api/drafts/import-publish-packs') {
        const body = await readJsonBody(req);
        if (body?.__tooLarge) return sendJson(res, { ok: false, error: 'Request body too large.' }, 413);
        if (!body || typeof body !== 'object') return sendJson(res, { ok: false, error: 'Invalid JSON body.' }, 400);
        if (cache.isDemoMode()) {
          return sendJson(res, { ok: false, error: 'Exit Demo Mode to import local publish packs into drafts.json.' }, 400);
        }
        const cfg = store.loadConfig();
        const publishDir = String(body.publishDir || cfg.publish?.dir || '').trim();
        const out = draftStore.importPublishPacks({
          publishDir,
          includeRendered: Boolean(body.includeRendered),
        });
        return sendJson(res, { ok: true, ...out });
      }

      if (method === 'POST' && url.pathname === '/api/flex/beam-to-phone') {
        const body = await readJsonBody(req, MAX_FLEX_BODY);
        if (body?.__tooLarge) return sendJson(res, { ok: false, error: 'PNG payload exceeds 12 MiB limit.' }, 413);
        if (!body || typeof body !== 'object') return sendJson(res, { ok: false, error: 'Invalid JSON body.' }, 400);
        const result = await beamFlexCardToPhone({
          exportsDir: store.exportsDir,
          pngDataUrl: body.pngDataUrl,
          filename: body.filename,
          label: body.label,
          beamUrl,
          ...(beamTransport ? { transport: beamTransport } : {}),
        });
        return sendJson(res, result, result.status || (result.ok ? 200 : 502));
      }

      if (method === 'GET' && url.pathname === '/api/tech-wire') {
        const force = url.searchParams.get('refresh') === '1';
        const rawCategory = url.searchParams.get('category') || 'all';
        let parsedLimit = 35;
        if (url.searchParams.has('limit')) {
          const rawLimit = String(url.searchParams.get('limit') || '').trim();
          const numLimit = Number(rawLimit);
          if (!rawLimit || !Number.isFinite(numLimit)) {
            return sendJson(res, { ok: false, error: 'Invalid limit parameter (expected integer 1 to 45).' }, 400);
          }
          parsedLimit = Math.max(1, Math.min(45, Math.floor(numLimit)));
        }
        const wire = await techWireStore.collect({
          category: rawCategory,
          limit: parsedLimit,
          force,
          demoMode: cache.isDemoMode(),
          ...(techWireHttp ? { http: techWireHttp } : {}),
        });
        return sendJson(res, wire);
      }

      if (method === 'GET' && url.pathname === '/api/growth-tracker') {
        if (cache.isDemoMode()) {
          return sendJson(res, {
            ...buildDemoGrowthTracker(),
            directoryStatuses: DIRECTORY_STATUSES,
            outreachStatuses: OUTREACH_STATUSES,
            waitWallStatuses: WAITWALL_STATUSES,
          });
        }
        const force = url.searchParams.get('refresh') === '1';
        let inboxItems = [];
        try {
          const snap = await cache.getSnapshot({ force: false });
          inboxItems = Array.isArray(snap?.supportInbox?.items) ? snap.supportInbox.items : [];
        } catch {
          inboxItems = [];
        }
        const tracker = await growthStore.collect({
          secrets: store.readSecrets(),
          inboxItems,
          ...(growthHttp ? { http: growthHttp } : {}),
          force,
        });
        return sendJson(res, {
          ...tracker,
          directoryStatuses: DIRECTORY_STATUSES,
          outreachStatuses: OUTREACH_STATUSES,
          waitWallStatuses: WAITWALL_STATUSES,
        });
      }

      if (method === 'POST' && url.pathname === '/api/growth-tracker/item') {
        const body = await readJsonBody(req);
        if (body?.__tooLarge) return sendJson(res, { ok: false, error: 'Request body too large.' }, 413);
        if (!body || typeof body !== 'object') return sendJson(res, { ok: false, error: 'Invalid JSON body.' }, 400);
        if (cache.isDemoMode()) {
          return sendJson(res, { ok: false, error: 'Exit Demo Mode to edit local growth-tracker.json.' }, 400);
        }
        const result = growthStore.upsertItem({
          section: body.section,
          item: body.item || body,
          action: body.action || 'upsert',
        });
        let inboxItems = [];
        try {
          const snap = await cache.getSnapshot({ force: false });
          inboxItems = Array.isArray(snap?.supportInbox?.items) ? snap.supportInbox.items : [];
        } catch {
          inboxItems = [];
        }
        const tracker = await growthStore.collect({
          secrets: store.readSecrets(),
          inboxItems,
          ...(growthHttp ? { http: growthHttp } : {}),
          force: false,
        });
        return sendJson(res, { ok: true, result, tracker });
      }

      if (method === 'POST' && url.pathname === '/api/oauth/start') {
        const body = await readJsonBody(req);
        if (body?.__tooLarge) return sendJson(res, { ok: false, error: 'Request body too large.' }, 413);
        if (!body || typeof body !== 'object') return sendJson(res, { ok: false, error: 'Invalid JSON body.' }, 400);
        const flow = oauth.startFlow({ provider: body.provider });
        return sendJson(res, {
          ok: true,
          provider: flow.provider,
          label: flow.label,
          mode: flow.mode,
          scope: flow.scope,
          callbackUrl: flow.callbackUrl,
          authUrl: flow.authUrl,
        });
      }

      if (method === 'GET' && url.pathname === '/oauth/callback') {
        const result = await oauth.handleCallback({ searchParams: url.searchParams });
        const html = renderCallbackHtml({
          ok: result.ok,
          title: result.title,
          message: result.message,
          dashboardUrl: `http://127.0.0.1:${activePort}/`,
        });
        res.writeHead(result.status, {
          ...SECURITY_HEADERS,
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
        });
        return res.end(html);
      }

      if (method === 'POST' && url.pathname === '/api/mark-seen') {
        const body = await readJsonBody(req);
        if (body?.__tooLarge) return sendJson(res, { ok: false, error: 'Request body too large.' }, 413);
        if (cache.isDemoMode()) {
          return sendJson(res, { ok: true, demoMode: true, savedAt: new Date().toISOString() });
        }
        const snap = await cache.getSnapshot({ force: false });
        const state = saveState(snap, store.statePath);
        const settledSnapshot = {
          ...snap,
          hasBaseline: true,
          baselineSavedAt: state?.savedAt || new Date().toISOString(),
          hasNewActivity: false,
          deltas: {
            views: 0,
            likes: 0,
            comments: 0,
            followers: 0,
            githubDownloads: 0,
            githubInstallerDownloads: 0,
            githubHumanInstalls: 0,
            githubStars: 0,
            revenueOrders: 0,
            revenueCents: 0,
          },
          comments: (snap.comments || []).map((c) => ({ ...c, isNew: false })),
        };
        cache.invalidate();
        return sendJson(res, { ok: true, savedAt: state?.savedAt || null, snapshot: settledSnapshot });
      }

      if (method === 'POST' && url.pathname === '/api/reply') {
        const body = await readJsonBody(req);
        if (body?.__tooLarge) return sendJson(res, { ok: false, error: 'Request body too large.' }, 413);
        if (!body || typeof body !== 'object') return sendJson(res, { ok: false, error: 'Invalid JSON body.' }, 400);
        if (cache.isDemoMode()) {
          return sendJson(res, { ok: false, error: 'Replies are disabled in Demo Mode. Connect your real accounts in Settings.' }, 400);
        }
        const out = await replyToOfficialComment({
          store,
          platform: body.platform,
          commentId: body.commentId,
          message: body.message,
        });
        cache.invalidate();
        return sendJson(res, out);
      }

      if (method === 'POST' && url.pathname === '/api/shutdown') {
        sendJson(res, { ok: true, message: 'BooByte Pulse server shutting down.' });
        setTimeout(() => {
          server.close(() => {
            if (onShutdown) onShutdown();
          });
        }, 150);
        return;
      }

      return sendJson(res, { ok: false, error: 'Not found' }, 404);
    } catch (err) {
      const status = Number.isInteger(err?.statusCode) ? err.statusCode : 500;
      return sendJson(res, { ok: false, error: err?.message || 'Internal error' }, status);
    }
  });

  function listen() {
    return new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, host, () => {
        const addr = server.address();
        activePort = typeof addr === 'object' && addr ? addr.port : port;
        if (!cache.isDemoMode() && store.hasAnySourceConfigured()) {
          cache.runRefresh({ forceGithub: false }).catch(() => {});
        }
        resolve({ host, port: activePort, url: `http://${host}:${activePort}/` });
      });
    });
  }

  function close() {
    return new Promise((resolve) => server.close(() => resolve()));
  }

  return { server, listen, close, cache, store };
}
