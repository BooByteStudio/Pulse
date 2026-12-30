// GitHub REST API v3 provider for public releases, asset classification, PR status, and ETag caching.
import fs from 'node:fs';
import path from 'node:path';
import { httpRequest, safeNum, safeTime } from '../http-client.mjs';

export const GITHUB_CACHE_TTL_MS = 5 * 60 * 1000;
export const GITHUB_CACHE_SCHEMA_VERSION = 5;
export const GITHUB_TRAFFIC_SCOPE_HINT =
  'Use a Fine-Grained PAT: Selected repos + Administration: Read-only + short expiry (zero write access)';

export function isInstallerAsset(name) {
  const s = String(name || '').trim().toLowerCase();
  if (!s) return false;
  if (/(checksum|sha256|sha512|md5|manifest|blockmap|latest\.ya?ml|signatures?)/i.test(s)) {
    return false;
  }
  return /\.(exe|msi|msix|apk|aab|dmg|pkg|appimage|deb|rpm|flatpak|snap|zip|tar\.gz|tgz|tar\.xz|7z)$/i.test(s);
}

export function classifyAssetKind(name) {
  const lower = String(name || '').trim().toLowerCase();
  if (lower.endsWith('.exe')) return 'exe';
  if (lower.endsWith('.msi')) return 'msi';
  if (lower.endsWith('.msix')) return 'msix';
  if (lower.endsWith('.apk')) return 'apk';
  if (lower.endsWith('.aab')) return 'aab';
  if (lower.endsWith('.dmg') || lower.endsWith('.pkg')) return 'mac';
  if (lower.endsWith('.appimage') || lower.endsWith('.deb') || lower.endsWith('.rpm')) return 'linux';
  if (lower.endsWith('.zip') || lower.endsWith('.tar.gz') || lower.endsWith('.tgz') || lower.endsWith('.7z')) return 'archive';
  if (isInstallerAsset(lower)) return 'other';
  return 'checksum';
}

export function estimateHumanInstalls(downloads, isInstaller, crawlerHitsPerAsset = 3) {
  if (!isInstaller) return 0;
  const discount = Math.max(0, Math.round(safeNum(crawlerHitsPerAsset)));
  return Math.max(0, safeNum(downloads) - discount);
}

function normalizePrLabels(rawLabels) {
  if (!Array.isArray(rawLabels)) return [];
  const seen = new Set();
  const out = [];
  for (const entry of rawLabels) {
    const name = typeof entry === 'string' ? entry.trim() : String(entry?.name || '').trim();
    if (!name) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(name);
  }
  return out;
}

export function parseTrackedPr(prJson, repoSlug = '') {
  const number = safeNum(prJson?.number);
  const titleStr = String(prJson?.title || `PR #${number}`);
  const mergedAt = prJson?.merged_at || prJson?.pull_request?.merged_at || '';
  const isMerged = Boolean(prJson?.merged || mergedAt);
  let status = 'Open';
  if (isMerged) status = 'Merged';
  else if (prJson?.state === 'closed') status = 'Closed';
  else if (prJson?.draft) status = 'Draft';
  const labels = normalizePrLabels(prJson?.labels);
  const pipelinePassed = labels.some((l) => /passed|approved|ready/i.test(l));
  return {
    ok: true,
    repo: repoSlug,
    number,
    status,
    labels,
    pipelinePassed,
    title: titleStr,
    url: String(prJson?.html_url || `https://github.com/${repoSlug}/pull/${number}`),
    updatedAt: String(prJson?.updated_at || ''),
    mergedAt: String(mergedAt || ''),
  };
}

