// Local-first Growth & Distribution Monitor (zero cloud DB, zero PII, smart TTL caching).
// Tracks 5 pillars: Package Manager PRs, Directories, Outreach + Gmail Reply Cross-Match,
// Website Growth Funnel + Route Health, and Store/Signing Wait-Walls.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { httpRequest, safeNum } from './http-client.mjs';
import { redactOtpCodes } from './providers/gmail.mjs';

export const DEFAULT_GROWTH_CACHE_TTL_MS = 5 * 60 * 1000;
export const DIRECTORY_STATUSES = ['queued', 'pending', 'submitted', 'live', 'hold'];
export const OUTREACH_STATUSES = ['staged', 'sent', 'replied', 'published', 'hold'];
export const WAITWALL_STATUSES = ['waiting', 'in_progress', 'under_review', 'action_required', 'approved'];

const DIR_STATUS_SET = new Set(DIRECTORY_STATUSES);
const OUT_STATUS_SET = new Set(OUTREACH_STATUSES);
const WAIT_STATUS_SET = new Set(WAITWALL_STATUSES);

function cleanStr(val, maxLen = 200) {
  return String(val ?? '').trim().slice(0, maxLen);
}

function cleanUrl(val, maxLen = 300) {
  const s = cleanStr(val, maxLen);
  return /^https?:\/\//i.test(s) ? s : '';
}

function cleanStrArray(val, maxItems = 12, maxLen = 80) {
  const list = Array.isArray(val)
    ? val
    : typeof val === 'string'
      ? val.split(',')
      : [];
  const out = [];
  const seen = new Set();
  for (const raw of list) {
    const s = cleanStr(raw, maxLen).toLowerCase();
    if (!s || seen.has(s)) continue;
    seen.add(s);
    out.push(s);
    if (out.length >= maxItems) break;
  }
  return out;
}

function writeFileAtomic(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, content, { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmpPath, filePath);
}

export function createDefaultGrowthTracker() {
  return {
    schemaVersion: 1,
    updatedAt: '',
    packagePrs: [],
    directories: [],
    outreach: [],
    funnel: {
      statsUrl: '',
      metricsUrl: '',
      checkRoutes: [],
    },
    waitWalls: [],
  };
}

