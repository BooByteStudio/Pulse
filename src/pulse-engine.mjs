// Parallel provider aggregator, 14-day history state store, SWR snapshot cache, and reply router.
import fs from 'node:fs';
import path from 'node:path';
import { readEncryptedJson, writeEncryptedJson } from './config-store.mjs';
import { httpRequest, safeNum, safeTime, withSourceTimeout } from './http-client.mjs';
import { fetchGitHub } from './providers/github.mjs';
import { fetchPackages } from './providers/packages.mjs';
import { fetchYouTube } from './providers/youtube.mjs';
import { fetchInstagram, fetchFacebook } from './providers/meta.mjs';
import { fetchTikTok } from './providers/tiktok.mjs';
import { fetchX, getXAccessToken } from './providers/x.mjs';
import { fetchGmailSupportInbox } from './providers/gmail.mjs';
import { fetchCustomFunnel } from './providers/custom-funnel.mjs';
import { buildVideoShowdown } from './video-showdown.mjs';
import { buildDemoSnapshot } from './demo-data.mjs';

export const PULSE_VERSION = '1.1.1';
export const DEFAULT_SOURCE_TIMEOUT_MS = 4500;
export const DEFAULT_GITHUB_TIMEOUT_MS = 10000;
export const DEFAULT_SNAPSHOT_FRESH_TTL_MS = 15000;

export function buildRuntimeTelemetry({
  port = 8791,
  fetchMs = 0,
  dpapiLocked = process.platform === 'win32',
} = {}) {
  const mem = process.memoryUsage();
  const rssBytes = Number(mem?.rss || mem?.heapUsed || 0);
  const heapMb = Math.round((rssBytes / (1024 * 1024)) * 10) / 10;
  return {
    host: '127.0.0.1',
    port: Number(port) || 8791,
    heapMb,
    uptimeSec: Math.max(0, Math.floor(process.uptime())),
    nodeVersion: process.version,
    fetchMs: Math.max(0, Math.round(Number(fetchMs) || 0)),
    zeroDeps: true,
    dpapiLocked: Boolean(dpapiLocked),
  };
}

export function loadState(statePath) {
  const parsed = readEncryptedJson(statePath, null);
  return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
}

export function saveState(snapshot, statePath) {
  if (!statePath) return null;
  const prevState = loadState(statePath);

  const failedPrefixes = new Set(
    Object.entries(snapshot.platforms || {})
      .filter(([, p]) => p && !p.ok && !p.unconfigured)
      .map(([k]) => `${k}:`)
  );
  const preservedSeen = Array.isArray(prevState?.seenCommentIds)
    ? prevState.seenCommentIds.filter((uid) => [...failedPrefixes].some((prefix) => String(uid).startsWith(prefix)))
    : [];
  const seenCommentIds = [...new Set([...(snapshot.comments || []).map((c) => c.uid), ...preservedSeen])];

  const gh = snapshot.platforms?.github;
  const totalDownloads = gh?.stats?.totalDownloads ?? snapshot.totals?.githubDownloads ?? 0;
  const installerDownloads = gh?.stats?.installerDownloads ?? snapshot.totals?.githubInstallerDownloads ?? 0;
  const estHumanInstalls = gh?.stats?.estHumanInstalls ?? snapshot.totals?.githubHumanInstalls ?? 0;
  const byRepo = {};
  for (const r of gh?.repos || []) {
    if (!r?.repo) continue;
    byRepo[r.repo] = {
      raw: safeNum(r.totalDownloads),
      installer: safeNum(r.installerDownloads),
      human: safeNum(r.estHumanInstalls),
      latestTag: String(r.latestTag || '-'),
    };
  }
  const prevHist = Array.isArray(prevState?.github?.history) ? prevState.github.history : [];
  const todayKey = new Date().toISOString().slice(0, 10);
  const nextHist = prevHist.filter((h) => h && h.date && h.date !== todayKey);
  nextHist.push({ date: todayKey, raw: totalDownloads, installer: installerDownloads, human: estHumanInstalls, byRepo });
  nextHist.sort((a, b) => String(a.date).localeCompare(String(b.date)));

  const state = {
    savedAt: new Date().toISOString(),
    totals: snapshot.totals,
    seenCommentIds,
    github: {
      totalDownloads,
      installerDownloads,
      estHumanInstalls,
      totalStars: gh?.stats?.totalStars ?? snapshot.totals?.githubStars ?? 0,
      byRepo,
      history: nextHist.slice(-14),
    },
    revenue: {
      ordersCount: snapshot.funnel?.ordersCount ?? snapshot.totals?.revenueOrders ?? 0,
      grossRevenueCents: snapshot.funnel?.grossRevenueCents ?? snapshot.totals?.revenueCents ?? 0,
    },
  };
  writeEncryptedJson(statePath, state);
  return state;
}