function loadDiskCache(cacheFile) {
  if (!cacheFile) return { schemaVersion: GITHUB_CACHE_SCHEMA_VERSION, urls: {}, snapshot: null, snapshotSavedAt: 0 };
  try {
    if (!fs.existsSync(cacheFile)) {
      return { schemaVersion: GITHUB_CACHE_SCHEMA_VERSION, urls: {}, snapshot: null, snapshotSavedAt: 0 };
    }
    const raw = JSON.parse(fs.readFileSync(cacheFile, 'utf8').replace(/^\uFEFF/, ''));
    if (safeNum(raw?.schemaVersion) !== GITHUB_CACHE_SCHEMA_VERSION) {
      return { schemaVersion: GITHUB_CACHE_SCHEMA_VERSION, urls: {}, snapshot: null, snapshotSavedAt: 0 };
    }
    return {
      schemaVersion: GITHUB_CACHE_SCHEMA_VERSION,
      urls: raw?.urls && typeof raw.urls === 'object' ? raw.urls : {},
      snapshot: raw?.snapshot || null,
      snapshotSavedAt: safeNum(raw?.snapshotSavedAt),
    };
  } catch {
    return { schemaVersion: GITHUB_CACHE_SCHEMA_VERSION, urls: {}, snapshot: null, snapshotSavedAt: 0 };
  }
}

function saveDiskCache(cacheFile, cache) {
  if (!cacheFile) return;
  try {
    fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
    fs.writeFileSync(cacheFile, JSON.stringify(cache, null, 2) + '\n', 'utf8');
  } catch {
    // Non-fatal
  }
}

async function githubGetJson(url, { headers, http, cache, timeoutMs }) {
  const entry = cache.urls[url];
  const reqHeaders = { ...headers };
  if (entry?.etag) {
    reqHeaders['If-None-Match'] = entry.etag;
  }
  const res = await http(url, { headers: reqHeaders, timeoutMs });
  const rateLimitRemaining = res.headers?.['x-ratelimit-remaining'] !== undefined
    ? Number(res.headers['x-ratelimit-remaining'])
    : null;
  if (res.status === 304 && entry && entry.data !== undefined) {
    return { ok: true, status: 304, json: entry.data, fromCache: true, rateLimited: false, rateLimitRemaining };
  }
  if ((res.status === 403 || res.status === 429) && entry && entry.data !== undefined) {
    return { ok: true, status: res.status, json: entry.data, fromCache: true, rateLimited: true, rateLimitRemaining: 0 };
  }
  if (res.ok && res.json !== null && res.json !== undefined) {
    cache.urls[url] = {
      etag: res.headers?.etag || entry?.etag || '',
      data: res.json,
      cachedAt: Date.now(),
    };
    return { ok: true, status: res.status, json: res.json, fromCache: false, rateLimited: false, rateLimitRemaining };
  }
  return {
    ok: false,
    status: res.status,
    json: res.json,
    fromCache: false,
    rateLimited: res.status === 403 || res.status === 429,
    rateLimitRemaining,
  };
}

function computeHistoryDeltas(stats, prevState) {
  const history = Array.isArray(prevState?.github?.history) ? prevState.github.history : [];
  const today = new Date().toISOString().slice(0, 10);
  const past = history
    .filter((h) => h && h.date && h.date < today)
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));

  const dayAgo = past.length > 0 ? past[past.length - 1] : null;
  const sevenDaysMs = 7 * 86400000;
  const nowMs = Date.now();
  const weekEntry = past.find((h) => nowMs - safeTime(`${h.date}T00:00:00Z`) <= sevenDaysMs) || past[0] || null;

  return {
    delta24hRaw: dayAgo ? stats.totalDownloads - safeNum(dayAgo.raw) : null,
    delta24hInstaller: dayAgo ? stats.installerDownloads - safeNum(dayAgo.installer) : null,
    delta7dRaw: weekEntry ? stats.totalDownloads - safeNum(weekEntry.raw) : null,
    delta7dInstaller: weekEntry ? stats.installerDownloads - safeNum(weekEntry.installer) : null,
  };
}

function applyRepoDeltas(repos, prevState) {
  const prevByRepo = prevState?.github?.byRepo || {};
  return repos.map((r) => {
    const prev = prevByRepo[r.repo];
    return {
      ...r,
      deltaRaw: prev ? safeNum(r.totalDownloads) - safeNum(prev.raw) : 0,
      deltaInstaller: prev ? safeNum(r.installerDownloads) - safeNum(prev.installer) : 0,
      deltaHuman: prev ? safeNum(r.estHumanInstalls) - safeNum(prev.human) : 0,
    };
  });
}