export function sanitizeGrowthItem(section, input = {}, existing = null) {
  const src = input && typeof input === 'object' ? input : {};
  const id = cleanStr(src.id || existing?.id, 64) || `${section.slice(0, 3)}-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;
  const nowIso = new Date().toISOString();

  if (section === 'packagePrs') {
    const repo = cleanStr(src.repo !== undefined ? src.repo : existing?.repo, 120)
      .replace(/^(?:https?:\/\/)?(?:www\.)?github\.com\//i, '')
      .replace(/\/+$/, '');
    const number = Math.max(0, Math.floor(Number(src.number !== undefined ? src.number : existing?.number) || 0));
    const url = cleanUrl(src.url !== undefined ? src.url : existing?.url) ||
      (repo && number > 0 ? `https://github.com/${repo}/pull/${number}` : '');
    return {
      id,
      repo,
      number,
      app: cleanStr(src.app !== undefined ? src.app : existing?.app, 60) || 'Package',
      label: cleanStr(src.label !== undefined ? src.label : existing?.label, 120) || (number > 0 ? `${repo} #${number}` : repo),
      url,
      notes: cleanStr(src.notes !== undefined ? src.notes : existing?.notes, 240),
      updatedAt: nowIso,
    };
  }

  if (section === 'directories') {
    const rawStatus = String(src.status !== undefined ? src.status : existing?.status || 'queued').trim().toLowerCase();
    return {
      id,
      name: cleanStr(src.name !== undefined ? src.name : existing?.name, 100),
      status: DIR_STATUS_SET.has(rawStatus) ? rawStatus : 'queued',
      url: cleanUrl(src.url !== undefined ? src.url : existing?.url),
      category: cleanStr(src.category !== undefined ? src.category : existing?.category, 40) || 'directory',
      notes: cleanStr(src.notes !== undefined ? src.notes : existing?.notes, 260),
      matchDomains: cleanStrArray(src.matchDomains !== undefined ? src.matchDomains : existing?.matchDomains),
      matchKeywords: cleanStrArray(src.matchKeywords !== undefined ? src.matchKeywords : existing?.matchKeywords),
      updatedAt: nowIso,
    };
  }

  if (section === 'outreach') {
    const rawStatus = String(src.status !== undefined ? src.status : existing?.status || 'staged').trim().toLowerCase();
    return {
      id,
      wave: cleanStr(src.wave !== undefined ? src.wave : existing?.wave, 60) || 'Wave 1',
      name: cleanStr(src.name !== undefined ? src.name : existing?.name, 100),
      channel: cleanStr(src.channel !== undefined ? src.channel : existing?.channel, 40) || 'Creator / Newsletter',
      status: OUT_STATUS_SET.has(rawStatus) ? rawStatus : 'staged',
      sentCount: Math.max(0, Math.floor(Number(src.sentCount !== undefined ? src.sentCount : existing?.sentCount) || 0)),
      url: cleanUrl(src.url !== undefined ? src.url : existing?.url),
      notes: cleanStr(src.notes !== undefined ? src.notes : existing?.notes, 260),
      matchDomains: cleanStrArray(src.matchDomains !== undefined ? src.matchDomains : existing?.matchDomains),
      matchKeywords: cleanStrArray(src.matchKeywords !== undefined ? src.matchKeywords : existing?.matchKeywords),
      updatedAt: nowIso,
    };
  }

  if (section === 'waitWalls') {
    const rawStatus = String(src.status !== undefined ? src.status : existing?.status || 'waiting').trim().toLowerCase();
    return {
      id,
      name: cleanStr(src.name !== undefined ? src.name : existing?.name, 100),
      status: WAIT_STATUS_SET.has(rawStatus) ? rawStatus : 'waiting',
      reference: cleanStr(src.reference !== undefined ? src.reference : existing?.reference, 100),
      updatedDate: cleanStr(src.updatedDate !== undefined ? src.updatedDate : existing?.updatedDate, 40),
      url: cleanUrl(src.url !== undefined ? src.url : existing?.url),
      notes: cleanStr(src.notes !== undefined ? src.notes : existing?.notes, 260),
      matchDomains: cleanStrArray(src.matchDomains !== undefined ? src.matchDomains : existing?.matchDomains),
      matchKeywords: cleanStrArray(src.matchKeywords !== undefined ? src.matchKeywords : existing?.matchKeywords),
      updatedAt: nowIso,
    };
  }

  const err = new Error(`Unsupported growth tracker section: ${section}`);
  err.statusCode = 400;
  throw err;
}

export function sanitizeGrowthTrackerData(input = {}) {
  const src = input && typeof input === 'object' ? input : {};
  const fn = src.funnel && typeof src.funnel === 'object' ? src.funnel : {};
  const rawRoutes = Array.isArray(fn.checkRoutes) ? fn.checkRoutes : [];
  const checkRoutes = rawRoutes
    .map((r) => {
      if (typeof r === 'string') {
        const u = cleanUrl(r);
        if (!u) return null;
        let label = u;
        try { label = new URL(u).pathname || u; } catch { /* keep */ }
        return { label: cleanStr(label, 80), url: u };
      }
      if (r && typeof r === 'object') {
        const u = cleanUrl(r.url);
        if (!u) return null;
        return { label: cleanStr(r.label || u, 80), url: u };
      }
      return null;
    })
    .filter(Boolean)
    .slice(0, 20);

  return {
    schemaVersion: 1,
    updatedAt: cleanStr(src.updatedAt, 40),
    packagePrs: (Array.isArray(src.packagePrs) ? src.packagePrs : [])
      .map((i) => sanitizeGrowthItem('packagePrs', i))
      .filter((i) => i.repo && i.number > 0)
      .slice(0, 30),
    directories: (Array.isArray(src.directories) ? src.directories : [])
      .map((i) => sanitizeGrowthItem('directories', i))
      .filter((i) => i.name)
      .slice(0, 60),
    outreach: (Array.isArray(src.outreach) ? src.outreach : [])
      .map((i) => sanitizeGrowthItem('outreach', i))
      .filter((i) => i.name)
      .slice(0, 80),
    funnel: {
      statsUrl: cleanUrl(fn.statsUrl),
      metricsUrl: cleanUrl(fn.metricsUrl),
      checkRoutes,
    },
    waitWalls: (Array.isArray(src.waitWalls) ? src.waitWalls : [])
      .map((i) => sanitizeGrowthItem('waitWalls', i))
      .filter((i) => i.name)
      .slice(0, 20),
  };
}

