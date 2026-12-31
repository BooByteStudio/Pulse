// Zero-dependency read-only OTP-safe MCP server over stdio (JSON-RPC 2.0).
// Never writes diagnostics to stdout; strictly strips secrets, tokens, OTP codes, and verification links.
import http from 'node:http';
import process from 'node:process';
import { createConfigStore } from './config-store.mjs';
import { buildDemoSnapshot } from './demo-data.mjs';
import { buildDemoDrafts, createDraftStore } from './drafts.mjs';
import { buildDemoGrowthTracker, createGrowthTrackerStore } from './growth-tracker.mjs';
import { redactOtpCodes } from './providers/gmail.mjs';
import { PULSE_VERSION, buildRuntimeTelemetry, collectSnapshot } from './pulse-engine.mjs';

export const MCP_SUPPORTED_PROTOCOL_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'];
export const MCP_DEFAULT_PROTOCOL_VERSION = '2024-11-05';

export const MCP_CLIENT_CONFIG = Object.freeze({
  mcpServers: {
    'boobyte-pulse': {
      command: 'npx',
      args: ['-y', 'boobyte-pulse', '--mcp'],
    },
  },
});

const READ_ONLY_ANNOTATIONS = Object.freeze({
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
});

export const MCP_TOOLS = Object.freeze([
  {
    name: 'pulse_get_snapshot',
    description:
      'Read-only local analytics snapshot: GitHub asset hits, optional 14-day repo traffic, npm/PyPI/Docker downloads, YouTube/Instagram/Facebook/TikTok/X metrics, deltas, and runtime status. Zero secrets or OAuth tokens.',
    inputSchema: {
      type: 'object',
      properties: {
        refresh: {
          type: 'boolean',
          description: 'Force a live refresh instead of using cached snapshot (default false).',
        },
        demo: {
          type: 'boolean',
          description: 'Return sample Demo Mode dataset instead of local accounts (default false).',
        },
      },
      additionalProperties: false,
    },
    annotations: READ_ONLY_ANNOTATIONS,
  },
  {
    name: 'pulse_get_inbox',
    description:
      'Read-only support triage inbox (Gmail Read-Only + YouTube held comments) and outside social comments. All 2FA/OTP codes and verification links are strictly scrubbed.',
    inputSchema: {
      type: 'object',
      properties: {
        priority: {
          type: 'string',
          enum: ['all', 'P0', 'P1'],
          description: 'Filter support inbox by priority (default all).',
        },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: 100,
          description: 'Maximum items returned per list (default 25).',
        },
      },
      additionalProperties: false,
    },
    annotations: READ_ONLY_ANNOTATIONS,
  },
  {
    name: 'pulse_get_showdown',
    description:
      'Read-only Cross-Platform Video Showdown comparing matched videos side-by-side across YouTube, Instagram Reels, Facebook Reels, TikTok, and X.',
    inputSchema: {
      type: 'object',
      properties: {
        sortBy: {
          type: 'string',
          enum: ['total', 'yt', 'ig', 'fb', 'tt', 'x'],
          description: 'Metric column to sort descending (default total).',
        },
      },
      additionalProperties: false,
    },
    annotations: READ_ONLY_ANNOTATIONS,
  },
  {
    name: 'pulse_get_growth',
    description:
      'Read-only Growth & Distribution Monitor: package manager PRs (winget-pkgs), directory submissions, creator outreach waves with OTP-scrubbed Gmail reply matching, website funnel health, and store/signing wait-walls.',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
    annotations: READ_ONLY_ANNOTATIONS,
  },
  {
    name: 'pulse_get_drafts',
    description:
      'Read-only list of locally staged cross-platform post and comment drafts from drafts.json with hygiene lint status.',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
    annotations: READ_ONLY_ANNOTATIONS,
  },
]);