export async function fetchGitHub(config, secrets = {}, opts = {}) {
  const owner = String(config?.github?.owner || '').trim().replace(/^@+/, '');
  const emptyStats = {
    followers: 0,
    totalDownloads: 0,
    latestDownloads: 0,
    installerDownloads: 0,
    estHumanInstalls: 0,
    totalStars: 0,
    totalForks: 0,
    totalWatchers: 0,
    totalOpenIssues: 0,
    totalReleases: 0,
    activeRepos: 0,
  };

  const emptyTraffic = {
    available: false,
    trafficUnavailable: true,
    reason: 'unconfigured',
    scopeHint: GITHUB_TRAFFIC_SCOPE_HINT,
    views14d: 0,
    uniqueVisitors14d: 0,
    clones14d: 0,
    uniqueCloners14d: 0,
    topReferrers: [],
  };

  if (!owner) {
    return {
      ok: false,
      unconfigured: true,
      label: 'GitHub Releases',
      handle: 'Not configured',
      url: 'https://github.com',
      error: 'Add your GitHub username or org in Setup to track releases, stars, asset hits, and 14-day repo traffic.',
      scopeHint: GITHUB_TRAFFIC_SCOPE_HINT,
      stats: emptyStats,
      traffic: emptyTraffic,
      repos: [],
      trackedPrs: [],
      historyDeltas: { delta24hRaw: null, delta24hInstaller: null, delta7dRaw: null, delta7dInstaller: null },
      items: [],
      comments: [],
    };
  }

  const http = opts.http || httpRequest;
  const prevState = opts.prevState || null;
  const force = Boolean(opts.force);
  const timeoutMs = safeNum(opts.timeoutMs || 4500);
  const ttlMs = safeNum(opts.ttlMs || GITHUB_CACHE_TTL_MS);
  const cacheFile = opts.cacheFile || null;
  const crawlerHits = safeNum(config?.github?.crawlerHitsPerAsset ?? 3);
  const ghToken = String(secrets.GITHUB_TOKEN || '').trim();
  const cache = loadDiskCache(cacheFile);

  if (
    !force &&
    !ghToken &&
    cache.snapshot &&
    cache.snapshot.owner?.toLowerCase() === owner.toLowerCase() &&
    Date.now() - cache.snapshotSavedAt < ttlMs
  ) {
    return {
      ...cache.snapshot,
      fromCache: true,
      repos: applyRepoDeltas(cache.snapshot.repos || [], prevState),
      historyDeltas: computeHistoryDeltas(cache.snapshot.stats || emptyStats, prevState),
    };
  }

  const headers = {
    'User-Agent': 'BooByte-Pulse/1.1.1',
    Accept: 'application/vnd.github+json',
  };
  if (ghToken) headers.Authorization = `Bearer ${ghToken}`;

  let rateLimited = false;
  let fromCacheAny = false;
  let minRateLimitRemaining = null;
  const trackRate = (res) => {
    if (Number.isFinite(res?.rateLimitRemaining)) {
      minRateLimitRemaining = minRateLimitRemaining === null
        ? res.rateLimitRemaining
        : Math.min(minRateLimitRemaining, res.rateLimitRemaining);
    }
  };

  const prRepos = Array.isArray(config?.github?.prRepos) ? config.github.prRepos : [];

  const [userRes, reposListRes, ...prSearchResults] = await Promise.all([
    githubGetJson(`https://api.github.com/users/${encodeURIComponent(owner)}`, { headers, http, cache, timeoutMs }).catch(() => ({ ok: false, status: 0 })),
    githubGetJson(`https://api.github.com/users/${encodeURIComponent(owner)}/repos?per_page=100&type=owner&sort=updated`, { headers, http, cache, timeoutMs }).catch(() => ({ ok: false, status: 0 })),
    ...prRepos.map((prRepo) =>
      githubGetJson(
        `https://api.github.com/search/issues?q=repo:${encodeURIComponent(prRepo)}+type:pr+author:${encodeURIComponent(owner)}&sort=updated&order=desc&per_page=10`,
        { headers, http, cache, timeoutMs }
      )
        .then((res) => ({ prRepo, res }))
        .catch(() => ({ prRepo, res: { ok: false, status: 0 } }))
    ),
  ]);

  if (userRes.rateLimited || reposListRes.rateLimited) rateLimited = true;
  if (userRes.fromCache || reposListRes.fromCache) fromCacheAny = true;
  trackRate(userRes);
  trackRate(reposListRes);

  if (!userRes.ok && !reposListRes.ok && cache.snapshot && cache.snapshot.owner?.toLowerCase() === owner.toLowerCase()) {
    return {
      ...cache.snapshot,
      fromCache: true,
      rateLimited,
      repos: applyRepoDeltas(cache.snapshot.repos || [], prevState),
      historyDeltas: computeHistoryDeltas(cache.snapshot.stats || emptyStats, prevState),
    };
  }

  const followers = userRes.ok ? safeNum(userRes.json?.followers) : 0;
  const ownerRepos = reposListRes.ok && Array.isArray(reposListRes.json) ? reposListRes.json : [];
  const metaByRepo = new Map();
  for (const r of ownerRepos) {
    if (r?.name) metaByRepo.set(String(r.name).toLowerCase(), r);
  }

  const explicitRepos = Array.isArray(config?.github?.repos) ? config.github.repos.filter(Boolean) : [];
  const maxAutoRepos = ghToken ? 12 : 8;
  const targetRepoNames = explicitRepos.length > 0
    ? explicitRepos
    : ownerRepos
        .filter((r) => !r.fork && !r.archived)
        .sort((a, b) => (safeNum(b.stargazers_count) - safeNum(a.stargazers_count)) || (safeTime(b.pushed_at) - safeTime(a.pushed_at)))
        .slice(0, maxAutoRepos)
        .map((r) => r.name);

  const repoResults = await Promise.all(
    targetRepoNames.map(async (repoName) => {
      let meta = metaByRepo.get(String(repoName).toLowerCase());
      if (!meta && explicitRepos.length > 0 && explicitRepos.length <= 6) {
        const singleMetaRes = await githubGetJson(
          `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repoName)}`,
          { headers, http, cache, timeoutMs }
        ).catch(() => ({ ok: false }));
        if (singleMetaRes.ok && singleMetaRes.json) meta = singleMetaRes.json;
      }
      const engagement = {
        stars: safeNum(meta?.stargazers_count),
        forks: safeNum(meta?.forks_count),
        watchers: safeNum(meta?.subscribers_count ?? meta?.watchers_count),
        openIssues: safeNum(meta?.open_issues_count),
        language: String(meta?.language || ''),
        description: String(meta?.description || '').slice(0, 120),
      };
      const repoUrl = `https://github.com/${owner}/${repoName}`;
      try {
        const res = await githubGetJson(
          `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repoName)}/releases?per_page=100`,
          { headers, http, cache, timeoutMs }
        );
        if (res.rateLimited) rateLimited = true;
        if (res.fromCache) fromCacheAny = true;
        trackRate(res);
        if (!res.ok || !Array.isArray(res.json)) {
          return {
            ok: false,
            status: 'error',
            owner,
            repo: repoName,
            url: repoUrl,
            error: res.json?.message || `GitHub HTTP ${res.status}`,
            ...engagement,
            releasesCount: 0,
            latestTag: '-',
            latestPublishedAt: '',
            latestDownloads: 0,
            latestInstallerDownloads: 0,
            latestEstHumanInstalls: 0,
            totalDownloads: 0,
            installerDownloads: 0,
            estHumanInstalls: 0,
            assetBreakdown: { exe: 0, msi: 0, msix: 0, apk: 0, aab: 0, mac: 0, linux: 0, archive: 0, other: 0, checksum: 0 },
            latestAssets: [],
          };
        }

        const releases = res.json.filter((r) => !r.draft);
        let totalDownloads = 0;
        let installerDownloads = 0;
        let estHumanInstalls = 0;
        let latestDownloads = 0;
        let latestInstallerDownloads = 0;
        let latestEstHumanInstalls = 0;
        const assetBreakdown = { exe: 0, msi: 0, msix: 0, apk: 0, aab: 0, mac: 0, linux: 0, archive: 0, other: 0, checksum: 0 };
        const latestAssets = [];

        for (let i = 0; i < releases.length; i += 1) {
          const assets = Array.isArray(releases[i].assets) ? releases[i].assets : [];
          for (const a of assets) {
            const dl = safeNum(a.download_count);
            const name = String(a.name || 'asset');
            const isInst = isInstallerAsset(name);
            const kind = classifyAssetKind(name);
            const estHuman = estimateHumanInstalls(dl, isInst, crawlerHits);

            totalDownloads += dl;
            if (isInst) {
              installerDownloads += dl;
              estHumanInstalls += estHuman;
            }
            if (kind in assetBreakdown) assetBreakdown[kind] += dl;

            if (i === 0) {
              latestDownloads += dl;
              if (isInst) {
                latestInstallerDownloads += dl;
                latestEstHumanInstalls += estHuman;
              }
              latestAssets.push({
                name,
                kind,
                isInstaller: isInst,
                downloadCount: dl,
                estHumanInstalls: estHuman,
              });
            }
          }
        }

        const latest = releases[0] || null;
        return {
          ok: true,
          status: releases.length > 0 ? 'live' : 'no-releases',
          owner,
          repo: repoName,
          url: latest?.html_url || repoUrl,
          ...engagement,
          releasesCount: releases.length,
          latestTag: latest?.tag_name || '-',
          latestPublishedAt: latest?.published_at || '',
          latestDownloads,
          latestInstallerDownloads,
          latestEstHumanInstalls,
          totalDownloads,
          installerDownloads,
          estHumanInstalls,
          assetBreakdown,
          latestAssets,
        };
      } catch (err) {
        return {
          ok: false,
          status: 'error',
          owner,
          repo: repoName,
          url: repoUrl,
          error: err?.message || 'GitHub request failed',
          ...engagement,
          releasesCount: 0,
          latestTag: '-',
          latestPublishedAt: '',
          latestDownloads: 0,
          latestInstallerDownloads: 0,
          latestEstHumanInstalls: 0,
          totalDownloads: 0,
          installerDownloads: 0,
          estHumanInstalls: 0,
          assetBreakdown: { exe: 0, msi: 0, msix: 0, apk: 0, aab: 0, mac: 0, linux: 0, archive: 0, other: 0, checksum: 0 },
          latestAssets: [],
        };
      }
    })
  );

  // Sort repos with releases & highest downloads first
  repoResults.sort((a, b) =>
    (b.totalDownloads - a.totalDownloads) ||
    (b.releasesCount - a.releasesCount) ||
    (b.stars - a.stars)
  );

  // Optional GitHub Repo Traffic API (/traffic/views, /traffic/clones, /traffic/popular/referrers)
  // Recommended: Fine-Grained PAT (Selected repos + Administration: Read-only + Metadata: Read-only + short expiry, zero write access).
  // Degrades cleanly with trafficUnavailable=true and scopeHint if unauthenticated or 403.
  const trafficByRepo = new Map();
  let trafficSummary = {
    available: false,
    trafficUnavailable: true,
    reason: ghToken ? 'no_repos' : 'token_required',
    scopeHint: GITHUB_TRAFFIC_SCOPE_HINT,
    views14d: 0,
    uniqueVisitors14d: 0,
    clones14d: 0,
    uniqueCloners14d: 0,
    topReferrers: [],
  };

  if (ghToken && repoResults.length > 0) {
    const trafficTargets = repoResults.filter((r) => r.ok).slice(0, 6);
    const referrerMap = new Map();
    let anyTrafficOk = false;
    let sawForbidden = false;

    const recordRepoTraffic = (repoName, viewsRes, clonesRes, refRes) => {
      if (!viewsRes?.ok || !viewsRes.json) return;
      const repoTraffic = {
        available: true,
        views14d: safeNum(viewsRes.json.count),
        uniqueVisitors14d: safeNum(viewsRes.json.uniques),
        clones14d: clonesRes?.ok ? safeNum(clonesRes.json?.count) : 0,
        uniqueCloners14d: clonesRes?.ok ? safeNum(clonesRes.json?.uniques) : 0,
      };
      trafficByRepo.set(repoName.toLowerCase(), repoTraffic);
      anyTrafficOk = true;
      trafficSummary.views14d += repoTraffic.views14d;
      trafficSummary.uniqueVisitors14d += repoTraffic.uniqueVisitors14d;
      trafficSummary.clones14d += repoTraffic.clones14d;
      trafficSummary.uniqueCloners14d += repoTraffic.uniqueCloners14d;

      if (refRes?.ok && Array.isArray(refRes.json)) {
        for (const ref of refRes.json) {
          const name = String(ref?.referrer || '').trim();
          if (!name) continue;
          const prev = referrerMap.get(name) || { referrer: name, count: 0, uniques: 0 };
          prev.count += safeNum(ref.count);
          prev.uniques += safeNum(ref.uniques);
          referrerMap.set(name, prev);
        }
      }
    };

    if (trafficTargets.length > 0) {
      // Probe first repo sequentially so tokens without Administration: Read-only short-circuit in 1 call (zero wasted quota)
      const firstRepo = trafficTargets[0];
      const firstBase = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(firstRepo.repo)}/traffic`;
      const firstViewsRes = await githubGetJson(`${firstBase}/views`, { headers, http, cache, timeoutMs }).catch(() => ({ ok: false, status: 0 }));
      trackRate(firstViewsRes);
      if (firstViewsRes.rateLimited && firstViewsRes.status === 429) rateLimited = true;
      if (firstViewsRes.status === 401 || firstViewsRes.status === 403) {
        sawForbidden = true;
      } else {
        // Probe passed: fetch first repo's clones/referrers AND all remaining repos (2..N) concurrently in 1 parallel wave
        const firstRestPromise = firstViewsRes.ok && firstViewsRes.json
          ? Promise.all([
              githubGetJson(`${firstBase}/clones`, { headers, http, cache, timeoutMs }).catch(() => ({ ok: false, status: 0 })),
              githubGetJson(`${firstBase}/popular/referrers`, { headers, http, cache, timeoutMs }).catch(() => ({ ok: false, status: 0 })),
            ]).then(([clonesRes, refRes]) => {
              trackRate(clonesRes);
              trackRate(refRes);
              recordRepoTraffic(firstRepo.repo, firstViewsRes, clonesRes, refRes);
            })
          : Promise.resolve();

        const otherPromises = trafficTargets.slice(1).map(async (r) => {
          const baseTraffic = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(r.repo)}/traffic`;
          const [viewsRes, clonesRes, refRes] = await Promise.all([
            githubGetJson(`${baseTraffic}/views`, { headers, http, cache, timeoutMs }).catch(() => ({ ok: false, status: 0 })),
            githubGetJson(`${baseTraffic}/clones`, { headers, http, cache, timeoutMs }).catch(() => ({ ok: false, status: 0 })),
            githubGetJson(`${baseTraffic}/popular/referrers`, { headers, http, cache, timeoutMs }).catch(() => ({ ok: false, status: 0 })),
          ]);
          trackRate(viewsRes);
          trackRate(clonesRes);
          trackRate(refRes);
          if (viewsRes.rateLimited && viewsRes.status === 429) rateLimited = true;
          if (viewsRes.status === 401 || viewsRes.status === 403) {
            sawForbidden = true;
            return;
          }
          recordRepoTraffic(r.repo, viewsRes, clonesRes, refRes);
        });

        await Promise.all([firstRestPromise, ...otherPromises]);
      }
    }

    if (anyTrafficOk) {
      trafficSummary.available = true;
      trafficSummary.trafficUnavailable = false;
      trafficSummary.reason = '';
      trafficSummary.scopeHint = '';
      trafficSummary.topReferrers = [...referrerMap.values()]
        .sort((a, b) => (b.uniques - a.uniques) || (b.count - a.count))
        .slice(0, 8);
    } else if (sawForbidden) {
      trafficSummary.reason = 'push_scope_required';
      trafficSummary.scopeHint = GITHUB_TRAFFIC_SCOPE_HINT;
    } else {
      trafficSummary.reason = 'unavailable';
      trafficSummary.scopeHint = GITHUB_TRAFFIC_SCOPE_HINT;
    }
  }

  for (const r of repoResults) {
    const t = trafficByRepo.get(String(r.repo || '').toLowerCase());
    r.traffic = t || { available: false, views14d: 0, uniqueVisitors14d: 0, clones14d: 0, uniqueCloners14d: 0 };
  }

  const trackedPrs = [];
  for (const { prRepo, res } of prSearchResults) {
    if (res.rateLimited) rateLimited = true;
    if (res.fromCache) fromCacheAny = true;
    const items = res.ok && Array.isArray(res.json?.items) ? res.json.items : [];
    for (const it of items) {
      trackedPrs.push(parseTrackedPr(it, prRepo));
    }
  }
  trackedPrs.sort((a, b) => safeTime(b.updatedAt) - safeTime(a.updatedAt));

  const allStars = ownerRepos.length > 0
    ? ownerRepos.filter((r) => !r.fork).reduce((s, r) => s + safeNum(r.stargazers_count), 0)
    : repoResults.reduce((s, r) => s + safeNum(r.stars), 0);
  const allForks = ownerRepos.length > 0
    ? ownerRepos.filter((r) => !r.fork).reduce((s, r) => s + safeNum(r.forks_count), 0)
    : repoResults.reduce((s, r) => s + safeNum(r.forks), 0);
  const allIssues = ownerRepos.length > 0
    ? ownerRepos.filter((r) => !r.fork).reduce((s, r) => s + safeNum(r.open_issues_count), 0)
    : repoResults.reduce((s, r) => s + safeNum(r.openIssues), 0);

  const stats = {
    followers,
    totalDownloads: repoResults.reduce((s, r) => s + safeNum(r.totalDownloads), 0),
    latestDownloads: repoResults.reduce((s, r) => s + safeNum(r.latestDownloads), 0),
    installerDownloads: repoResults.reduce((s, r) => s + safeNum(r.installerDownloads), 0),
    estHumanInstalls: repoResults.reduce((s, r) => s + safeNum(r.estHumanInstalls), 0),
    totalStars: allStars,
    totalForks: allForks,
    totalWatchers: repoResults.reduce((s, r) => s + safeNum(r.watchers), 0),
    totalOpenIssues: allIssues,
    totalReleases: repoResults.reduce((s, r) => s + safeNum(r.releasesCount), 0),
    activeRepos: repoResults.filter((r) => r.ok && r.releasesCount > 0).length,
    totalPublicRepos: ownerRepos.filter((r) => !r.fork).length || repoResults.length,
    crawlerHitsPerAsset: crawlerHits,
    trafficAvailable: trafficSummary.available,
    trafficViews14d: trafficSummary.views14d,
    trafficUniqueVisitors14d: trafficSummary.uniqueVisitors14d,
    trafficClones14d: trafficSummary.clones14d,
    trafficUniqueCloners14d: trafficSummary.uniqueCloners14d,
  };

  const payload = {
    ok: userRes.ok || repoResults.some((r) => r.ok),
    owner,
    authenticated: Boolean(ghToken),
    label: 'GitHub Releases',
    handle: `github.com/${owner}`,
    url: `https://github.com/${owner}`,
    fromCache: fromCacheAny,
    rateLimited,
    rateLimitRemaining: minRateLimitRemaining,
    error: !userRes.ok && !repoResults.some((r) => r.ok) ? (userRes.json?.message || 'GitHub API unavailable') : '',
    scopeHint: trafficSummary.scopeHint,
    stats,
    traffic: trafficSummary,
    assetHitsNote: 'Public GitHub Release asset counts include automated winget validation VMs, AV scanners, and mirror bots (not verified human installs).',
    repos: applyRepoDeltas(repoResults, prevState),
    trackedPrs,
    historyDeltas: computeHistoryDeltas(stats, prevState),
    items: repoResults.filter((r) => r.releasesCount > 0).map((r) => ({
      id: r.repo,
      title: `${r.repo} (${r.latestTag})`,
      url: r.url,
      publishedAt: r.latestPublishedAt,
      views: r.totalDownloads,
      likes: r.stars,
      comments: r.openIssues,
      extra: r.status,
    })),
    comments: [],
  };

  if (cacheFile && payload.ok) {
    saveDiskCache(cacheFile, {
      schemaVersion: GITHUB_CACHE_SCHEMA_VERSION,
      urls: cache.urls,
      snapshot: payload,
      snapshotSavedAt: Date.now(),
    });
  }

  return payload;
}