export function isBotUser(login = '') {
  const s = String(login || '').trim().toLowerCase();
  if (!s) return true;
  return s.endsWith('[bot]') || s === 'msftbot' || s === 'github-actions' || s.includes('policy-service');
}

export function parsePackagePrLive(prConfig, prJson, commentsJson = []) {
  const pr = prJson && typeof prJson === 'object' ? prJson : {};
  const merged = Boolean(pr.merged || pr.merged_at);
  const rawState = String(pr.state || 'open').toLowerCase();
  const state = merged ? 'MERGED' : pr.draft ? 'DRAFT' : rawState === 'closed' ? 'CLOSED' : 'OPEN';
  const labels = Array.isArray(pr.labels) ? pr.labels.map((l) => String(l?.name || '').trim()).filter(Boolean) : [];
  const azurePipelinePassed = labels.some((l) => /azure-pipeline-passed/i.test(l));

  const assignees = [];
  if (pr.assignee?.login) assignees.push(String(pr.assignee.login));
  if (Array.isArray(pr.assignees)) {
    for (const a of pr.assignees) {
      if (a?.login && !assignees.includes(String(a.login))) assignees.push(String(a.login));
    }
  }

  const authorLogin = String(pr.user?.login || '').toLowerCase();
  const humanComments = (Array.isArray(commentsJson) ? commentsJson : [])
    .filter((c) => {
      const login = String(c?.user?.login || '');
      if (isBotUser(login)) return false;
      if (authorLogin && login.toLowerCase() === authorLogin) return false;
      return true;
    })
    .map((c) => ({
      author: String(c.user?.login || 'reviewer'),
      snippet: cleanStr(c.body || '', 180),
      createdAt: String(c.created_at || ''),
      url: cleanUrl(c.html_url),
    }));

  const latestHumanComment = humanComments.length > 0 ? humanComments[humanComments.length - 1] : null;

  return {
    ...prConfig,
    ok: true,
    state,
    title: cleanStr(pr.title || prConfig.label, 140),
    url: cleanUrl(pr.html_url) || prConfig.url,
    labels,
    azurePipelinePassed,
    assignee: assignees[0] || '',
    assignees,
    humanCommentsCount: humanComments.length,
    latestHumanComment,
    updatedAt: String(pr.updated_at || ''),
  };
}

function extractSenderDomain(fromStr = '') {
  const m = String(fromStr || '').toLowerCase().match(/@([a-z0-9.-]+\.[a-z]{2,})/);
  return m ? m[1] : '';
}

export function matchInboxReplyForItem(item, inboxItems = []) {
  const domains = Array.isArray(item?.matchDomains) ? item.matchDomains.filter(Boolean) : [];
  const keywords = Array.isArray(item?.matchKeywords) ? item.matchKeywords.filter(Boolean) : [];
  if (domains.length === 0 && keywords.length === 0) return null;

  const gmailItems = (Array.isArray(inboxItems) ? inboxItems : []).filter(
    (m) => m && m.source === 'gmail' && m.category !== 'OTP / Verification Code'
  );

  for (const msg of gmailItems) {
    const fromLower = String(msg.from || '').toLowerCase();
    const senderDomain = extractSenderDomain(fromLower);
    const subjLower = String(msg.subject || '').toLowerCase();
    const snipLower = String(msg.snippet || '').toLowerCase();

    const domainHit = domains.some(
      (d) => senderDomain === d || senderDomain.endsWith(`.${d}`) || fromLower.includes(d)
    );
    const kwHit = keywords.some((k) => fromLower.includes(k) || subjLower.includes(k) || snipLower.includes(k));
    if (!domainHit && !kwHit) continue;

    // Defense-in-depth: guarantee OTP digits can never leak through cross-matched reply previews
    const otpCtx = `${msg.subject || ''}\n${msg.snippet || ''}`;
    return {
      id: String(msg.id || ''),
      from: cleanStr(msg.from || '', 120),
      subject: redactOtpCodes(cleanStr(msg.subject || '(No subject)', 140), otpCtx),
      priority: String(msg.priority || 'P2'),
      category: String(msg.category || ''),
      folder: String(msg.folder || 'INBOX'),
      receivedAt: String(msg.receivedAt || ''),
      url: cleanUrl(msg.url),
    };
  }
  return null;
}