const FORBIDDEN_SECRET_KEY_RE =
  /^(?:access_?token|refresh_?token|client_?secret|api_?key|authorization|cookie|set-cookie|password|passwd|private_?key|vault_?key|credentials|secrets|GITHUB_TOKEN|YOUTUBE_DATA_API_KEY|GOOGLE_OAUTH_CLIENT_SECRET|YOUTUBE_OAUTH_REFRESH_TOKEN|GMAIL_OAUTH_REFRESH_TOKEN|GMAIL_OAUTH_ACCESS_TOKEN|META_PAGE_ACCESS_TOKEN|TIKTOK_CLIENT_SECRET|TIKTOK_REFRESH_TOKEN|X_CLIENT_SECRET|X_OAUTH2_REFRESH_TOKEN|X_OAUTH2_ACCESS_TOKEN)$/i;

const SECRET_VALUE_PATTERNS = [
  /\bgh[pousr]_[A-Za-z0-9_]{16,}\b/g,
  /\bgithub_pat_[A-Za-z0-9_]{16,}\b/g,
  /\bEAA[A-Za-z0-9]{24,}\b/g,
  /\bAIza[A-Za-z0-9_-]{24,}\b/g,
  /\bsk_(?:live|test)_[A-Za-z0-9]{16,}\b/g,
  /\bya29\.[A-Za-z0-9._-]{20,}\b/g,
  /\bBearer\s+[A-Za-z0-9._~+/=-]{16,}\b/gi,
];

const VERIFY_LINK_RE =
  /https?:\/\/[^\s"'<>]*(?:\/(?:verify|confirm|magic|login|signin|sign-in|auth|reset|activate|otp|one-time|challenge|sso|passwordless)\b|[?&](?:token|code|otp|passcode|sig|signature|key|secret|auth|verify|confirm|magic)=)[^\s"'<>]*/gi;

const ANY_URL_RE = /https?:\/\/[^\s"'<>)\]]+/gi;

// Default-deny URL allowlist for MCP outputs: opaque tracking/redirect links (e.g., SendGrid/Mailgun click trackers)
// are stripped to [REDACTED-URL] even when they do not contain obvious /verify or /reset path tokens.
export const DEFAULT_ALLOWED_URL_HOSTS = Object.freeze([
  'github.com',
  'www.github.com',
  'youtube.com',
  'www.youtube.com',
  'youtu.be',
  'x.com',
  'www.x.com',
  'instagram.com',
  'www.instagram.com',
  'facebook.com',
  'www.facebook.com',
  'tiktok.com',
  'www.tiktok.com',
  'npmjs.com',
  'www.npmjs.com',
  'pypi.org',
  'hub.docker.com',
  'glama.ai',
  'producthunt.com',
  'www.producthunt.com',
  'boobyte.com',
  'www.boobyte.com',
  'vibehub.boobyte.com',
  'dev.to',
  'boobyte.hashnode.dev',
  'alternativeto.net',
  'saashub.com',
  'www.saashub.com',
]);

function isAllowedPublicUrl(rawUrl, allowedSet) {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    if (parsed.username || parsed.password) return false;
    const host = parsed.hostname.toLowerCase();
    return allowedSet.has(host);
  } catch {
    return false;
  }
}

export function scrubSensitiveText(text, contextHint = '', { allowedUrlHosts = DEFAULT_ALLOWED_URL_HOSTS } = {}) {
  if (typeof text !== 'string' || !text) return text;
  let out = redactOtpCodes(text, contextHint);
  out = out.replace(VERIFY_LINK_RE, '[REDACTED-VERIFY-LINK]');
  const allowedSet = new Set(
    (Array.isArray(allowedUrlHosts) ? allowedUrlHosts : DEFAULT_ALLOWED_URL_HOSTS).map((h) => String(h || '').toLowerCase())
  );
  out = out.replace(ANY_URL_RE, (match) => {
    const trailingPunct = match.match(/[.,;:!?]+$/)?.[0] || '';
    const candidate = trailingPunct ? match.slice(0, -trailingPunct.length) : match;
    if (isAllowedPublicUrl(candidate, allowedSet)) return match;
    return `[REDACTED-URL]${trailingPunct}`;
  });
  for (const re of SECRET_VALUE_PATTERNS) {
    out = out.replace(re, '[REDACTED-SECRET]');
  }
  return out;
}

export function sanitizeMcpPayload(value, contextHint = '') {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return scrubSensitiveText(value, contextHint);
  if (typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeMcpPayload(item, contextHint));
  }

  const nextHint =
    typeof value.subject === 'string' && value.subject
      ? `${contextHint} ${value.subject}`.trim()
      : contextHint;
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    if (FORBIDDEN_SECRET_KEY_RE.test(k)) continue;
    out[k] = sanitizeMcpPayload(v, nextHint);
  }
  return out;
}

