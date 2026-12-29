// Strictly read-only Gmail Support Inbox provider (gmail.readonly scope ONLY).
// Never sends, modifies, labels, trashes, or deletes email messages.
import { httpRequest, safeNum, safeTime } from '../http-client.mjs';

export const GMAIL_READONLY_SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';

export const PRIORITY_GMAIL_QUERY = [
  'in:inbox',
  'in:spam',
  'category:promotions',
  'from:dnb.com',
  'from:iresearch.dnb.com',
  'truepic',
  'from:microsoft.com',
  'from:majorgeeks.com',
  'from:console.dev',
  'from:stripe.com',
  'from:resend.com',
  'from:npmjs.com',
  'from:youtube.com',
  'to:support@boobyte.com',
  '"founding builder"',
  'vibehub',
].join(' OR ');

const P0_RULES = [
  { tag: 'D&B / TruePic', re: /(?:dnb\.com|iresearch\.dnb\.com|dun\s*&\s*bradstreet|d-u-n-s|duns\b|truepic)/i },
  { tag: 'Microsoft Store', re: /(?:microsoft\.com|microsoftstore|storedeveloper|partner\s*center|wdsi|smartscreen|azure\.com)/i },
  { tag: 'Stripe / Banking', re: /(?:stripe\.com|mercury\.com|chargeback|dispute|payout|tax\s*form|w-9|ein\b)/i },
  { tag: 'Legal / Security', re: /(?:dmca|copyright\s*office|takedown|subpoena|account\s*suspended|security\s*alert|unauthorized\s*login)/i },
];

const P1_RULES = [
  { tag: 'Press / Directory', re: /(?:majorgeeks|console\.dev|alternativeto|producthunt|editorial|review\s*request|featured)/i },
  { tag: 'Resend / npm / Infra', re: /(?:resend\.com|npmjs\.com|npmjs\.org|\bnpm\b.*publish|cloudflare\.com|play\.google\.com)/i },
  { tag: 'Creator / VibeHub', re: /(?:youtube\.com|creator\s*collab|sponsor|partnership|vibehub|founding\s*builder)/i },
  { tag: 'Customer Support', re: /(?:support@boobyte\.com|licenses@boobyte\.com|license\s*key|refund|bug\s*report|cannot\s*install|crash)/i },
];

let cachedGmailToken = { token: '', expiresAt: 0, keyHash: '' };
let refreshInFlight = null;