export function crossMatchItemsWithInbox(items = [], inboxItems = [], { promoteToReplied = false } = {}) {
  return (Array.isArray(items) ? items : []).map((item) => {
    const matchedReply = matchInboxReplyForItem(item, inboxItems);
    const repliedDetected = Boolean(matchedReply);
    const effectiveStatus = promoteToReplied && repliedDetected && item.status !== 'published'
      ? 'replied'
      : item.status;
    return {
      ...item,
      effectiveStatus,
      repliedDetected,
      matchedReply,
    };
  });
}

async function fetchSinglePackagePr(prItem, { http, headers, timeoutMs, prevCached }) {
  const [owner, repo] = String(prItem.repo || '').split('/');
  if (!owner || !repo || !prItem.number) {
    return { ...prItem, ok: false, state: 'UNKNOWN', error: 'Invalid repo/number', labels: [], azurePipelinePassed: false, assignee: '', assignees: [], humanCommentsCount: 0, latestHumanComment: null };
  }

  const base = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
  try {
    const [prRes, cmRes] = await Promise.all([
      http(`${base}/pulls/${prItem.number}`, { headers, timeoutMs }),
      http(`${base}/issues/${prItem.number}/comments?per_page=15`, { headers, timeoutMs }),
    ]);
    if (prRes.ok && prRes.json) {
      return parsePackagePrLive(prItem, prRes.json, cmRes.ok && Array.isArray(cmRes.json) ? cmRes.json : []);
    }
    if ((prRes.status === 403 || prRes.status === 429) && prevCached) {
      return { ...prevCached, ...prItem, cachedFallback: true, rateLimited: true };
    }
    return {
      ...(prevCached || {}),
      ...prItem,
      ok: Boolean(prevCached?.ok),
      state: prevCached?.state || 'OPEN',
      error: `GitHub API HTTP ${prRes.status}`,
      labels: prevCached?.labels || [],
      azurePipelinePassed: Boolean(prevCached?.azurePipelinePassed),
      assignee: prevCached?.assignee || '',
      assignees: prevCached?.assignees || [],
      humanCommentsCount: safeNum(prevCached?.humanCommentsCount),
      latestHumanComment: prevCached?.latestHumanComment || null,
    };
  } catch (err) {
    if (prevCached) return { ...prevCached, ...prItem, cachedFallback: true };
    return {
      ...prItem,
      ok: false,
      state: 'UNKNOWN',
      error: err?.message || 'GitHub PR check failed',
      labels: [],
      azurePipelinePassed: false,
      assignee: '',
      assignees: [],
      humanCommentsCount: 0,
      latestHumanComment: null,
    };
  }
}