export function probeLoopbackJson({ host = '127.0.0.1', port = 8791, reqPath = '/api/snapshot', timeoutMs = 1500 } = {}) {
  return new Promise((resolve) => {
    const req = http.request(
      {
        host,
        port,
        path: reqPath,
        method: 'GET',
        headers: {
          Host: `${host}:${port}`,
          Accept: 'application/json',
        },
        timeout: timeoutMs,
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          if (res.statusCode < 200 || res.statusCode >= 300) {
            return resolve({ ok: false, status: res.statusCode || 0, json: null });
          }
          try {
            const json = JSON.parse(Buffer.concat(chunks).toString('utf8'));
            resolve({ ok: true, status: res.statusCode, json });
          } catch {
            resolve({ ok: false, status: res.statusCode || 0, json: null });
          }
        });
      }
    );
    req.on('error', () => resolve({ ok: false, status: 0, json: null }));
    req.on('timeout', () => {
      req.destroy();
      resolve({ ok: false, status: 0, json: null });
    });
    req.end();
  });
}

function sortShowdownRows(rows, sortBy = 'total') {
  const map = { total: 'totalViews', yt: 'youtube', ig: 'instagram', fb: 'facebook', tt: 'tiktok', x: 'x' };
  const key = map[String(sortBy || 'total').toLowerCase()] || 'totalViews';
  const getVal = (row) => (key === 'totalViews' ? Number(row?.totalViews || 0) : Number(row?.byPlatform?.[key]?.views || 0));
  return [...(Array.isArray(rows) ? rows : [])].sort((a, b) => getVal(b) - getVal(a));
}

function clampLimit(raw, fallback = 25) {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(1, Math.min(100, Math.floor(n)));
}

