// Meta Graph API v22.0 provider for Instagram Business and Facebook Page Reels.
import { httpRequest, safeNum } from '../http-client.mjs';

function truncateCaption(str, maxLen = 84) {
  const s = String(str || '').replace(/\s+/g, ' ').trim();
  if (s.length <= maxLen) return s;
  const cut = s.slice(0, maxLen - 3).replace(/\s+\S*$/, '').trim();
  return `${cut || s.slice(0, maxLen - 3)}...`;
}

export function extractDistinctCaptionLine(rawCaption, config = {}, fallback = 'Reel') {
  const lines = String(rawCaption || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return fallback;

  const brand = String(config?.brandName || '').trim().toLowerCase();
  const tagline = String(config?.brandTagline || '').trim().toLowerCase();

  const isBoilerplate = (line) => {
    const low = line.toLowerCase().replace(/^meet\s+/i, '').trim();
    if (/^(#[a-z0-9_]+\s*)+$/i.test(low)) return true;
    if (tagline && (low === tagline || low.startsWith(tagline))) return true;
    if (brand && low === brand) return true;
    return false;
  };

  const distinct = lines.find((l) => !isBoilerplate(l) && l.length >= 6);
  const chosen = distinct || lines.find((l) => !/^(#[a-z0-9_]+\s*)+$/i.test(l)) || lines[0];
  return truncateCaption(chosen, 84);
}

function extractInsightMetric(insightsJson, names) {
  const rows = Array.isArray(insightsJson?.data) ? insightsJson.data : [];
  for (const name of names) {
    const match = rows.find((r) => String(r?.name || '').toLowerCase() === name);
    if (match && Array.isArray(match.values) && match.values.length > 0) {
      return safeNum(match.values[match.values.length - 1]?.value);
    }
  }
  return 0;
}

export async function fetchInstagram(config, secrets = {}, opts = {}) {
  const token = String(secrets.META_PAGE_ACCESS_TOKEN || '').trim();
  const igId = String(config?.meta?.igUserId || '').trim();
  const handle = String(config?.meta?.igHandle || 'Instagram Business').trim();

  if (!token || !igId) {
    return {
      ok: false,
      unconfigured: true,
      label: 'Instagram',
      handle,
      url: 'https://www.instagram.com/',
      error: 'Connect Meta Page Access Token & Instagram Business ID in Settings.',
      stats: { followers: 0, views: 0, reach: 0, likes: 0, comments: 0, posts: 0 },
      items: [],
      comments: [],
    };
  }

  const http = opts.http || httpRequest;
  const timeoutMs = safeNum(opts.timeoutMs || 4500);

  const [profRes, mediaRes] = await Promise.all([
    http(
      `https://graph.facebook.com/v22.0/${encodeURIComponent(igId)}?fields=username,followers_count,media_count&access_token=${encodeURIComponent(token)}`,
      { timeoutMs }
    ),
    http(
      `https://graph.facebook.com/v22.0/${encodeURIComponent(igId)}/media?fields=id,caption,media_type,media_product_type,permalink,timestamp,like_count,comments_count,comments.limit(20){id,username,text,timestamp,replies.limit(10){id,username,text,timestamp}}&limit=15&access_token=${encodeURIComponent(token)}`,
      { timeoutMs }
    ),
  ]);

  if (!profRes.ok) {
    throw new Error(profRes.json?.error?.message || `Instagram profile HTTP ${profRes.status}`);
  }
  if (!mediaRes.ok && mediaRes.json?.error?.code === 190) {
    throw new Error(mediaRes.json?.error?.message || 'Instagram OAuth token expired.');
  }

  const username = String(profRes.json?.username || handle.replace(/^@/, '') || 'instagram');
  const media = mediaRes.ok && Array.isArray(mediaRes.json?.data) ? mediaRes.json.data : [];

  const insightsByMediaId = new Map();
  let insightsMissingScope = false;
  let insightsHint = '';
  const fetchOneInsight = async (m) => {
    const res = await http(
      `https://graph.facebook.com/v22.0/${encodeURIComponent(m.id)}/insights?metric=views,reach&access_token=${encodeURIComponent(token)}`,
      { timeoutMs }
    );
    return { id: m.id, res };
  };

  if (media.length > 0) {
    try {
      const first = await fetchOneInsight(media[0]);
      const errCode = safeNum(first.res.json?.error?.code);
      const errMsg = String(first.res.json?.error?.message || '');
      if (!first.res.ok && (errCode === 10 || /permission/i.test(errMsg))) {
        insightsMissingScope = true;
        insightsHint = 'Add instagram_manage_insights to your Meta token to unlock live IG Reel views & reach.';
      } else {
        if (first.res.ok) {
          insightsByMediaId.set(first.id, {
            views: extractInsightMetric(first.res.json, ['views', 'plays', 'impressions']),
            reach: extractInsightMetric(first.res.json, ['reach']),
          });
        }
        const rest = await Promise.allSettled(media.slice(1).map((m) => fetchOneInsight(m)));
        for (const r of rest) {
          if (r.status === 'fulfilled' && r.value.res.ok) {
            insightsByMediaId.set(r.value.id, {
              views: extractInsightMetric(r.value.res.json, ['views', 'plays', 'impressions']),
              reach: extractInsightMetric(r.value.res.json, ['reach']),
            });
          }
        }
      }
    } catch {
      // Non-fatal
    }
  }

  let totalViews = 0;
  let totalReach = 0;
  let totalLikes = 0;
  let totalComments = 0;
  const comments = [];
  const items = [];

  for (const m of media) {
    const likes = safeNum(m.like_count);
    const cCount = safeNum(m.comments_count);
    const ins = insightsByMediaId.get(m.id) || { views: 0, reach: 0 };
    totalViews += ins.views;
    totalReach += ins.reach;
    totalLikes += likes;
    totalComments += cCount;
    const shortTitle = extractDistinctCaptionLine(m.caption, config, 'Instagram Reel');
    items.push({
      uid: `instagram:${m.id}`,
      id: m.id,
      platform: 'instagram',
      title: shortTitle,
      url: m.permalink || `https://www.instagram.com/${encodeURIComponent(username)}/`,
      publishedAt: m.timestamp || '',
      views: ins.views,
      reach: ins.reach,
      likes,
      comments: cCount,
      extra: m.media_product_type || m.media_type || 'REEL',
    });

    const rawComments = Array.isArray(m.comments?.data) ? m.comments.data : [];
    for (const c of rawComments) {
      const replies = Array.isArray(c.replies?.data)
        ? c.replies.data.map((r) => ({
            id: r.id,
            author: `@${r.username || 'user'}`,
            text: String(r.text || ''),
            createdAt: r.timestamp || '',
          }))
        : [];
      comments.push({
        uid: `instagram:${c.id}`,
        id: String(c.id),
        platform: 'instagram',
        platformLabel: 'Instagram',
        author: `@${c.username || 'user'}`,
        isOwner: String(c.username || '').toLowerCase() === username.toLowerCase(),
        text: String(c.text || ''),
        createdAt: c.timestamp || '',
        postTitle: shortTitle,
        postUrl: m.permalink || `https://www.instagram.com/${encodeURIComponent(username)}/`,
        canReplyDirect: true,
        replies,
      });
    }
  }

  return {
    ok: true,
    label: 'Instagram',
    handle: `@${username}`,
    url: `https://www.instagram.com/${encodeURIComponent(username)}/`,
    insightsMissingScope,
    insightsHint,
    stats: {
      followers: safeNum(profRes.json?.followers_count),
      posts: safeNum(profRes.json?.media_count),
      views: totalViews,
      reach: totalReach,
      likes: totalLikes,
      comments: totalComments,
    },
    items,
    comments,
  };
}

export async function fetchFacebook(config, secrets = {}, opts = {}) {
  const token = String(secrets.META_PAGE_ACCESS_TOKEN || '').trim();
  const pageId = String(config?.meta?.fbPageId || '').trim();
  const fbPageUrl = String(config?.meta?.fbPageUrl || 'https://www.facebook.com/').trim();

  if (!token || !pageId) {
    return {
      ok: false,
      unconfigured: true,
      label: 'Facebook Page',
      handle: 'Facebook Page',
      url: fbPageUrl,
      error: 'Connect Meta Page Access Token & Facebook Page ID in Settings.',
      stats: { followers: 0, views: 0, likes: 0, comments: 0, posts: 0 },
      items: [],
      comments: [],
    };
  }

  const http = opts.http || httpRequest;
  const timeoutMs = safeNum(opts.timeoutMs || 4500);

  const [pageRes, reelsRes] = await Promise.all([
    http(
      `https://graph.facebook.com/v22.0/${encodeURIComponent(pageId)}?fields=name,followers_count,fan_count&access_token=${encodeURIComponent(token)}`,
      { timeoutMs }
    ),
    http(
      `https://graph.facebook.com/v22.0/${encodeURIComponent(pageId)}/video_reels?fields=id,description,created_time,permalink_url,views,likes.summary(true).limit(0),comments.summary(true).limit(20){id,from,message,created_time}&limit=15&access_token=${encodeURIComponent(token)}`,
      { timeoutMs }
    ),
  ]);

  if (!pageRes.ok) {
    throw new Error(pageRes.json?.error?.message || `Facebook Page HTTP ${pageRes.status}`);
  }
  if (!reelsRes.ok && reelsRes.json?.error?.code === 190) {
    throw new Error(reelsRes.json?.error?.message || 'Facebook OAuth token expired.');
  }

  const reels = reelsRes.ok && Array.isArray(reelsRes.json?.data) ? reelsRes.json.data : [];
  let totalViews = 0;
  let totalLikes = 0;
  let totalComments = 0;
  const comments = [];
  const items = [];

  for (const r of reels) {
    const views = safeNum(r.views);
    const likes = safeNum(r.likes?.summary?.total_count);
    const cCount = safeNum(r.comments?.summary?.total_count);
    totalViews += views;
    totalLikes += likes;
    totalComments += cCount;
    const fullUrl = r.permalink_url
      ? (r.permalink_url.startsWith('http') ? r.permalink_url : `https://www.facebook.com${r.permalink_url}`)
      : `https://www.facebook.com/reel/${r.id}`;
    const shortTitle = extractDistinctCaptionLine(r.description, config, `Facebook Reel ${r.id}`);
    items.push({
      uid: `facebook:${r.id}`,
      id: r.id,
      platform: 'facebook',
      title: shortTitle,
      url: fullUrl,
      publishedAt: r.created_time || '',
      views,
      likes,
      comments: cCount,
      extra: 'FB REEL',
    });

    const rawComments = Array.isArray(r.comments?.data) ? r.comments.data : [];
    for (const c of rawComments) {
      comments.push({
        uid: `facebook:${c.id}`,
        id: String(c.id),
        platform: 'facebook',
        platformLabel: 'Facebook',
        author: c.from?.name || 'Facebook User',
        isOwner: String(c.from?.id || '') === String(pageId),
        text: String(c.message || ''),
        createdAt: c.created_time || '',
        postTitle: shortTitle,
        postUrl: fullUrl,
        canReplyDirect: true,
        replies: [],
      });
    }
  }

  return {
    ok: true,
    label: 'Facebook Page',
    handle: pageRes.json?.name || 'Facebook Page',
    url: fbPageUrl,
    stats: {
      followers: safeNum(pageRes.json?.followers_count ?? pageRes.json?.fan_count),
      posts: reels.length,
      views: totalViews,
      likes: totalLikes,
      comments: totalComments,
    },
    items,
    comments,
  };
}