async function fetchWebsiteFunnel(funnelCfg = {}, { http, timeoutMs }) {
  const statsUrl = cleanUrl(funnelCfg.statsUrl);
  const metricsUrl = cleanUrl(funnelCfg.metricsUrl);
  const checkRoutes = Array.isArray(funnelCfg.checkRoutes) ? funnelCfg.checkRoutes : [];
  if (!statsUrl && !metricsUrl && checkRoutes.length === 0) {
    return {
      configured: false,
      ok: true,
      stats: null,
      metrics: null,
      routes: [],
    };
  }

  const [statsRes, metricsRes, ...routeResults] = await Promise.all([
    statsUrl ? http(statsUrl, { timeoutMs }).catch((e) => ({ ok: false, status: 0, error: e?.message })) : Promise.resolve(null),
    metricsUrl ? http(metricsUrl, { timeoutMs }).catch((e) => ({ ok: false, status: 0, error: e?.message })) : Promise.resolve(null),
    ...checkRoutes.map(async (rt) => {
      try {
        let r = await http(rt.url, { method: 'HEAD', timeoutMs });
        if (r.status === 405 || r.status === 501) {
          r = await http(rt.url, { method: 'GET', timeoutMs });
        }
        return { label: rt.label, url: rt.url, ok: r.status >= 200 && r.status < 400, status: safeNum(r.status) };
      } catch {
        return { label: rt.label, url: rt.url, ok: false, status: 0 };
      }
    }),
  ]);

  const statsJson = statsRes?.ok && statsRes.json ? statsRes.json : null;
  const metricsJson = metricsRes?.ok && metricsRes.json ? metricsRes.json : null;

  return {
    configured: true,
    ok: Boolean(statsJson || metricsJson || routeResults.some((r) => r.ok)),
    statsUrl,
    metricsUrl,
    stats: statsJson
      ? {
          foundingClaimed: safeNum(statsJson.foundingClaimed),
          foundingMax: safeNum(statsJson.foundingMax || 100),
          registeredUsers: safeNum(statsJson.registeredUsers),
          totalApps: safeNum(statsJson.totalApps),
          totalRatings: safeNum(statsJson.totalRatings),
          totalComments: safeNum(statsJson.totalComments),
        }
      : null,
    metrics: metricsJson
      ? {
          windowDays: safeNum(metricsJson.windowDays || 30),
          downloads: safeNum(metricsJson.totals?.downloads),
          checksumDownloads: safeNum(metricsJson.totals?.checksumDownloads),
          checkoutClicks: safeNum(metricsJson.totals?.checkoutClicks),
          completedOrders: safeNum(metricsJson.totals?.completedOrders),
          benchCount: safeNum(metricsJson.totals?.benchCardsPublished ?? metricsJson.totals?.benchCount),
          downloadsByApp: metricsJson.downloadsByApp && typeof metricsJson.downloadsByApp === 'object' ? metricsJson.downloadsByApp : {},
          productFunnel: Array.isArray(metricsJson.productFunnel)
            ? metricsJson.productFunnel.map((p) => ({
                product: cleanStr(p?.product, 60),
                app: cleanStr(p?.app, 40),
                downloads: safeNum(p?.downloads),
                checkoutClicks: safeNum(p?.checkoutClicks),
                completedOrders: safeNum(p?.completedOrders),
                downloadToCheckoutPct: Number.isFinite(Number(p?.downloadToCheckoutPct)) ? Number(p.downloadToCheckoutPct) : null,
              }))
            : [],
        }
      : null,
    routes: routeResults,
  };
}

export function buildGrowthSummary({ packagePrs, directories, outreach, funnel, waitWalls }) {
  const prsOpen = packagePrs.filter((p) => p.state === 'OPEN' || p.state === 'DRAFT').length;
  const prsMerged = packagePrs.filter((p) => p.state === 'MERGED').length;
  const prsPipelinePassed = packagePrs.filter((p) => p.azurePipelinePassed).length;
  const prsHumanComments = packagePrs.reduce((s, p) => s + safeNum(p.humanCommentsCount), 0);

  const dirsLive = directories.filter((d) => d.status === 'live').length;
  const dirsSubmitted = directories.filter((d) => d.status === 'submitted').length;
  const dirsPending = directories.filter((d) => d.status === 'pending' || d.status === 'queued').length;

  const outreachTotalSent = outreach.reduce((s, o) => s + safeNum(o.sentCount), 0);
  const outreachReplied = outreach.filter((o) => o.effectiveStatus === 'replied' || o.repliedDetected).length;

  const routesOk = (funnel?.routes || []).filter((r) => r.ok).length;
  const routesTotal = (funnel?.routes || []).length;

  const waitAlerts = waitWalls.filter((w) => w.repliedDetected || w.status === 'action_required').length;

  return {
    prsTotal: packagePrs.length,
    prsOpen,
    prsMerged,
    prsPipelinePassed,
    prsHumanComments,
    dirsTotal: directories.length,
    dirsLive,
    dirsSubmitted,
    dirsPending,
    outreachTotal: outreach.length,
    outreachTotalSent,
    outreachReplied,
    routesOk,
    routesTotal,
    waitWallsTotal: waitWalls.length,
    waitAlerts,
  };
}