export function createMcpDispatcher({
  port = 8791,
  store = null,
  demoMode = false,
  loopbackFetch = probeLoopbackJson,
  collectFn = collectSnapshot,
  growthHttp = undefined,
} = {}) {
  const resolvedStore = store || createConfigStore();
  const draftStore = createDraftStore(resolvedStore.draftsPath);
  const growthStore = createGrowthTrackerStore(resolvedStore.growthTrackerPath, resolvedStore.growthCachePath);

  async function loadSnapshot({ refresh = false, demo = false } = {}) {
    const useDemo = Boolean(demoMode || demo);
    if (useDemo) {
      return {
        ...buildDemoSnapshot(PULSE_VERSION),
        runtime: buildRuntimeTelemetry({ port, fetchMs: 1 }),
        source: 'in-process-demo',
      };
    }

    const reqPath = refresh ? '/api/snapshot?refresh=1' : '/api/snapshot';
    const live = await loopbackFetch({ port, reqPath, timeoutMs: refresh ? 8000 : 1500 });
    if (live?.ok && live.json?.ok) {
      return { ...live.json, source: 'loopback' };
    }

    const t0 = Date.now();
    const snap = await collectFn({ store: resolvedStore, forceGithub: Boolean(refresh), demoMode: false });
    return {
      ...snap,
      runtime: snap.runtime || buildRuntimeTelemetry({ port, fetchMs: Math.max(1, Date.now() - t0) }),
      source: 'in-process',
    };
  }

  async function loadInbox({ priority = 'all', limit = 25 } = {}) {
    const maxItems = clampLimit(limit, 25);
    const wantedPriority = ['all', 'P0', 'P1'].includes(String(priority)) ? String(priority) : 'all';

    let raw = null;
    if (!demoMode) {
      const live = await loopbackFetch({ port, reqPath: '/api/inbox', timeoutMs: 2000 });
      if (live?.ok && live.json?.ok) {
        raw = { ...live.json, source: 'loopback' };
      }
    }
    if (!raw) {
      const snap = await loadSnapshot({ refresh: false, demo: demoMode });
      raw = {
        ok: true,
        demoMode: Boolean(snap.demoMode),
        checkedAt: snap.checkedAt || new Date().toISOString(),
        supportInbox: snap.supportInbox || { ok: true, readOnly: true, counts: { total: 0, p0: 0, p1: 0, p2: 0 }, items: [] },
        comments: Array.isArray(snap.comments) ? snap.comments : [],
        source: snap.source || 'in-process',
      };
    }

    const supportItems = Array.isArray(raw.supportInbox?.items) ? raw.supportInbox.items : [];
    const filteredSupport = wantedPriority === 'all'
      ? supportItems
      : supportItems.filter((it) => String(it?.priority || '').toUpperCase() === wantedPriority);

    return {
      ok: true,
      readOnly: true,
      otpScrubbed: true,
      demoMode: Boolean(raw.demoMode),
      source: raw.source || 'in-process',
      checkedAt: raw.checkedAt || new Date().toISOString(),
      filter: { priority: wantedPriority, limit: maxItems },
      supportInbox: {
        ...(raw.supportInbox || {}),
        readOnly: true,
        items: filteredSupport.slice(0, maxItems),
      },
      comments: (Array.isArray(raw.comments) ? raw.comments : []).slice(0, maxItems),
    };
  }

  async function loadShowdown({ sortBy = 'total' } = {}) {
    const snap = await loadSnapshot({ refresh: false, demo: demoMode });
    const sd = snap.showdown || { rows: [], totalMatchedClips: 0, totalCrossPlatformViews: 0, topPlatform: null };
    const normSort = ['total', 'yt', 'ig', 'fb', 'tt', 'x'].includes(String(sortBy || 'total').toLowerCase())
      ? String(sortBy || 'total').toLowerCase()
      : 'total';
    return {
      ok: true,
      demoMode: Boolean(snap.demoMode),
      source: snap.source || 'in-process',
      checkedAt: snap.checkedAt || new Date().toISOString(),
      sortBy: normSort,
      totalMatchedClips: Number(sd.totalMatchedClips || 0),
      totalCrossPlatformViews: Number(sd.totalCrossPlatformViews || 0),
      topPlatform: sd.topPlatform || null,
      rows: sortShowdownRows(sd.rows, normSort),
    };
  }

  async function loadGrowth() {
    if (demoMode) {
      return { ...buildDemoGrowthTracker(), readOnly: true, source: 'in-process-demo' };
    }
    const live = await loopbackFetch({ port, reqPath: '/api/growth-tracker', timeoutMs: 2500 });
    if (live?.ok && live.json?.ok) {
      return { ...live.json, readOnly: true, source: 'loopback' };
    }
    const snap = await loadSnapshot({ refresh: false, demo: false });
    const inboxItems = Array.isArray(snap?.supportInbox?.items) ? snap.supportInbox.items : [];
    const tracker = await growthStore.collect({
      secrets: resolvedStore.readSecrets(),
      inboxItems,
      ...(growthHttp ? { http: growthHttp } : {}),
      force: false,
    });
    return { ...tracker, readOnly: true, source: 'in-process' };
  }

  async function loadDrafts() {
    if (demoMode) {
      return { ok: true, readOnly: true, demoMode: true, source: 'in-process-demo', ...buildDemoDrafts() };
    }
    const live = await loopbackFetch({ port, reqPath: '/api/drafts', timeoutMs: 1500 });
    if (live?.ok && live.json?.ok) {
      return { ...live.json, readOnly: true, source: 'loopback' };
    }
    const listed = draftStore.listDrafts();
    return { ok: true, readOnly: true, demoMode: false, source: 'in-process', ...listed };
  }

  async function callTool(name, args = {}) {
    const safeArgs = args && typeof args === 'object' && !Array.isArray(args) ? args : {};
    let payload;
    if (name === 'pulse_get_snapshot') {
      payload = await loadSnapshot({ refresh: Boolean(safeArgs.refresh), demo: Boolean(safeArgs.demo) });
    } else if (name === 'pulse_get_inbox') {
      if (safeArgs.limit !== undefined && (typeof safeArgs.limit !== 'number' || !Number.isInteger(safeArgs.limit) || safeArgs.limit < 1 || safeArgs.limit > 100)) {
        const err = new Error('Invalid limit: must be an integer between 1 and 100');
        err.code = -32602;
        throw err;
      }
      if (safeArgs.priority !== undefined && typeof safeArgs.priority !== 'string') {
        const err = new Error('Invalid priority: must be a string (all, P0, or P1)');
        err.code = -32602;
        throw err;
      }
      payload = await loadInbox({ priority: safeArgs.priority, limit: safeArgs.limit });
    } else if (name === 'pulse_get_showdown') {
      payload = await loadShowdown({ sortBy: safeArgs.sortBy });
    } else if (name === 'pulse_get_growth') {
      payload = await loadGrowth();
    } else if (name === 'pulse_get_drafts') {
      payload = await loadDrafts();
    } else {
      return null;
    }

    const sanitized = sanitizeMcpPayload(payload);
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(sanitized, null, 2),
        },
      ],
      structuredContent: sanitized,
      isError: false,
    };
  }

  async function handleMessage(msg) {
    if (!msg || typeof msg !== 'object' || Array.isArray(msg)) {
      return {
        jsonrpc: '2.0',
        id: null,
        error: { code: -32600, message: 'Invalid Request' },
      };
    }

    const hasId = Object.prototype.hasOwnProperty.call(msg, 'id') && msg.id !== undefined;
    const id = hasId ? msg.id : null;
    const method = String(msg.method || '');

    // JSON-RPC notifications (no id) require no response
    if (!hasId || method.startsWith('notifications/')) {
      return null;
    }

    if (method === 'initialize') {
      const requestedVer = String(msg.params?.protocolVersion || '');
      const protocolVersion = MCP_SUPPORTED_PROTOCOL_VERSIONS.includes(requestedVer)
        ? requestedVer
        : MCP_DEFAULT_PROTOCOL_VERSION;
      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion,
          capabilities: {
            tools: {},
          },
          serverInfo: {
            name: 'boobyte-pulse',
            version: PULSE_VERSION,
          },
        },
      };
    }

    if (method === 'ping') {
      return { jsonrpc: '2.0', id, result: {} };
    }

    if (method === 'tools/list') {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          tools: MCP_TOOLS,
        },
      };
    }

    if (method === 'tools/call') {
      const toolName = String(msg.params?.name || '').trim();
      const toolArgs = msg.params?.arguments || {};
      if (!MCP_TOOLS.some((t) => t.name === toolName)) {
        return {
          jsonrpc: '2.0',
          id,
          error: { code: -32602, message: `Unknown read-only tool: ${toolName}` },
        };
      }
      try {
        const result = await callTool(toolName, toolArgs);
        return { jsonrpc: '2.0', id, result };
      } catch (err) {
        if (err?.code === -32602) {
          return {
            jsonrpc: '2.0',
            id,
            error: { code: -32602, message: scrubSensitiveText(err?.message || 'Invalid params') },
          };
        }
        return {
          jsonrpc: '2.0',
          id,
          result: {
            content: [{ type: 'text', text: scrubSensitiveText(err?.message || 'Tool execution failed') }],
            isError: true,
          },
        };
      }
    }

    return {
      jsonrpc: '2.0',
      id,
      error: { code: -32601, message: `Method not found: ${method}` },
    };
  }

  return { handleMessage, callTool };
}

