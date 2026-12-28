// Cross-platform video clustering by normalized title tokens and 72-hour publish window.
import { safeNum, safeTime } from './http-client.mjs';

const STOPWORDS = new Set([
  'the', 'and', 'for', 'your', 'with', 'this', 'that', 'from', 'into', 'have',
  'just', 'free', 'video', 'shorts', 'short', 'reel', 'reels', 'post', 'new',
  'how', 'why', 'what', 'when', 'you', 'are', 'our', 'out', 'all', 'not', 'but',
  'can', 'get', 'now', 'here', 'more', 'app', 'apps', 'on', 'in', 'to', 'of',
  'my', 'we', 'it', 'is', 'be', 'by', 'at', 'as', 'an', 'or', 'no', 'so',
]);

const VIDEO_PLATFORMS = ['youtube', 'instagram', 'facebook', 'tiktok', 'x'];

export function tokenizeTitle(text) {
  const cleaned = String(text || '')
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/#[a-z0-9_]+/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  if (!cleaned) return [];
  const tokens = cleaned.split(/\s+/).filter((t) => t.length >= 3 && !STOPWORDS.has(t));
  return [...new Set(tokens)];
}

export function computeTitleSimilarity(tokensA, tokensB) {
  if (!tokensA.length || !tokensB.length) return { shared: 0, jaccard: 0, overlap: 0 };
  const setB = new Set(tokensB);
  let shared = 0;
  for (const t of tokensA) {
    if (setB.has(t)) shared += 1;
  }
  const union = tokensA.length + tokensB.length - shared;
  const minLen = Math.min(tokensA.length, tokensB.length);
  return {
    shared,
    jaccard: union > 0 ? shared / union : 0,
    overlap: minLen > 0 ? shared / minLen : 0,
  };
}

function truncateTitle(str, maxLen = 86) {
  const s = String(str || '').replace(/\s+/g, ' ').trim();
  if (s.length <= maxLen) return s;
  const cut = s.slice(0, maxLen - 3).replace(/\s+\S*$/, '').trim();
  return `${cut || s.slice(0, maxLen - 3)}...`;
}

function summarizeGroup(id, title, members, isPinned = false) {
  const byPlatform = {};
  let totalViews = 0;
  let totalLikes = 0;
  let totalComments = 0;
  let latestPublishedAt = '';
  let latestMs = 0;

  for (const m of members) {
    const plat = m.platform;
    if (!byPlatform[plat] || safeNum(m.views) > safeNum(byPlatform[plat].views)) {
      byPlatform[plat] = {
        uid: m.uid || `${plat}:${m.id}`,
        id: m.id,
        platform: plat,
        title: m.title,
        url: m.url,
        views: safeNum(m.views),
        reach: safeNum(m.reach),
        likes: safeNum(m.likes),
        comments: safeNum(m.comments),
        shares: safeNum(m.shares),
        publishedAt: m.publishedAt || '',
      };
    }
  }

  const entries = Object.values(byPlatform);
  for (const e of entries) {
    totalViews += e.views;
    totalLikes += e.likes;
    totalComments += e.comments;
    const ms = safeTime(e.publishedAt);
    if (ms > latestMs) {
      latestMs = ms;
      latestPublishedAt = e.publishedAt;
    }
  }

  entries.sort((a, b) => (b.views - a.views) || (b.likes - a.likes));
  const top = entries[0] || null;
  const winner = top && (top.views > 0 || top.likes > 0) ? top.platform : null;
  const winnerViews = top ? top.views : 0;
  const winnerSharePct = totalViews > 0 ? Math.round((winnerViews / totalViews) * 100) : 0;

  return {
    id,
    title: truncateTitle(title || top?.title || 'Cross-Platform Clip', 86),
    isPinned,
    platformCount: entries.length,
    totalViews,
    totalLikes,
    totalComments,
    winner,
    winnerSharePct,
    latestPublishedAt,
    byPlatform,
  };
}