export function buildDemoGrowthTracker() {
  const nowIso = new Date().toISOString();
  const packagePrs = [
    {
      id: 'demo-pr-1',
      repo: 'microsoft/winget-pkgs',
      number: 519270,
      app: 'sqlite-diff',
      label: 'Northwind.SqliteDiff 2.4.0',
      url: 'https://github.com/microsoft/winget-pkgs',
      ok: true,
      state: 'MERGED',
      title: 'New package: Northwind.SqliteDiff version 2.4.0',
      labels: ['Azure-Pipeline-Passed', 'New-Package'],
      azurePipelinePassed: true,
      assignee: 'winget-reviewer',
      assignees: ['winget-reviewer'],
      humanCommentsCount: 1,
      latestHumanComment: { author: 'winget-reviewer', snippet: 'Manifest validated and merged!', createdAt: nowIso, url: 'https://github.com' },
      updatedAt: nowIso,
    },
    {
      id: 'demo-pr-2',
      repo: 'microsoft/winget-pkgs',
      number: 519312,
      app: 'lan-drop',
      label: 'Northwind.LanDrop 1.3.0',
      url: 'https://github.com/microsoft/winget-pkgs',
      ok: true,
      state: 'OPEN',
      title: 'New package: Northwind.LanDrop version 1.3.0',
      labels: ['Azure-Pipeline-Passed', 'Policy-Test-2.7'],
      azurePipelinePassed: true,
      assignee: 'winget-reviewer',
      assignees: ['winget-reviewer'],
      humanCommentsCount: 0,
      latestHumanComment: null,
      updatedAt: nowIso,
    },
  ];

  const directories = [
    { id: 'demo-dir-1', name: 'AlternativeTo (3/3)', status: 'live', category: 'directory', url: 'https://alternativeto.net', notes: 'All 3 listings live', matchDomains: [], matchKeywords: [], effectiveStatus: 'live', repliedDetected: false, matchedReply: null },
    { id: 'demo-dir-2', name: 'Console.dev Newsletter', status: 'submitted', category: 'newsletter', url: 'https://console.dev', notes: 'Submitted v2.4.0 release notes', matchDomains: ['console.dev'], matchKeywords: [], effectiveStatus: 'submitted', repliedDetected: false, matchedReply: null },
    { id: 'demo-dir-3', name: 'Dev.to Launch Article', status: 'live', category: 'blog', url: 'https://dev.to', notes: 'Deep-dive architecture post live', matchDomains: [], matchKeywords: [], effectiveStatus: 'live', repliedDetected: false, matchedReply: null },
    { id: 'demo-dir-4', name: 'GitHub Topics (42/42)', status: 'live', category: 'seo', url: 'https://github.com', notes: 'Discoverability topics applied across repos', matchDomains: [], matchKeywords: [], effectiveStatus: 'live', repliedDetected: false, matchedReply: null },
  ];

  const outreach = [
    {
      id: 'demo-out-1',
      wave: 'Wave 1 Dev Newsletters',
      name: 'Node & CLI Weekly (5 targets)',
      channel: 'Newsletter',
      status: 'sent',
      effectiveStatus: 'replied',
      repliedDetected: true,
      sentCount: 5,
      url: 'https://example.org',
      notes: 'Matched incoming editor reply automatically via read-only Gmail inbox',
      matchDomains: ['console.dev'],
      matchKeywords: [],
      matchedReply: {
        id: 'demo-reply-1',
        from: 'editor@console.dev',
        subject: 'Re: sqlite-diff v2.4.0 benchmark demo',
        priority: 'P1',
        category: 'Console.dev',
        folder: 'INBOX',
        receivedAt: nowIso,
        url: 'https://mail.google.com',
      },
    },
    {
      id: 'demo-out-2',
      wave: 'Wave 2 Micro-Creators',
      name: 'Self-Hosted YouTube Creators (8 targets)',
      channel: 'YouTube',
      status: 'sent',
      effectiveStatus: 'sent',
      repliedDetected: false,
      sentCount: 8,
      url: 'https://youtube.com',
      notes: 'Direct 10s CLI demo links sent',
      matchDomains: [],
      matchKeywords: [],
      matchedReply: null,
    },
  ];

  const funnel = {
    configured: true,
    ok: true,
    statsUrl: 'https://example.org/api/stats',
    metricsUrl: 'https://example.org/api/v1/pulse-metrics',
    stats: { foundingClaimed: 28, foundingMax: 100, registeredUsers: 142, totalApps: 19, totalRatings: 64, totalComments: 38 },
    metrics: {
      windowDays: 30,
      downloads: 1840,
      checksumDownloads: 290,
      checkoutClicks: 162,
      completedOrders: 48,
      benchCount: 41,
      downloadsByApp: { 'sqlite-diff': 980, 'lan-drop': 540, framecap: 320 },
      productFunnel: [
        { product: 'sqlite_diff_pro', app: 'sqlite-diff', downloads: 980, checkoutClicks: 94, completedOrders: 31, downloadToCheckoutPct: 9.59 },
        { product: 'landrop_team', app: 'lan-drop', downloads: 540, checkoutClicks: 48, completedOrders: 12, downloadToCheckoutPct: 8.89 },
      ],
    },
    routes: [
      { label: '/savings-lab', url: 'https://example.org/savings-lab', ok: true, status: 200 },
      { label: '/alternatives/cloud-diff', url: 'https://example.org/alternatives/cloud-diff', ok: true, status: 200 },
    ],
  };

  const waitWalls = [
    { id: 'demo-wait-1', name: 'Code Signing Identity Validation', status: 'in_progress', effectiveStatus: 'in_progress', reference: 'Case #DEMO-101', updatedDate: '2026-12-29', url: 'https://portal.azure.com', notes: 'Domain verification complete', matchDomains: [], matchKeywords: [], repliedDetected: false, matchedReply: null },
    { id: 'demo-wait-2', name: 'Store Publisher Review', status: 'under_review', effectiveStatus: 'under_review', reference: 'Org Review', updatedDate: '2026-12-29', url: 'https://storedeveloper.microsoft.com', notes: 'Awaiting standard due diligence', matchDomains: [], matchKeywords: [], repliedDetected: false, matchedReply: null },
  ];

  return {
    ok: true,
    demoMode: true,
    configured: true,
    checkedAt: nowIso,
    cacheStatus: 'demo',
    summary: buildGrowthSummary({ packagePrs, directories, outreach, funnel, waitWalls }),
    packagePrs,
    directories,
    outreach,
    funnel,
    waitWalls,
  };
}