function decodeHtmlEntities(str) {
  return String(str || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'");
}

export function detectGmailFolder(labelIds = []) {
  const labels = new Set((Array.isArray(labelIds) ? labelIds : []).map((l) => String(l || '').toUpperCase()));
  if (labels.has('SPAM')) return 'SPAM';
  if (labels.has('CATEGORY_PROMOTIONS')) return 'PROMOTIONS';
  if (labels.has('INBOX')) return 'INBOX';
  return 'ALL';
}

export function classifySupportEmail({ from = '', to = '', subject = '', snippet = '', labelIds = [] } = {}) {
  const haystack = `${from}\n${to}\n${subject}\n${snippet}`;
  const folder = detectGmailFolder(labelIds);

  for (const rule of P0_RULES) {
    if (rule.re.test(haystack)) {
      return {
        priority: 'P0',
        priorityLabel: 'P0 Red-Zone',
        category: rule.tag,
        folder,
      };
    }
  }

  for (const rule of P1_RULES) {
    if (rule.re.test(haystack)) {
      return {
        priority: 'P1',
        priorityLabel: 'P1 High-Touch',
        category: rule.tag,
        folder,
      };
    }
  }

  return {
    priority: 'P2',
    priorityLabel: 'P2 Green-Zone',
    category: folder === 'SPAM' ? 'Spam Check' : folder === 'PROMOTIONS' ? 'Promotions' : 'General',
    folder,
  };
}

function readHeader(headers, name) {
  if (!Array.isArray(headers)) return '';
  const target = name.toLowerCase();
  const found = headers.find((h) => String(h?.name || '').toLowerCase() === target);
  return String(found?.value || '').trim();
}

async function getGmailAccessToken(secrets, { http, persistSecret, timeoutMs }) {
  const staticTok = String(secrets.GMAIL_OAUTH_ACCESS_TOKEN || '').trim();
  const refreshToken = String(secrets.GMAIL_OAUTH_REFRESH_TOKEN || '').trim();
  const clientId = String(secrets.GMAIL_OAUTH_CLIENT_ID || secrets.GOOGLE_OAUTH_CLIENT_ID || '').trim();
  const clientSecret = String(secrets.GMAIL_OAUTH_CLIENT_SECRET || secrets.GOOGLE_OAUTH_CLIENT_SECRET || '').trim();

  if (!refreshToken && !staticTok) {
    return {
      ok: false,
      unconfigured: true,
      error: 'Authorize Gmail read-only access (gmail.readonly) in Settings or run scripts/oauth-gmail-readonly.mjs.',
    };
  }

  if (!refreshToken || !clientId) {
    if (staticTok) return { ok: true, token: staticTok };
    return {
      ok: false,
      needsReauth: true,
      error: 'Missing GOOGLE_OAUTH_CLIENT_ID or GMAIL_OAUTH_CLIENT_ID to refresh Gmail read-only token.',
    };
  }

  const keyHash = `${clientId}:${refreshToken.slice(0, 8)}`;
  if (http === httpRequest && cachedGmailToken.token && cachedGmailToken.keyHash === keyHash && Date.now() < cachedGmailToken.expiresAt) {
    return { ok: true, token: cachedGmailToken.token };
  }

  const doRefresh = async () => {
    const params = new URLSearchParams({
      client_id: clientId,
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
    });
    if (clientSecret) params.set('client_secret', clientSecret);

    const res = await http('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: params.toString(),
      timeoutMs,
    });
    if (!res.ok || !res.json?.access_token) {
      const errCode = String(res.json?.error || '');
      const errMsg = res.json?.error_description || errCode || `HTTP ${res.status}`;
      return {
        ok: false,
        needsReauth: errCode === 'invalid_grant' || res.status === 400 || res.status === 401,
        error: `Gmail OAuth refresh failed: ${errMsg}`,
      };
    }

    const newAccess = String(res.json.access_token).trim();
    if (res.json.refresh_token && res.json.refresh_token !== refreshToken && persistSecret) {
      persistSecret({ GMAIL_OAUTH_REFRESH_TOKEN: String(res.json.refresh_token).trim() });
    }
    if (http === httpRequest) {
      const ttlSec = Math.max(60, safeNum(res.json.expires_in || 3600) - 60);
      cachedGmailToken = {
        token: newAccess,
        expiresAt: Date.now() + ttlSec * 1000,
        keyHash,
      };
    }
    return { ok: true, token: newAccess };
  };

  if (http === httpRequest) {
    if (!refreshInFlight) {
      refreshInFlight = doRefresh().finally(() => {
        refreshInFlight = null;
      });
    }
    return refreshInFlight;
  }
  return doRefresh();
}