function stripEphemeralInboxForDisk(snapshot) {
  if (!snapshot || typeof snapshot !== 'object') return snapshot;
  const strippedPlatforms = {};
  for (const [k, p] of Object.entries(snapshot.platforms || {})) {
    if (!p || typeof p !== 'object') {
      strippedPlatforms[k] = p;
      continue;
    }
    strippedPlatforms[k] = {
      ...p,
      ...(Array.isArray(p.comments) ? { comments: [] } : {}),
      ...(Array.isArray(p.heldComments) ? { heldComments: [] } : {}),
    };
  }
  const si = snapshot.supportInbox;
  const strippedSupportInbox =
    si && typeof si === 'object'
      ? {
          ok: Boolean(si.ok),
          readOnly: true,
          ephemeralRamOnly: true,
          gmailConfigured: Boolean(si.gmailConfigured),
          gmailError: '',
          youtubeHeldAuthorized: Boolean(si.youtubeHeldAuthorized),
          youtubeHeldStatus: si.youtubeHeldStatus || 'oauth_required',
          setupHint: si.setupHint || '',
          counts: {
            total: 0,
            p0: 0,
            p1: 0,
            p2: 0,
            noise: 0,
            gmailTotal: 0,
            youtubeHeld: 0,
            spam: 0,
            promotions: 0,
            unread: 0,
          },
          items: [],
        }
      : undefined;

  return {
    ...snapshot,
    platforms: strippedPlatforms,
    comments: [],
    ...(strippedSupportInbox ? { supportInbox: strippedSupportInbox } : {}),
  };
}

export function loadSnapshotCache(cacheFile) {
  const raw = readEncryptedJson(cacheFile, null);
  if (!raw?.snapshot || raw.snapshot.ok !== true) return null;
  // Ensure any migrated legacy snapshot cache also strips inbox/comment message bodies in RAM & on disk
  const hadInboxItems =
    (Array.isArray(raw.snapshot.comments) && raw.snapshot.comments.length > 0) ||
    (Array.isArray(raw.snapshot.supportInbox?.items) && raw.snapshot.supportInbox.items.length > 0);
  const cleanSnap = hadInboxItems ? stripEphemeralInboxForDisk(raw.snapshot) : raw.snapshot;
  if (hadInboxItems) {
    try {
      writeEncryptedJson(cacheFile, { schemaVersion: 1, savedAtMs: safeNum(raw.savedAtMs), snapshot: cleanSnap });
    } catch {
      // Non-fatal
    }
  }
  return { savedAtMs: safeNum(raw.savedAtMs), snapshot: cleanSnap };
}

export function saveSnapshotCache(snapshot, cacheFile) {
  if (!cacheFile || !snapshot || snapshot.ok !== true) return;
  try {
    const diskSnapshot = stripEphemeralInboxForDisk(snapshot);
    writeEncryptedJson(cacheFile, { schemaVersion: 1, savedAtMs: Date.now(), snapshot: diskSnapshot });
  } catch {
    // Non-fatal
  }
}

