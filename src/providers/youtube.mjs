// YouTube channel provider supporting public Atom feeds (@handle resolution), Data API v3, and OAuth heldForReview comments.
import { httpRequest, safeNum } from '../http-client.mjs';

let cachedYouTubeOAuth = { token: '', expiresAt: 0, keyHash: '' };
let youtubeRefreshInFlight = null;

async function getYouTubeOAuthToken(secrets = {}, { http, persistSecret, timeoutMs }) {
  const staticTok = String(secrets.YOUTUBE_OAUTH_ACCESS_TOKEN || '').trim();
  const refreshToken = String(secrets.YOUTUBE_OAUTH_REFRESH_TOKEN || '').trim();
  const clientId = String(secrets.GOOGLE_OAUTH_CLIENT_ID || '').trim();
  const clientSecret = String(secrets.GOOGLE_OAUTH_CLIENT_SECRET || '').trim();

  if (!refreshToken) {
    return staticTok ? { ok: true, token: staticTok } : { ok: false, unconfigured: true };
  }
  if (!clientId) {
    return staticTok ? { ok: true, token: staticTok } : { ok: false, unconfigured: true };
  }

  const keyHash = `${clientId}:${refreshToken.slice(0, 8)}`;
  if (http === httpRequest && cachedYouTubeOAuth.token && cachedYouTubeOAuth.keyHash === keyHash && Date.now() < cachedYouTubeOAuth.expiresAt) {
    return { ok: true, token: cachedYouTubeOAuth.token };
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
      return { ok: false, error: res.json?.error_description || res.json?.error || `HTTP ${res.status}` };
    }
    const newAccess = String(res.json.access_token).trim();
    if (res.json.refresh_token && res.json.refresh_token !== refreshToken && persistSecret) {
      persistSecret({ YOUTUBE_OAUTH_REFRESH_TOKEN: String(res.json.refresh_token).trim() });
    }
    if (http === httpRequest) {
      const ttlSec = Math.max(60, safeNum(res.json.expires_in || 3600) - 60);
      cachedYouTubeOAuth = { token: newAccess, expiresAt: Date.now() + ttlSec * 1000, keyHash };
    }
    return { ok: true, token: newAccess };
  };

  if (http === httpRequest) {
    if (!youtubeRefreshInFlight) {
      youtubeRefreshInFlight = doRefresh().finally(() => {
        youtubeRefreshInFlight = null;
      });
    }
    return youtubeRefreshInFlight;
  }
  return doRefresh();
}

function mapYouTubeCommentThreads(rawItems, channelId, titleByVid, { heldForReview = false } = {}) {
  const out = [];
  if (!Array.isArray(rawItems)) return out;
  for (const th of rawItems) {
    const top = th.snippet?.topLevelComment;
    const sn = top?.snippet;
    if (!sn) continue;
    const vid = sn.videoId || th.snippet?.videoId || '';
    const replies = Array.isArray(th.replies?.comments)
      ? th.replies.comments.map((r) => ({
          id: String(r.id || ''),
          author: r.snippet?.authorDisplayName || 'Viewer',
          text: String(r.snippet?.textOriginal || r.snippet?.textDisplay || ''),
          createdAt: r.snippet?.publishedAt || '',
        }))
      : [];
    out.push({
      uid: `youtube:${top.id}`,
      id: String(top.id),
      platform: 'youtube',
      platformLabel: 'YouTube',
      author: sn.authorDisplayName || 'Viewer',
      isOwner: String(sn.authorChannelId?.value || '') === channelId,
      text: String(sn.textOriginal || sn.textDisplay || ''),
      createdAt: sn.publishedAt || '',
      postTitle: titleByVid.get(vid) || `Video ${vid}`,
      postUrl: heldForReview
        ? `https://studio.youtube.com/channel/${channelId}/comments/held`
        : `https://www.youtube.com/watch?v=${vid}&lc=${top.id}`,
      canReplyDirect: false,
      moderationStatus: heldForReview ? 'heldForReview' : 'published',
      heldForReview: Boolean(heldForReview),
      replies,
    });
  }
  return out;
}

function decodeXml(str) {
  return String(str || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'");
}

function parseIsoDurationSec(iso) {
  const m = String(iso || '').match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/);
  if (!m) return 0;
  return safeNum(m[1]) * 3600 + safeNum(m[2]) * 60 + safeNum(m[3]);
}