export function createGrowthTrackerStore(trackerPath, cachePath) {
  function loadTracker() {
    try {
      if (!trackerPath || !fs.existsSync(trackerPath)) return createDefaultGrowthTracker();
      const raw = JSON.parse(fs.readFileSync(trackerPath, 'utf8').replace(/^\uFEFF/, ''));
      return sanitizeGrowthTrackerData(raw);
    } catch {
      return createDefaultGrowthTracker();
    }
  }

  function saveTracker(nextData) {
    const clean = sanitizeGrowthTrackerData({ ...nextData, updatedAt: new Date().toISOString() });
    writeFileAtomic(trackerPath, JSON.stringify(clean, null, 2) + '\n');
    invalidateCache();
    return clean;
  }

  function loadCache() {
    try {
      if (!cachePath || !fs.existsSync(cachePath)) return null;
      const raw = JSON.parse(fs.readFileSync(cachePath, 'utf8').replace(/^\uFEFF/, ''));
      if (!raw || typeof raw !== 'object') return null;
      return raw;
    } catch {
      return null;
    }
  }

  function saveCache(payload) {
    if (!cachePath) return;
    try {
      writeFileAtomic(cachePath, JSON.stringify({ savedAtMs: Date.now(), ...payload }, null, 2) + '\n');
    } catch {
      // Non-fatal
    }
  }

  function invalidateCache() {
    if (!cachePath) return;
    try {
      if (fs.existsSync(cachePath)) fs.unlinkSync(cachePath);
    } catch {
      // Non-fatal
    }
  }

  function upsertItem({ section, item, action = 'upsert' }) {
    const allowed = new Set(['packagePrs', 'directories', 'outreach', 'waitWalls']);
    if (!allowed.has(section)) {
      const err = new Error('Section must be one of: packagePrs, directories, outreach, waitWalls.');
      err.statusCode = 400;
      throw err;
    }
    const data = loadTracker();
    const list = [...(data[section] || [])];

    if (action === 'delete') {
      const targetId = cleanStr(item?.id, 64);
      const next = list.filter((x) => x.id !== targetId);
      if (next.length === list.length) {
        const err = new Error('Growth tracker item not found.');
        err.statusCode = 404;
        throw err;
      }
      data[section] = next;
      const saved = saveTracker(data);
      return { deleted: true, id: targetId, data: saved };
    }

    const targetId = cleanStr(item?.id, 64);
    const idx = targetId ? list.findIndex((x) => x.id === targetId) : -1;
    const existing = idx >= 0 ? list[idx] : null;
    const cleanItem = sanitizeGrowthItem(section, item, existing);
    if ((section === 'directories' || section === 'outreach' || section === 'waitWalls') && !cleanItem.name) {
      const err = new Error('Item name is required.');
      err.statusCode = 400;
      throw err;
    }
    if (section === 'packagePrs' && (!cleanItem.repo || cleanItem.number <= 0)) {
      const err = new Error('Package PR requires repo (owner/repo) and positive PR number.');
      err.statusCode = 400;
      throw err;
    }

    if (idx >= 0) {
      list[idx] = cleanItem;
    } else {
      list.unshift(cleanItem);
    }
    data[section] = list;
    const saved = saveTracker(data);
    return { item: cleanItem, data: saved };
  }

  async function collect({
    secrets = {},
    inboxItems = [],
    http = httpRequest,
    force = false,
    ttlMs = DEFAULT_GROWTH_CACHE_TTL_MS,
    timeoutMs = 4500,
  } = {}) {
    const tracker = loadTracker();
    const configured = Boolean(
      tracker.packagePrs.length > 0 ||
      tracker.directories.length > 0 ||
      tracker.outreach.length > 0 ||
      tracker.waitWalls.length > 0 ||
      tracker.funnel.statsUrl ||
      tracker.funnel.metricsUrl ||
      tracker.funnel.checkRoutes.length > 0
    );

    const cached = loadCache();
    const cacheAgeMs = cached?.savedAtMs ? Math.max(0, Date.now() - safeNum(cached.savedAtMs)) : Number.MAX_SAFE_INTEGER;
    const useCache = !force && cached && cacheAgeMs < ttlMs;

    let livePrs;
    let liveFunnel;
    let cacheStatus = 'fresh';

    if (!configured) {
      livePrs = [];
      liveFunnel = { configured: false, ok: true, stats: null, metrics: null, routes: [] };
      cacheStatus = 'unconfigured';
    } else if (useCache) {
      livePrs = Array.isArray(cached.packagePrs) ? cached.packagePrs : [];
      liveFunnel = cached.funnel || { configured: false, ok: true, stats: null, metrics: null, routes: [] };
      cacheStatus = 'hit';
    } else {
      const ghHeaders = { Accept: 'application/vnd.github+json' };
      const ghTok = String(secrets.GITHUB_TOKEN || '').trim();
      if (ghTok) ghHeaders.Authorization = `Bearer ${ghTok}`;

      const prevPrMap = new Map(
        (Array.isArray(cached?.packagePrs) ? cached.packagePrs : []).map((p) => [`${p.repo}#${p.number}`, p])
      );

      const [prsArr, fnObj] = await Promise.all([
        Promise.all(
          tracker.packagePrs.map((prItem) =>
            fetchSinglePackagePr(prItem, {
              http,
              headers: ghHeaders,
              timeoutMs,
              prevCached: prevPrMap.get(`${prItem.repo}#${prItem.number}`) || null,
            })
          )
        ),
        fetchWebsiteFunnel(tracker.funnel, { http, timeoutMs }),
      ]);
      livePrs = prsArr;
      liveFunnel = fnObj;
      saveCache({ packagePrs: livePrs, funnel: liveFunnel });
      cacheStatus = force ? 'refreshed' : 'miss';
    }

    // Always cross-match directories, outreach, and wait-walls against live Gmail inbox (zero extra network calls)
    const directories = crossMatchItemsWithInbox(tracker.directories, inboxItems, { promoteToReplied: false });
    const outreach = crossMatchItemsWithInbox(tracker.outreach, inboxItems, { promoteToReplied: true });
    const waitWalls = crossMatchItemsWithInbox(tracker.waitWalls, inboxItems, { promoteToReplied: false });

    return {
      ok: true,
      demoMode: false,
      configured,
      trackerPath,
      checkedAt: new Date().toISOString(),
      cacheStatus,
      summary: buildGrowthSummary({
        packagePrs: livePrs,
        directories,
        outreach,
        funnel: liveFunnel,
        waitWalls,
      }),
      packagePrs: livePrs,
      directories,
      outreach,
      funnel: liveFunnel,
      waitWalls,
    };
  }

  return {
    trackerPath,
    cachePath,
    loadTracker,
    saveTracker,
    invalidateCache,
    upsertItem,
    collect,
  };
}