export async function collectSnapshot({
  store,
  config: configOverride,
  secrets: secretsOverride,
  prevState: prevStateOverride,
  http = httpRequest,
  forceGithub = false,
  sourceTimeoutMs = undefined,
  githubTimeoutMs = undefined,
  demoMode = false,
} = {}) {
  if (demoMode) {
    const demo = buildDemoSnapshot(PULSE_VERSION);
    return {
      ...demo,
      runtime: buildRuntimeTelemetry({ fetchMs: 1 }),
    };
  }

  const collectStartedMs = Date.now();
  const config = configOverride || store?.loadConfig();
  const secrets = secretsOverride || store?.readSecrets() || {};
  const prevState = prevStateOverride !== undefined ? prevStateOverride : loadState(store?.statePath);
  const persistSecret = store ? (updates) => store.writeSecrets(updates) : null;
  const seenSet = new Set(Array.isArray(prevState?.seenCommentIds) ? prevState.seenCommentIds : []);
  const timeoutMs = safeNum(sourceTimeoutMs) || DEFAULT_SOURCE_TIMEOUT_MS;
  const ghTimeoutMs = safeNum(githubTimeoutMs) || (sourceTimeoutMs ? timeoutMs : DEFAULT_GITHUB_TIMEOUT_MS);

  const [ghRes, pkgRes, ytRes, igRes, fbRes, ttRes, xRes, gmailRes] = await Promise.allSettled([
    withSourceTimeout(
      fetchGitHub(config, secrets, {
        http,
        prevState,
        force: Boolean(forceGithub),
        cacheFile: store?.githubCachePath || null,
        timeoutMs: Math.min(ghTimeoutMs, DEFAULT_SOURCE_TIMEOUT_MS),
      }),
      ghTimeoutMs,
      'GitHub Releases'
    ),
    withSourceTimeout(fetchPackages(config, { http, timeoutMs }), timeoutMs, 'Package Registries'),
    withSourceTimeout(fetchYouTube(config, secrets, { http, persistSecret, timeoutMs }), timeoutMs, 'YouTube'),
    withSourceTimeout(fetchInstagram(config, secrets, { http, timeoutMs }), timeoutMs, 'Instagram'),
    withSourceTimeout(fetchFacebook(config, secrets, { http, timeoutMs }), timeoutMs, 'Facebook Page'),
    withSourceTimeout(fetchTikTok(config, secrets, { http, persistSecret, timeoutMs }), timeoutMs, 'TikTok'),
    withSourceTimeout(fetchX(config, secrets, { http, persistSecret, timeoutMs }), timeoutMs, 'X / Twitter'),
    withSourceTimeout(fetchGmailSupportInbox(config, secrets, { http, persistSecret, timeoutMs }), timeoutMs, 'Gmail Support Inbox'),
  ]);

  const unpack = (res, label) => {
    if (res.status === 'fulfilled') return res.value;
    return {
      ok: false,
      timedOut: Boolean(res.reason?.timedOut),
      label,
      error: res.reason?.message || 'Request failed',
      stats: { followers: 0, views: 0, likes: 0, comments: 0, posts: 0 },
      items: [],
      comments: [],
    };
  };

  const github = unpack(ghRes, 'GitHub Releases');
  const packages = pkgRes.status === 'fulfilled'
    ? pkgRes.value
    : { ok: false, configured: false, label: 'Package Registries', stats: { totalMonthlyDownloads: 0, totalWeeklyDownloads: 0, totalDockerPulls: 0, packageCount: 0 }, items: [] };
  const youtube = unpack(ytRes, 'YouTube');
  const instagram = unpack(igRes, 'Instagram');
  const facebook = unpack(fbRes, 'Facebook Page');
  const tiktok = unpack(ttRes, 'TikTok');
  const x = unpack(xRes, 'X / Twitter');
  const gmail = gmailRes.status === 'fulfilled'
    ? gmailRes.value
    : {
        ok: false,
        configured: Boolean(secrets.GMAIL_OAUTH_REFRESH_TOKEN || secrets.GMAIL_OAUTH_ACCESS_TOKEN),
        readOnly: true,
        scope: 'https://www.googleapis.com/auth/gmail.readonly',
        label: 'Support Inbox (Gmail Read-Only)',
        error: gmailRes.reason?.message || 'Gmail request failed',
        setupHint: 'Run node scripts/oauth-gmail-readonly.mjs or click Connect Gmail (Read-Only) in Settings to authorize gmail.readonly into your encrypted local vault.',
        counts: { total: 0, p0: 0, p1: 0, p2: 0, spam: 0, promotions: 0, unread: 0 },
        items: [],
      };

  // Persist newly resolved YouTube channelId or auto-discovered Meta IDs so future refreshes skip extra lookups
  if (store && !configOverride) {
    let configDirty = false;
    const updatedCfg = {
      ...config,
      youtube: { ...(config?.youtube || {}) },
      meta: { ...(config?.meta || {}) },
    };
    if (youtube.ok && youtube.channelId && !updatedCfg.youtube.channelId) {
      updatedCfg.youtube.channelId = youtube.channelId;
      configDirty = true;
    }
    if (instagram.ok && instagram.discoveredIgUserId && !updatedCfg.meta.igUserId) {
      updatedCfg.meta.igUserId = instagram.discoveredIgUserId;
      if (instagram.handle && !updatedCfg.meta.igHandle) updatedCfg.meta.igHandle = instagram.handle;
      configDirty = true;
    }
    if (facebook.ok && facebook.discoveredFbPageId && !updatedCfg.meta.fbPageId) {
      updatedCfg.meta.fbPageId = facebook.discoveredFbPageId;
      configDirty = true;
    }
    if (configDirty) {
      try { store.saveConfig(updatedCfg); } catch { /* non-fatal */ }
    }
  }

  const funnel = await withSourceTimeout(
    fetchCustomFunnel(config, github, { http, timeoutMs }),
    timeoutMs,
    'Custom Funnel'
  ).catch(() => ({
    ok: false,
    configured: Boolean(config?.funnel?.url),
    zeroPii: true,
    label: config?.funnel?.label || 'Store & Funnel',
    ordersCount: 0,
    grossRevenueCents: 0,
    grossRevenueFormatted: '$0.00',
    checkoutClicks: 0,
    overallConversionPct: 0,
    products: [],
  }));

  const platforms = { youtube, instagram, facebook, tiktok, x, github };
  const showdown = buildVideoShowdown(platforms, config?.showdown?.pinnedGroups || []);

  const allComments = [
    ...(youtube.comments || []),
    ...(instagram.comments || []),
    ...(facebook.comments || []),
    ...(x.comments || []),
  ]
    .map((c) => ({
      ...c,
      isNew: prevState ? !seenSet.has(c.uid) && !c.isOwner : false,
    }))
    .sort((a, b) => safeTime(b.createdAt) - safeTime(a.createdAt));

  const totals = {
    views:
      safeNum(youtube.stats?.views) +
      safeNum(instagram.stats?.views) +
      safeNum(facebook.stats?.views) +
      safeNum(tiktok.stats?.views) +
      safeNum(x.stats?.views),
    likes:
      safeNum(youtube.stats?.likes) +
      safeNum(instagram.stats?.likes) +
      safeNum(facebook.stats?.likes) +
      safeNum(tiktok.stats?.likes) +
      safeNum(x.stats?.likes),
    comments: allComments.filter((c) => !c.isOwner).length,
    followers:
      safeNum(youtube.stats?.followers) +
      safeNum(instagram.stats?.followers) +
      safeNum(facebook.stats?.followers) +
      safeNum(tiktok.stats?.followers) +
      safeNum(x.stats?.followers) +
      safeNum(github.stats?.followers),
    githubDownloads: safeNum(github.stats?.totalDownloads),
    githubInstallerDownloads: safeNum(github.stats?.installerDownloads),
    githubHumanInstalls: safeNum(github.stats?.estHumanInstalls),
    githubAssetHitsFiltered: safeNum(github.stats?.estHumanInstalls),
    githubUniqueVisitors14d: safeNum(github.traffic?.uniqueVisitors14d),
    githubTrafficViews14d: safeNum(github.traffic?.views14d),
    githubTrafficAvailable: Boolean(github.traffic?.available),
    githubStars: safeNum(github.stats?.totalStars),
    packageMonthlyDownloads: safeNum(packages.stats?.totalMonthlyDownloads),
    revenueOrders: safeNum(funnel.ordersCount),
    revenueCents: safeNum(funnel.grossRevenueCents),
  };

  const deltas = prevState
    ? {
        views: totals.views - safeNum(prevState.totals?.views),
        likes: totals.likes - safeNum(prevState.totals?.likes),
        comments: allComments.filter((c) => c.isNew).length,
        followers: totals.followers - safeNum(prevState.totals?.followers),
        githubDownloads:
          prevState.totals?.githubDownloads !== undefined || prevState.github?.totalDownloads !== undefined
            ? totals.githubDownloads - safeNum(prevState.totals?.githubDownloads ?? prevState.github?.totalDownloads)
            : 0,
        githubInstallerDownloads:
          prevState.totals?.githubInstallerDownloads !== undefined || prevState.github?.installerDownloads !== undefined
            ? totals.githubInstallerDownloads - safeNum(prevState.totals?.githubInstallerDownloads ?? prevState.github?.installerDownloads)
            : 0,
        githubHumanInstalls:
          prevState.totals?.githubHumanInstalls !== undefined || prevState.github?.estHumanInstalls !== undefined
            ? totals.githubHumanInstalls - safeNum(prevState.totals?.githubHumanInstalls ?? prevState.github?.estHumanInstalls)
            : 0,
        githubStars:
          prevState.totals?.githubStars !== undefined || prevState.github?.totalStars !== undefined
            ? totals.githubStars - safeNum(prevState.totals?.githubStars ?? prevState.github?.totalStars)
            : 0,
        revenueOrders:
          prevState.totals?.revenueOrders !== undefined || prevState.revenue?.ordersCount !== undefined
            ? totals.revenueOrders - safeNum(prevState.totals?.revenueOrders ?? prevState.revenue?.ordersCount)
            : 0,
        revenueCents:
          prevState.totals?.revenueCents !== undefined || prevState.revenue?.grossRevenueCents !== undefined
            ? totals.revenueCents - safeNum(prevState.totals?.revenueCents ?? prevState.revenue?.grossRevenueCents)
            : 0,
      }
    : {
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
      };

  const hasNewActivity =
    deltas.comments > 0 ||
    deltas.likes > 0 ||
    deltas.followers > 0 ||
    deltas.githubDownloads > 0 ||
    deltas.githubStars > 0 ||
    deltas.revenueOrders > 0 ||
    deltas.views >= 10;

  const quickLinks = [];
  if (config?.github?.owner) {
    quickLinks.push({ label: `GitHub @${config.github.owner}`, url: `https://github.com/${encodeURIComponent(config.github.owner)}` });
  }
  if (youtube.channelId) {
    quickLinks.push({ label: 'YouTube Studio Comments', url: youtube.url });
    quickLinks.push({ label: 'YouTube Held Comments', url: youtube.heldUrl });
  }
  if (config?.meta?.fbPageId || config?.meta?.igUserId) {
    quickLinks.push({ label: 'Meta Business Inbox', url: 'https://business.facebook.com/latest/inbox/all' });
  }
  if (config?.tiktok?.handle || secrets.TIKTOK_REFRESH_TOKEN) {
    quickLinks.push({ label: 'TikTok Studio', url: 'https://www.tiktok.com/tiktokstudio/comment' });
  }
  if (config?.x?.handle || secrets.X_OAUTH2_ACCESS_TOKEN || secrets.X_OAUTH2_REFRESH_TOKEN) {
    quickLinks.push({ label: 'X Notifications', url: 'https://x.com/notifications' });
  }

  const ytHeldItems = (youtube.heldComments || []).map((hc) => {
    const text = String(hc.text || '');
    const isP0Escalation = /\b(?:vulnerability|cve-\d{4}-\d+|exploit|dmca|lawsuit|attorney|lawyer|data\s+breach|key\s+leak)\b/i.test(text);
    return {
      uid: `yt_held:${hc.id}`,
      id: hc.id,
      source: 'youtube_held',
      sourceLabel: 'YouTube Held',
      priority: isP0Escalation ? 'P0' : 'P1',
      priorityLabel: isP0Escalation ? 'P0 Red-Zone' : 'P1 High-Touch',
      category: isP0Escalation ? 'Security / Legal Claim' : 'YouTube Moderation',
      folder: 'HELD',
      unread: true,
      from: hc.author || 'Viewer',
      subject: `Held comment on ${hc.postTitle || 'YouTube Video'}`,
      snippet: text.slice(0, 220),
      receivedAt: hc.createdAt || '',
      url: hc.postUrl || youtube.heldUrl || 'https://studio.youtube.com',
    };
  });

  const priorityOrder = { P0: 0, P1: 1, P2: 2, NOISE: 3 };
  const supportItems = [...(gmail.items || []), ...ytHeldItems].sort((a, b) => {
    const pa = priorityOrder[a.priority] ?? 9;
    const pb = priorityOrder[b.priority] ?? 9;
    if (pa !== pb) return pa - pb;
    return safeTime(b.receivedAt) - safeTime(a.receivedAt);
  });

  const supportInbox = {
    ok: Boolean(gmail.ok),
    readOnly: true,
    gmailConfigured: Boolean(gmail.configured),
    gmailError: gmail.error || '',
    youtubeHeldAuthorized: Boolean(youtube.heldCommentsAuthorized),
    youtubeHeldStatus: youtube.heldCommentsStatus || 'oauth_required',
    setupHint: gmail.setupHint || '',
    counts: {
      total: supportItems.length,
      p0: supportItems.filter((i) => i.priority === 'P0').length,
      p1: supportItems.filter((i) => i.priority === 'P1').length,
      p2: supportItems.filter((i) => i.priority === 'P2').length,
      noise: supportItems.filter((i) => i.priority === 'NOISE').length,
      gmailTotal: (gmail.items || []).length,
      youtubeHeld: ytHeldItems.length,
      spam: supportItems.filter((i) => i.folder === 'SPAM').length,
      promotions: supportItems.filter((i) => i.folder === 'PROMOTIONS').length,
      unread: supportItems.filter((i) => i.unread).length,
    },
    items: supportItems,
  };

  const githubHistory = Array.isArray(prevState?.github?.history)
    ? prevState.github.history.slice(-14).map((h) => ({
        date: String(h.date || ''),
        raw: safeNum(h.raw),
        installer: safeNum(h.installer),
        human: safeNum(h.human),
      }))
    : [];
  if (github && typeof github === 'object' && !Array.isArray(github.history)) {
    github.history = githubHistory;
  }

  return {
    ok: true,
    demoMode: false,
    version: PULSE_VERSION,
    brandName: config?.brandName || 'My Studio',
    brandTagline: config?.brandTagline || 'Local-first release & channel stats',
    needsOnboarding: store ? !store.hasAnySourceConfigured(config) && !config?.ui?.onboardingCompleted : false,
    checkedAt: new Date().toISOString(),
    hasBaseline: Boolean(prevState),
    baselineSavedAt: prevState?.savedAt || null,
    hasNewActivity,
    runtime: buildRuntimeTelemetry({ fetchMs: Math.max(1, Date.now() - collectStartedMs) }),
    totals,
    deltas,
    platforms,
    packages,
    funnel,
    showdown,
    comments: allComments,
    supportInbox,
    quickLinks,
  };
}

