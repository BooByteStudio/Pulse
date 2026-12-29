// TikTok Display API v2 provider with single-flight rotating refresh-token persistence.
import { httpRequest, safeNum } from '../http-client.mjs';
import { extractDistinctCaptionLine } from './meta.mjs';

let cachedToken = { token: '', expiresAt: 0, keyHash: '', scope: '' };
let refreshInFlight = null;

async function getAccessToken(secrets, { http, persistSecret, timeoutMs }) {
  const staticTok = String(secrets.TIKTOK_ACCESS_TOKEN || '').trim();
  const clientKey = String(secrets.TIKTOK_CLIENT_KEY || '').trim();
  const clientSecret = String(secrets.TIKTOK_CLIENT_SECRET || '').trim();
  const refreshToken = String(secrets.TIKTOK_REFRESH_TOKEN || '').trim();

  if (staticTok) {
    return { ok: true, token: staticTok, scope: '' };
  }
  if (!clientKey || !clientSecret || !refreshToken) {
    return { ok: false, unconfigured: true, error: 'Connect TikTok Display API credentials in Settings.' };
  }

  const keyHash = `${clientKey}:${refreshToken.slice(0, 8)}`;
  if (http === httpRequest && cachedToken.token && cachedToken.keyHash === keyHash && Date.now() < cachedToken.expiresAt) {
    return { ok: true, token: cachedToken.token, scope: cachedToken.scope };
  }

  const doRefresh = async () => {
    const form = new URLSearchParams({
      client_key: clientKey,
      client_secret: clientSecret,
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
    });
    const res = await http('https://open.tiktokapis.com/v2/oauth/token/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
      timeoutMs,
    });
    if (!res.ok || !res.json?.access_token) {
      const errCode = String(res.json?.error || '');
      const errMsg = res.json?.error_description || errCode || `HTTP ${res.status}`;
      return {
        ok: false,
        needsReauth: errCode === 'invalid_grant' || res.status === 400 || res.status === 401,
        error: `TikTok OAuth refresh failed: ${errMsg}`,
      };
    }
    const newAccess = String(res.json.access_token).trim();
    const scope = String(res.json.scope || '');
    if (res.json.refresh_token && res.json.refresh_token !== refreshToken && persistSecret) {
      persistSecret({ TIKTOK_REFRESH_TOKEN: String(res.json.refresh_token).trim() });
    }
    if (http === httpRequest) {
      const ttlSec = Math.max(60, safeNum(res.json.expires_in || 86400) - 60);
      cachedToken = {
        token: newAccess,
        expiresAt: Date.now() + ttlSec * 1000,
        keyHash: `${clientKey}:${String(res.json.refresh_token || refreshToken).slice(0, 8)}`,
        scope,
      };
    }
    return { ok: true, token: newAccess, scope };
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

export async function fetchTikTok(config, secrets = {}, opts = {}) {
  const handle = String(config?.tiktok?.handle || '').trim();
  const profileUrl = handle
    ? `https://www.tiktok.com/@${encodeURIComponent(handle.replace(/^@/, ''))}`
    : 'https://www.tiktok.com/';
  const emptyStats = { followers: 0, views: 0, likes: 0, comments: 0, shares: 0, posts: 0 };

  const http = opts.http || httpRequest;
  const timeoutMs = safeNum(opts.timeoutMs || 4500);
  const persistSecret = opts.persistSecret || null;

  const tokRes = await getAccessToken(secrets, { http, persistSecret, timeoutMs });
  if (!tokRes.ok) {
    return {
      ok: false,
      unconfigured: Boolean(tokRes.unconfigured),
      needsReauth: Boolean(tokRes.needsReauth),
      label: 'TikTok',
      handle: handle || 'TikTok',
      url: profileUrl,
      error: tokRes.error,
      stats: emptyStats,
      items: [],
      comments: [],
    };
  }

  const headers = { Authorization: `Bearer ${tokRes.token}` };
  const scopeSet = new Set(
    String(tokRes.scope || '')
      .split(/[,\s]+/)
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
  );
  const scopeKnown = scopeSet.size > 0;
  const hasStatsScope = !scopeKnown || scopeSet.has('user.info.stats');
  const hasVideoScope = !scopeKnown || scopeSet.has('video.list');

  const userFields = hasStatsScope
    ? 'open_id,display_name,follower_count,following_count,likes_count,video_count'
    : 'open_id,display_name';

  const maxPages = Math.max(1, Math.min(5, safeNum(opts.maxPages || 5)));

  const fetchAllVideos = async () => {
    if (!hasVideoScope) {
      return {
        ok: false,
        status: 403,
        json: { error: { code: 'scope_not_authorized' } },
        videos: [],
        hasMore: false,
        pagesFetched: 0,
      };
    }

    const collected = [];
    const seenIds = new Set();
    let cursor = null;
    let hasMore = false;
    let lastRes = null;
    let pagesFetched = 0;

    while (pagesFetched < maxPages) {
      const payload = cursor ? { max_count: 20, cursor } : { max_count: 20 };
      const res = await http(
        'https://open.tiktokapis.com/v2/video/list/?fields=id,create_time,cover_image_url,share_url,video_description,duration,title,like_count,comment_count,share_count,view_count',
        {
          method: 'POST',
          headers: { ...headers, 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          timeoutMs,
        }
      );
      lastRes = res;
      pagesFetched += 1;
      if (!res.ok) break;

      const data = res.json?.data || {};
      const pageVideos = Array.isArray(data.videos) ? data.videos : [];
      for (const v of pageVideos) {
        const vid = String(v?.id || '');
        if (vid && seenIds.has(vid)) continue;
        if (vid) seenIds.add(vid);
        collected.push(v);
      }

      hasMore = Boolean(data.has_more);
      const nextCursor = data.cursor;
      if (!hasMore || !nextCursor || nextCursor === cursor || pageVideos.length === 0) {
        break;
      }
      cursor = nextCursor;
    }

    collected.sort((a, b) => safeNum(b?.create_time) - safeNum(a?.create_time));
    return {
      ok: Boolean(lastRes?.ok) || collected.length > 0,
      status: lastRes?.status || 200,
      json: lastRes?.json || null,
      videos: collected,
      hasMore,
      pagesFetched,
    };
  };

  const [userRes, videosRes] = await Promise.all([
    http(`https://open.tiktokapis.com/v2/user/info/?fields=${userFields}`, { headers, timeoutMs }),
    fetchAllVideos(),
  ]);

  let finalUserRes = userRes;
  let statsMissingScope = !hasStatsScope;
  if (!userRes.ok && hasStatsScope && (userRes.status === 401 || userRes.status === 403 || userRes.json?.error?.code === 'scope_not_authorized')) {
    statsMissingScope = true;
    finalUserRes = await http('https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name', { headers, timeoutMs });
  }

  if (!finalUserRes.ok && !videosRes.ok) {
    const errObj = finalUserRes.json?.error || videosRes.json?.error || {};
    return {
      ok: false,
      needsReauth: finalUserRes.status === 401 || errObj.code === 'access_token_invalid',
      missingScope: finalUserRes.status === 403 || errObj.code === 'scope_not_authorized',
      label: 'TikTok',
      handle: handle || 'TikTok',
      url: profileUrl,
      error: errObj.message || `TikTok API HTTP ${finalUserRes.status}`,
      stats: emptyStats,
      items: [],
      comments: [],
    };
  }

  const user = finalUserRes.json?.data?.user || {};
  const videos = Array.isArray(videosRes.videos) ? videosRes.videos : [];
  const videosErrCode = String(videosRes.json?.error?.code || '');
  const videosMissingScope = !hasVideoScope || (!videosRes.ok && (videosRes.status === 403 || videosErrCode === 'scope_not_authorized'));

  let totalViews = 0;
  let sumLikes = 0;
  let totalComments = 0;
  let totalShares = 0;
  const items = [];

  for (const v of videos) {
    const views = safeNum(v.view_count);
    const likes = safeNum(v.like_count);
    const cCount = safeNum(v.comment_count);
    const shares = safeNum(v.share_count);
    totalViews += views;
    sumLikes += likes;
    totalComments += cCount;
    totalShares += shares;
    const rawTitle = extractDistinctCaptionLine(v.title || v.video_description, config, 'TikTok Video');
    items.push({
      uid: `tiktok:${v.id}`,
      id: String(v.id || ''),
      platform: 'tiktok',
      title: rawTitle || 'TikTok Video',
      url: v.share_url || profileUrl,
      publishedAt: v.create_time ? new Date(safeNum(v.create_time) * 1000).toISOString() : '',
      views,
      likes,
      comments: cCount,
      shares,
      extra: 'TIKTOK',
    });
  }

  const missingScope = statsMissingScope || videosMissingScope;
  return {
    ok: true,
    label: 'TikTok',
    handle: user.display_name || handle || 'TikTok',
    url: profileUrl,
    missingScope,
    scopeHint: missingScope ? 'Authorize TikTok Display API scopes (user.info.stats, video.list) to pull views and follower stats.' : '',
    apiVideoCount: safeNum(user.video_count),
    apiHasMore: Boolean(videosRes.hasMore),
    stats: {
      followers: safeNum(user.follower_count),
      posts: safeNum(user.video_count || items.length),
      views: totalViews,
      likes: Math.max(sumLikes, safeNum(user.likes_count)),
      comments: totalComments,
      shares: totalShares,
    },
    items,
    comments: [],
  };
}