export function startStdioMcpServer({
  port = 8791,
  store = null,
  demoMode = false,
  input = process.stdin,
  output = process.stdout,
  errorOutput = process.stderr,
  loopbackFetch = probeLoopbackJson,
  collectFn = collectSnapshot,
  growthHttp = undefined,
} = {}) {
  const dispatcher = createMcpDispatcher({ port, store, demoMode, loopbackFetch, collectFn, growthHttp });
  let buffer = Buffer.alloc(0);
  let usesContentLength = false;
  let queue = Promise.resolve();

  function writeMessage(responseObj) {
    if (!responseObj) return;
    const body = JSON.stringify(responseObj);
    if (usesContentLength) {
      const byteLen = Buffer.byteLength(body, 'utf8');
      output.write(`Content-Length: ${byteLen}\r\n\r\n${body}`);
    } else {
      output.write(`${body}\n`);
    }
  }

  function enqueueJsonText(jsonText) {
    const trimmed = String(jsonText || '').trim();
    if (!trimmed) return;
    queue = queue
      .then(async () => {
        let parsed;
        try {
          parsed = JSON.parse(trimmed);
        } catch {
          writeMessage({
            jsonrpc: '2.0',
            id: null,
            error: { code: -32700, message: 'Parse error' },
          });
          return;
        }
        const reply = await dispatcher.handleMessage(parsed);
        writeMessage(reply);
      })
      .catch((err) => {
        try {
          errorOutput.write(`boobyte-pulse mcp error: ${err?.message || err}\n`);
        } catch { /* ignore */ }
      });
  }

  function drainBuffer() {
    while (buffer.length > 0) {
      // Trim leading whitespace before inspecting framing style
      let startIdx = 0;
      while (startIdx < buffer.length && (buffer[startIdx] === 0x0a || buffer[startIdx] === 0x0d || buffer[startIdx] === 0x20 || buffer[startIdx] === 0x09)) {
        startIdx += 1;
      }
      if (startIdx > 0) buffer = buffer.subarray(startIdx);
      if (buffer.length === 0) break;

      // Support optional LSP-style Content-Length framing alongside standard newline-delimited JSON-RPC
      const headPreview = buffer.subarray(0, Math.min(32, buffer.length)).toString('ascii');
      if (/^Content-Length:/i.test(headPreview)) {
        const sepIdx = buffer.indexOf('\r\n\r\n');
        const altSepIdx = sepIdx === -1 ? buffer.indexOf('\n\n') : -1;
        const headerEnd = sepIdx !== -1 ? sepIdx : altSepIdx;
        const sepLen = sepIdx !== -1 ? 4 : 2;
        if (headerEnd === -1) break;

        const headerStr = buffer.subarray(0, headerEnd).toString('ascii');
        const m = headerStr.match(/Content-Length:\s*(\d+)/i);
        if (!m) {
          buffer = buffer.subarray(headerEnd + sepLen);
          continue;
        }
        const contentLen = Number(m[1]);
        const frameEnd = headerEnd + sepLen + contentLen;
        if (buffer.length < frameEnd) break;

        usesContentLength = true;
        const bodyText = buffer.subarray(headerEnd + sepLen, frameEnd).toString('utf8');
        buffer = buffer.subarray(frameEnd);
        enqueueJsonText(bodyText);
        continue;
      }

      const nlIdx = buffer.indexOf(0x0a);
      if (nlIdx === -1) break;
      const lineText = buffer.subarray(0, nlIdx).toString('utf8');
      buffer = buffer.subarray(nlIdx + 1);
      enqueueJsonText(lineText);
    }
  }

  const onData = (chunk) => {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, 'utf8');
    buffer = Buffer.concat([buffer, buf]);
    drainBuffer();
  };

  const onEnd = () => {
    if (buffer.length > 0) {
      const leftover = buffer.toString('utf8').trim();
      buffer = Buffer.alloc(0);
      if (leftover && !/^Content-Length:/i.test(leftover)) {
        enqueueJsonText(leftover);
      }
    }
  };

  input.on('data', onData);
  input.on('end', onEnd);

  return {
    dispatcher,
    stop: () => {
      input.off('data', onData);
      input.off('end', onEnd);
    },
    whenIdle: () => queue,
  };
}