export function createSnapshotCacheController({
  store,
  collectFn = collectSnapshot,
  freshTtlMs = DEFAULT_SNAPSHOT_FRESH_TTL_MS,
  defaultDemoMode = false,
} = {}) {
  let demoMode = Boolean(defaultDemoMode);
  let cachedEntry = demoMode ? null : loadSnapshotCache(store?.snapshotCachePath);
  let refreshPromise = null;

  function setDemoMode(enabled) {
    demoMode = Boolean(enabled);
    if (!demoMode) {
      cachedEntry = loadSnapshotCache(store?.snapshotCachePath);
    }
  }

  function isDemoMode() {
    return demoMode;
  }

  function invalidate() {
    cachedEntry = null;
  }

  async function runRefresh({ forceGithub = false } = {}) {
    if (demoMode) {
      return buildDemoSnapshot(PULSE_VERSION);
    }
    if (refreshPromise) return refreshPromise;
    refreshPromise = (async () => {
      const snap = await collectFn({ store, forceGithub });
      if (snap.ok && !snap.hasBaseline && !snap.needsOnboarding && store?.statePath) {
        saveState(snap, store.statePath);
        snap.hasBaseline = true;
      }
      if (snap.ok && store?.snapshotCachePath) {
        saveSnapshotCache(snap, store.snapshotCachePath);
      }
      cachedEntry = { savedAtMs: Date.now(), snapshot: snap };
      return snap;
    })().finally(() => {
      refreshPromise = null;
    });
    return refreshPromise;
  }

  async function getSnapshot({ force = false } = {}) {
    if (demoMode) {
      return { ...buildDemoSnapshot(PULSE_VERSION), cache: { status: 'demo', revalidating: false } };
    }
    if (force) {
      const fresh = await runRefresh({ forceGithub: true });
      return { ...fresh, cache: { status: 'refreshed', revalidating: false } };
    }
    if (cachedEntry?.snapshot) {
      const ageMs = Math.max(0, Date.now() - cachedEntry.savedAtMs);
      const isFresh = ageMs < freshTtlMs && !cachedEntry.snapshot.supportInbox?.ephemeralRamOnly;
      if (!isFresh) {
        runRefresh({ forceGithub: false }).catch(() => {});
      }
      return {
        ...cachedEntry.snapshot,
        cache: { status: isFresh ? 'hit' : 'stale', ageMs, revalidating: !isFresh || Boolean(refreshPromise) },
      };
    }
    const fresh = await runRefresh({ forceGithub: false });
    return { ...fresh, cache: { status: 'miss', revalidating: false } };
  }

  return {
    getSnapshot,
    runRefresh,
    invalidate,
    setDemoMode,
    isDemoMode,
    hasCachedSnapshot: () => Boolean(cachedEntry?.snapshot),
  };
}