export function buildVideoShowdown(platforms = {}, pinnedGroups = []) {
  const allItems = [];
  const itemByUid = new Map();

  for (const plat of VIDEO_PLATFORMS) {
    const list = Array.isArray(platforms?.[plat]?.items) ? platforms[plat].items : [];
    for (const raw of list) {
      const uid = raw.uid || `${plat}:${raw.id}`;
      const normalized = {
        ...raw,
        uid,
        platform: plat,
        tokens: tokenizeTitle(raw.title),
        publishedMs: safeTime(raw.publishedAt),
      };
      allItems.push(normalized);
      itemByUid.set(uid, normalized);
    }
  }

  const usedUids = new Set();
  const groups = [];

  // 1. Respect user-pinned manual groups first
  for (const pg of Array.isArray(pinnedGroups) ? pinnedGroups : []) {
    const members = (pg.itemUids || [])
      .map((u) => itemByUid.get(u))
      .filter((it) => it && !usedUids.has(it.uid));
    if (members.length >= 2) {
      for (const m of members) usedUids.add(m.uid);
      groups.push(summarizeGroup(pg.id || `pin-${groups.length + 1}`, pg.title, members, true));
    }
  }

  // 2. Automatic cross-platform clustering on remaining items
  const remaining = allItems
    .filter((it) => !usedUids.has(it.uid) && it.tokens.length >= 2)
    .sort((a, b) => (b.publishedMs - a.publishedMs) || (safeNum(b.views) - safeNum(a.views)));

  const clusters = [];
  const DAY_MS = 86400000;

  for (const item of remaining) {
    let bestCluster = null;
    let bestScore = 0;

    for (const cluster of clusters) {
      if (cluster.platforms.has(item.platform)) continue;
      for (const member of cluster.members) {
        const sim = computeTitleSimilarity(item.tokens, member.tokens);
        const within72h =
          item.publishedMs > 0 &&
          member.publishedMs > 0 &&
          Math.abs(item.publishedMs - member.publishedMs) <= 3 * DAY_MS;

        const strongMatch = sim.shared >= 3 && (sim.overlap >= 0.45 || sim.jaccard >= 0.30);
        const recentMatch = within72h && sim.shared >= 2 && sim.overlap >= 0.40;
        if (!strongMatch && !recentMatch) continue;

        const score = sim.overlap * 2 + sim.jaccard + (within72h ? 0.35 : 0);
        if (score > bestScore) {
          bestScore = score;
          bestCluster = cluster;
        }
      }
    }

    if (bestCluster) {
      bestCluster.members.push(item);
      bestCluster.platforms.add(item.platform);
    } else {
      clusters.push({
        members: [item],
        platforms: new Set([item.platform]),
      });
    }
  }

  let autoIdx = 0;
  for (const cl of clusters) {
    if (cl.members.length < 2) continue;
    autoIdx += 1;
    // Prefer YouTube title as canonical headline when present, otherwise highest-viewed item
    const preferred =
      cl.members.find((m) => m.platform === 'youtube') ||
      [...cl.members].sort((a, b) => safeNum(b.views) - safeNum(a.views))[0];
    groups.push(summarizeGroup(`auto-${autoIdx}`, preferred?.title || 'Matched Clip', cl.members, false));
  }

  groups.sort((a, b) => (b.totalViews - a.totalViews) || (safeTime(b.latestPublishedAt) - safeTime(a.latestPublishedAt)));

  // Disambiguate any identical fallback titles by date, and append #1/#2 if same-day collisions remain
  const titleCounts = new Map();
  for (const g of groups) {
    const k = g.title.toLowerCase();
    titleCounts.set(k, (titleCounts.get(k) || 0) + 1);
  }
  for (const g of groups) {
    const k = g.title.toLowerCase();
    if ((titleCounts.get(k) || 0) > 1) {
      const ms = safeTime(g.latestPublishedAt);
      const dateTag = ms > 0
        ? new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
        : '';
      if (dateTag) {
        g.title = truncateTitle(`${g.title} (${dateTag})`, 92);
      }
    }
  }
  const secondPassCounts = new Map();
  for (const g of groups) {
    const k = g.title.toLowerCase();
    secondPassCounts.set(k, (secondPassCounts.get(k) || 0) + 1);
  }
  const secondPassIndex = new Map();
  for (const g of groups) {
    const k = g.title.toLowerCase();
    if ((secondPassCounts.get(k) || 0) > 1) {
      const n = (secondPassIndex.get(k) || 0) + 1;
      secondPassIndex.set(k, n);
      g.title = g.title.endsWith(')')
        ? `${g.title.slice(0, -1)} #${n})`
        : `${g.title} #${n}`;
    }
  }

  const winCounts = {};
  for (const g of groups) {
    if (g.winner) winCounts[g.winner] = (winCounts[g.winner] || 0) + 1;
  }
  const topLeaderEntry = Object.entries(winCounts).sort((a, b) => b[1] - a[1])[0] || null;

  return {
    totalMatchedClips: groups.length,
    totalCrossPlatformViews: groups.reduce((s, g) => s + g.totalViews, 0),
    platformWinCounts: winCounts,
    topPlatform: topLeaderEntry ? { platform: topLeaderEntry[0], wins: topLeaderEntry[1] } : null,
    rows: groups.slice(0, 12),
  };
}