export function parseYouTubeChannelInput(input) {
  const raw = String(input || '').trim();
  if (!raw) return { channelId: '', handle: '', legacyPath: '' };
  if (/^UC[a-zA-Z0-9_-]{20,}$/.test(raw)) {
    return { channelId: raw, handle: '', legacyPath: '' };
  }
  const chMatch = raw.match(/youtube\.com\/channel\/(UC[a-zA-Z0-9_-]{20,})/i);
  if (chMatch) {
    return { channelId: chMatch[1], handle: '', legacyPath: '' };
  }
  const handleUrlMatch = raw.match(/youtube\.com\/(@[a-zA-Z0-9_.-]+)/i);
  if (handleUrlMatch) {
    return { channelId: '', handle: handleUrlMatch[1], legacyPath: '' };
  }
  const legacyUrlMatch = raw.match(/youtube\.com\/((?:c|user)\/[a-zA-Z0-9_.-]+)/i);
  if (legacyUrlMatch) {
    return { channelId: '', handle: '', legacyPath: legacyUrlMatch[1] };
  }
  if (raw.startsWith('@')) {
    return { channelId: '', handle: raw.split(/[/?#]/)[0], legacyPath: '' };
  }
  if (/^[a-zA-Z0-9_.-]{3,50}$/.test(raw)) {
    return { channelId: '', handle: `@${raw}`, legacyPath: '' };
  }
  return { channelId: '', handle: '', legacyPath: '' };
}

export async function resolveYouTubeChannelId(input, apiKey = '', http = httpRequest, timeoutMs = 4500) {
  const parsed = parseYouTubeChannelInput(input);
  if (parsed.channelId) return { channelId: parsed.channelId, handle: parsed.handle };
  if (!parsed.handle && !parsed.legacyPath) return { channelId: '', handle: '' };

  if (apiKey && parsed.handle) {
    try {
      const r = await http(
        `https://www.googleapis.com/youtube/v3/channels?part=id,snippet&forHandle=${encodeURIComponent(parsed.handle)}&key=${encodeURIComponent(apiKey)}`,
        { timeoutMs }
      );
      const id = r.ok ? r.json?.items?.[0]?.id : '';
      if (id && /^UC[a-zA-Z0-9_-]{20,}$/.test(id)) {
        return { channelId: id, handle: parsed.handle };
      }
    } catch {
      // Fall through to public channel page metadata lookup
    }
  }

  try {
    const pathPart = parsed.handle
      ? encodeURIComponent(parsed.handle)
      : parsed.legacyPath.split('/').map(encodeURIComponent).join('/');
    // SOCS cookie prevents EU/EEA consent.youtube.com redirect when reading public channel metadata
    const page = await http(`https://www.youtube.com/${pathPart}`, {
      timeoutMs,
      headers: {
        'Accept-Language': 'en-US,en;q=0.9',
        Cookie: 'SOCS=CAESEwgDEgk0ODE3Nzk3MjQaAmVuIAEaBgiA_LyaBg',
      },
    });
    if (page.ok && page.text) {
      const m =
        page.text.match(/<meta\s+itemprop="identifier"\s+content="(UC[a-zA-Z0-9_-]{20,})"/i) ||
        page.text.match(/channel_id=(UC[a-zA-Z0-9_-]{20,})/) ||
        page.text.match(/"externalId":"(UC[a-zA-Z0-9_-]{20,})"/) ||
        page.text.match(/"browseId":"(UC[a-zA-Z0-9_-]{20,})"/);
      if (m?.[1]) {
        return { channelId: m[1], handle: parsed.handle || `@${parsed.legacyPath.split('/')[1]}` };
      }
    }
  } catch {
    // Non-fatal
  }

  return { channelId: '', handle: parsed.handle || parsed.legacyPath };
}

async function fetchAtom(channelId, http, timeoutMs) {
  const url = `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(channelId)}`;
  const feedRes = await http(url, { timeoutMs });
  if (!feedRes.ok) {
    throw new Error(`YouTube Atom feed HTTP ${feedRes.status}`);
  }
  const authorName = decodeXml(feedRes.text.match(/<author>\s*<name>([^<]+)<\/name>/)?.[1] || '');
  const entryBlocks = feedRes.text.match(/<entry>[\s\S]*?<\/entry>/g) || [];
  const items = [];
  let totalViews = 0;
  let totalLikes = 0;

  for (const block of entryBlocks) {
    const vid = block.match(/<yt:videoId>([^<]+)<\/yt:videoId>/)?.[1] || '';
    const title = decodeXml(block.match(/<title>([^<]*)<\/title>/)?.[1] || 'YouTube Video');
    const href = decodeXml(block.match(/<link[^>]*href="([^"]+)"/)?.[1] || `https://www.youtube.com/watch?v=${vid}`);
    const publishedAt = block.match(/<published>([^<]+)<\/published>/)?.[1] || '';
    const views = safeNum(block.match(/<media:statistics[^>]*views="(\d+)"/)?.[1] || 0);
    const likes = safeNum(block.match(/<media:starRating[^>]*count="(\d+)"/)?.[1] || 0);
    const isShort = href.includes('/shorts/');
    totalViews += views;
    totalLikes += likes;
    items.push({
      uid: `youtube:${vid}`,
      id: vid,
      platform: 'youtube',
      title: title.slice(0, 90),
      url: href,
      publishedAt,
      views,
      likes,
      comments: 0,
      extra: isShort ? 'SHORT' : '16:9',
    });
  }
  return { authorName, items, totalViews, totalLikes };
}

async function fetchHeldForReviewComments(channelId, oauthToken, titleByVid, http, timeoutMs) {
  if (!oauthToken) {
    return { authorized: false, status: 'oauth_required', items: [] };
  }
  try {
    const res = await http(
      `https://www.googleapis.com/youtube/v3/commentThreads?part=snippet,replies&allThreadsRelatedToChannelId=${encodeURIComponent(channelId)}&moderationStatus=heldForReview&maxResults=25&order=time`,
      {
        headers: { Authorization: `Bearer ${oauthToken}` },
        timeoutMs,
      }
    );
    if (!res.ok) {
      return {
        authorized: false,
        status: res.status === 401 || res.status === 403 ? 'missing_moderation_scope' : `http_${res.status}`,
        items: [],
      };
    }
    return {
      authorized: true,
      status: 'ok',
      items: mapYouTubeCommentThreads(res.json?.items, channelId, titleByVid, { heldForReview: true }),
    };
  } catch {
    return { authorized: false, status: 'error', items: [] };
  }
}

async function fetchDataApi(channelId, apiKey, oauthToken, handle, http, timeoutMs) {
  const authHeaders = oauthToken ? { Authorization: `Bearer ${oauthToken}` } : {};
  const keyParam = apiKey ? `&key=${encodeURIComponent(apiKey)}` : '';

  const [chRes, ctRes] = await Promise.all([
    http(
      `https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics,contentDetails&id=${encodeURIComponent(channelId)}${keyParam}`,
      { headers: authHeaders, timeoutMs }
    ),
    http(
      `https://www.googleapis.com/youtube/v3/commentThreads?part=snippet,replies&allThreadsRelatedToChannelId=${encodeURIComponent(channelId)}&maxResults=25&order=time${keyParam}`,
      { headers: authHeaders, timeoutMs }
    ),
  ]);
  if (!chRes.ok) {
    throw new Error(chRes.json?.error?.message || `YouTube Data API HTTP ${chRes.status}`);
  }

  const chItem = chRes.json?.items?.[0];
  const chStats = chItem?.statistics || {};
  const chSnippet = chItem?.snippet || {};
  const resolvedHandle = chSnippet.customUrl || handle || chSnippet.title || channelId;
  const subscribers = safeNum(chStats.subscriberCount);
  const channelViews = safeNum(chStats.viewCount);
  const uploadsPlaylistId =
    chItem?.contentDetails?.relatedPlaylists?.uploads ||
    (channelId.startsWith('UC') ? `UU${channelId.slice(2)}` : '');

  const items = [];
  let sumVideoViews = 0;
  let totalLikes = 0;
  let sumVideoComments = 0;

  if (uploadsPlaylistId) {
    const plRes = await http(
      `https://www.googleapis.com/youtube/v3/playlistItems?part=snippet&playlistId=${encodeURIComponent(uploadsPlaylistId)}&maxResults=15${keyParam}`,
      { headers: authHeaders, timeoutMs }
    );
    const plItems = plRes.ok && Array.isArray(plRes.json?.items) ? plRes.json.items : [];
    const videoIds = plItems.map((p) => p.snippet?.resourceId?.videoId).filter(Boolean);

    const statsByVid = new Map();
    if (videoIds.length > 0) {
      const vidRes = await http(
        `https://www.googleapis.com/youtube/v3/videos?part=statistics,contentDetails&id=${encodeURIComponent(videoIds.join(','))}${keyParam}`,
        { headers: authHeaders, timeoutMs }
      );
      if (vidRes.ok && Array.isArray(vidRes.json?.items)) {
        for (const v of vidRes.json.items) statsByVid.set(v.id, v);
      }
    }

    for (const p of plItems) {
      const vid = p.snippet?.resourceId?.videoId || '';
      if (!vid) continue;
      const vMeta = statsByVid.get(vid);
      const views = safeNum(vMeta?.statistics?.viewCount);
      const likes = safeNum(vMeta?.statistics?.likeCount);
      const cCount = safeNum(vMeta?.statistics?.commentCount);
      const durSec = parseIsoDurationSec(vMeta?.contentDetails?.duration);
      const isShort = durSec > 0 && durSec <= 61;

      sumVideoViews += views;
      totalLikes += likes;
      sumVideoComments += cCount;
      items.push({
        uid: `youtube:${vid}`,
        id: vid,
        platform: 'youtube',
        title: String(p.snippet?.title || 'YouTube Video').slice(0, 90),
        url: isShort ? `https://www.youtube.com/shorts/${vid}` : `https://www.youtube.com/watch?v=${vid}`,
        publishedAt: p.snippet?.publishedAt || '',
        views,
        likes,
        comments: cCount,
        extra: isShort ? 'SHORT' : '16:9',
      });
    }
  }

  const titleByVid = new Map(items.map((it) => [it.id, it.title]));
  const publishedComments = ctRes.ok ? mapYouTubeCommentThreads(ctRes.json?.items, channelId, titleByVid, { heldForReview: false }) : [];
  const heldRes = await fetchHeldForReviewComments(channelId, oauthToken, titleByVid, http, timeoutMs);

  const seenUids = new Set(publishedComments.map((c) => c.uid));
  const comments = [...publishedComments];
  for (const hc of heldRes.items) {
    if (!seenUids.has(hc.uid)) {
      seenUids.add(hc.uid);
      comments.push(hc);
    }
  }

  return {
    ok: true,
    apiMode: oauthToken ? 'data_api_v3_oauth' : 'data_api_v3',
    channelId,
    label: 'YouTube',
    handle: resolvedHandle,
    url: `https://studio.youtube.com/channel/${channelId}/comments/inbox`,
    heldUrl: `https://studio.youtube.com/channel/${channelId}/comments/held`,
    heldCommentsAuthorized: heldRes.authorized,
    heldCommentsStatus: heldRes.status,
    heldComments: heldRes.items,
    stats: {
      followers: subscribers,
      subscribersKnown: true,
      posts: items.length,
      views: Math.max(sumVideoViews, channelViews),
      likes: totalLikes,
      comments: Math.max(comments.length, sumVideoComments),
      heldForReview: heldRes.items.length,
    },
    items,
    comments,
  };
}

export async function fetchYouTube(config, secrets = {}, opts = {}) {
  const ytCfg = config?.youtube || {};
  const rawInput = ytCfg.channelId || ytCfg.channelInput || ytCfg.handle || '';
  if (!rawInput) {
    return {
      ok: false,
      unconfigured: true,
      label: 'YouTube',
      handle: 'Not configured',
      url: 'https://studio.youtube.com',
      error: 'Enter your YouTube @handle or channel ID in Setup (works with zero API keys!).',
      stats: { followers: 0, subscribersKnown: false, posts: 0, views: 0, likes: 0, comments: 0 },
      items: [],
      comments: [],
    };
  }

  const http = opts.http || httpRequest;
  const timeoutMs = safeNum(opts.timeoutMs || 4500);
  const persistSecret = opts.persistSecret || null;
  const apiKey = String(secrets.YOUTUBE_DATA_API_KEY || '').trim();
  const oauthRes = await getYouTubeOAuthToken(secrets, { http, persistSecret, timeoutMs });
  const oauthToken = oauthRes.ok ? oauthRes.token : '';

  const resolved = await resolveYouTubeChannelId(rawInput, apiKey, http, timeoutMs);
  if (!resolved.channelId) {
    return {
      ok: false,
      label: 'YouTube',
      handle: resolved.handle || rawInput,
      url: 'https://studio.youtube.com',
      error: `Could not resolve channel ID for "${rawInput}". Paste your UC... channel ID directly in Settings.`,
      stats: { followers: 0, subscribersKnown: false, posts: 0, views: 0, likes: 0, comments: 0, heldForReview: 0 },
      heldCommentsAuthorized: false,
      heldCommentsStatus: 'unconfigured',
      heldComments: [],
      items: [],
      comments: [],
    };
  }

  const channelId = resolved.channelId;
  const handle = ytCfg.handle || resolved.handle || channelId;

  if (apiKey || oauthToken) {
    try {
      return await fetchDataApi(channelId, apiKey, oauthToken, handle, http, timeoutMs);
    } catch {
      // Fallback gracefully to zero-key Atom feed
    }
  }

  const atom = await fetchAtom(channelId, http, timeoutMs);
  return {
    ok: true,
    apiMode: 'atom_feed',
    channelId,
    label: 'YouTube',
    handle: atom.authorName || handle,
    url: `https://studio.youtube.com/channel/${channelId}/comments/inbox`,
    heldUrl: `https://studio.youtube.com/channel/${channelId}/comments/held`,
    heldCommentsAuthorized: false,
    heldCommentsStatus: 'oauth_required',
    heldComments: [],
    stats: {
      followers: 0,
      subscribersKnown: false,
      posts: atom.items.length,
      views: atom.totalViews,
      likes: atom.totalLikes,
      comments: 0,
      heldForReview: 0,
    },
    items: atom.items,
    comments: [],
  };
}