export async function fetchGmailSupportInbox(config, secrets = {}, opts = {}) {
  const http = opts.http || httpRequest;
  const timeoutMs = safeNum(opts.timeoutMs || 4500);
  const persistSecret = opts.persistSecret || null;
  const maxResults = Math.max(1, Math.min(25, safeNum(opts.maxResults || 20)));

  const emptyCounts = { total: 0, p0: 0, p1: 0, p2: 0, spam: 0, promotions: 0, unread: 0 };
  const setupHint = 'Run node scripts/oauth-gmail-readonly.mjs or click Connect Gmail (Read-Only) in Settings to authorize gmail.readonly into your encrypted local vault.';

  const tokRes = await getGmailAccessToken(secrets, { http, persistSecret, timeoutMs });
  if (!tokRes.ok) {
    if (tokRes.unconfigured) {
      return {
        ok: true,
        configured: false,
        readOnly: true,
        scope: GMAIL_READONLY_SCOPE,
        label: 'Support Inbox (Gmail Read-Only)',
        setupHint,
        counts: emptyCounts,
        items: [],
      };
    }
    return {
      ok: false,
      configured: true,
      readOnly: true,
      scope: GMAIL_READONLY_SCOPE,
      needsReauth: Boolean(tokRes.needsReauth),
      label: 'Support Inbox (Gmail Read-Only)',
      error: tokRes.error,
      setupHint,
      counts: emptyCounts,
      items: [],
    };
  }

  const headers = { Authorization: `Bearer ${tokRes.token}` };
  const listUrl =
    `https://gmail.googleapis.com/gmail/v1/users/me/messages?includeSpamTrash=true&maxResults=${maxResults}&q=${encodeURIComponent(PRIORITY_GMAIL_QUERY)}`;
  const listRes = await http(listUrl, { method: 'GET', headers, timeoutMs });
  if (!listRes.ok) {
    const msg = listRes.json?.error?.message || `Gmail API HTTP ${listRes.status}`;
    return {
      ok: false,
      configured: true,
      readOnly: true,
      scope: GMAIL_READONLY_SCOPE,
      needsReauth: listRes.status === 401 || listRes.status === 403,
      label: 'Support Inbox (Gmail Read-Only)',
      error: msg,
      setupHint,
      counts: emptyCounts,
      items: [],
    };
  }

  const msgRefs = Array.isArray(listRes.json?.messages) ? listRes.json.messages.slice(0, maxResults) : [];
  const detailCalls = msgRefs.map(async (ref) => {
    const id = String(ref?.id || '').trim();
    if (!id) return null;
    const detailUrl =
      `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(id)}` +
      '?format=metadata&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Subject&metadataHeaders=Date';
    const r = await http(detailUrl, { method: 'GET', headers, timeoutMs });
    if (!r.ok || !r.json) return null;
    const payloadHeaders = r.json.payload?.headers || [];
    const labelIds = Array.isArray(r.json.labelIds) ? r.json.labelIds : [];
    const from = readHeader(payloadHeaders, 'From');
    const to = readHeader(payloadHeaders, 'To');
    const subject = readHeader(payloadHeaders, 'Subject') || '(No subject)';
    const dateHdr = readHeader(payloadHeaders, 'Date');
    const internalMs = safeNum(r.json.internalDate);
    const receivedAt = internalMs > 0
      ? new Date(internalMs).toISOString()
      : (dateHdr && Number.isFinite(Date.parse(dateHdr)) ? new Date(dateHdr).toISOString() : '');
    const snippet = decodeHtmlEntities(r.json.snippet || '').trim().slice(0, 220);
    const unread = labelIds.includes('UNREAD');
    const cls = classifySupportEmail({ from, to, subject, snippet, labelIds });

    return {
      uid: `gmail:${id}`,
      id,
      threadId: String(r.json.threadId || ''),
      source: 'gmail',
      sourceLabel: 'Gmail',
      priority: cls.priority,
      priorityLabel: cls.priorityLabel,
      category: cls.category,
      folder: cls.folder,
      unread,
      from,
      to,
      subject: subject.slice(0, 140),
      snippet,
      receivedAt,
      url: `https://mail.google.com/mail/u/0/#all/${encodeURIComponent(id)}`,
    };
  });

  const rawItems = (await Promise.all(detailCalls)).filter(Boolean);
  const priorityOrder = { P0: 0, P1: 1, P2: 2 };
  rawItems.sort((a, b) => {
    const pa = priorityOrder[a.priority] ?? 9;
    const pb = priorityOrder[b.priority] ?? 9;
    if (pa !== pb) return pa - pb;
    return safeTime(b.receivedAt) - safeTime(a.receivedAt);
  });

  const counts = {
    total: rawItems.length,
    p0: rawItems.filter((i) => i.priority === 'P0').length,
    p1: rawItems.filter((i) => i.priority === 'P1').length,
    p2: rawItems.filter((i) => i.priority === 'P2').length,
    spam: rawItems.filter((i) => i.folder === 'SPAM').length,
    promotions: rawItems.filter((i) => i.folder === 'PROMOTIONS').length,
    unread: rawItems.filter((i) => i.unread).length,
  };

  return {
    ok: true,
    configured: true,
    readOnly: true,
    scope: GMAIL_READONLY_SCOPE,
    label: 'Support Inbox (Gmail Read-Only)',
    counts,
    items: rawItems,
  };
}