function badInput(msg) {
  return Object.assign(new Error(msg), { statusCode: 400 });
}

export async function replyToOfficialComment({ store, secrets: secretsOverride, platform, commentId, message, http = httpRequest }) {
  const cleanMsg = String(message || '').trim().slice(0, 1000);
  const cid = String(commentId || '').trim();
  if (!cleanMsg) throw badInput('Reply text cannot be empty.');
  if (!cid || !/^[a-zA-Z0-9_.-]+$/.test(cid)) throw badInput('Invalid comment ID.');

  const secrets = secretsOverride || store?.readSecrets() || {};
  const persistSecret = store ? (u) => store.writeSecrets(u) : null;
  const metaToken = String(secrets.META_PAGE_ACCESS_TOKEN || '').trim();

  if (platform === 'instagram') {
    if (!metaToken) throw new Error('META_PAGE_ACCESS_TOKEN not configured in local vault.');
    const body = new URLSearchParams({ message: cleanMsg, access_token: metaToken }).toString();
    const res = await http(`https://graph.facebook.com/v22.0/${encodeURIComponent(cid)}/replies`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
      timeoutMs: 12000,
    });
    if (!res.ok) throw new Error(res.json?.error?.message || `Instagram reply HTTP ${res.status}`);
    return { ok: true, replyId: res.json?.id || null };
  }

  if (platform === 'facebook') {
    if (!metaToken) throw new Error('META_PAGE_ACCESS_TOKEN not configured in local vault.');
    const body = new URLSearchParams({ message: cleanMsg, access_token: metaToken }).toString();
    const res = await http(`https://graph.facebook.com/v22.0/${encodeURIComponent(cid)}/comments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
      timeoutMs: 12000,
    });
    if (!res.ok) throw new Error(res.json?.error?.message || `Facebook reply HTTP ${res.status}`);
    return { ok: true, replyId: res.json?.id || null };
  }

  if (platform === 'x') {
    if (!/^\d+$/.test(cid)) throw badInput('Invalid X post ID (expected numeric tweet ID).');
    let xToken = await getXAccessToken(secrets, { forceRefresh: false, http, persistSecret });
    if (!xToken) throw new Error('X OAuth2 credentials not configured in local vault.');
    const payload = JSON.stringify({ text: cleanMsg.slice(0, 280), reply: { in_reply_to_tweet_id: cid } });
    let res = await http('https://api.x.com/2/tweets', {
      method: 'POST',
      headers: { Authorization: `Bearer ${xToken}`, 'Content-Type': 'application/json' },
      body: payload,
      timeoutMs: 12000,
    });
    if (res.status === 401 && secrets.X_CLIENT_ID && secrets.X_CLIENT_SECRET && secrets.X_OAUTH2_REFRESH_TOKEN) {
      xToken = await getXAccessToken(secrets, { forceRefresh: true, http, persistSecret });
      res = await http('https://api.x.com/2/tweets', {
        method: 'POST',
        headers: { Authorization: `Bearer ${xToken}`, 'Content-Type': 'application/json' },
        body: payload,
        timeoutMs: 12000,
      });
    }
    if (!res.ok) throw new Error(res.json?.detail || res.json?.title || `X reply HTTP ${res.status}`);
    return { ok: true, replyId: res.json?.data?.id || null };
  }

  throw badInput(`Direct API reply is not enabled for platform "${platform}".`);
}
