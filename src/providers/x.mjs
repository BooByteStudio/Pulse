/**
 * BooByte Pulse - Optional BYOK X (Twitter) API v2 Provider
 * Supports OAuth 2.0 PKCE bearer tokens with single-flight rotating refresh persistence.
 */
import { httpRequest, safeNum } from '../http-client.mjs';

function decodeHtmlEntities(str) {
  return String(str || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

function truncateClean(str, maxLen = 84) {
  const s = String(str || '').replace(/\s+/g, ' ').trim();
  if (s.length <= maxLen) return s;
  const cut = s.slice(0, maxLen - 3).replace(/\s+\S*$/, '').trim();
  return `${cut || s.slice(0, maxLen - 3)}...`;
}

let cachedXToken = { token: '', expiresAt: 0, keyHash: '' };
let refreshInFlight = null;

export async function getXAccessToken(secrets, { forceRefresh = false, http = httpRequest, persistSecret = null, timeoutMs = 4500 } = {}) {
  const clientId = String(secrets.X_CLIENT_ID || '').trim();
  const clientSecret = String(secrets.X_CLIENT_SECRET || '').trim();
  const refreshToken = String(secrets.X_OAUTH2_REFRESH_TOKEN || '').trim();
  const staticToken = String(secrets.X_OAUTH2_ACCESS_TOKEN || '').trim();
  const canRefresh = Boolean(clientId && clientSecret && refreshToken);

  if (!canRefresh && !staticToken) return null;

  const keyHash = `${clientId}:${refreshToken ? 'rt' : 'st'}`;
  if (!forceRefresh && http === httpRequest && cachedXToken.token && cachedXToken.keyHash === keyHash && Date.now() < cachedXToken.expiresAt) {
    return cachedXToken.token;
  }
  if (!forceRefresh && staticToken) return staticToken;
  if (!canRefresh) return staticToken || null;

  const doRefresh = async () => {
    const basic = Buffer.from(`${clientId}:${clientSecret}`, 'utf8').toString('base64');
    const form = new URLSearchParams({
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
      client_id: clientId,
    });
    const res = await http('https://api.x.com/2/oauth2/token', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${basic}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: form.toString(),
      timeoutMs,
    });
    if (!res.ok || !res.json?.access_token) {
      throw new Error(`X OAuth2 refresh failed: ${res.json?.error_description || res.json?.error || `HTTP ${res.status}`}`);
    }
    const newAccess = String(res.json.access_token).trim();
    const updates = { X_OAUTH2_ACCESS_TOKEN: newAccess };
    if (res.json.refresh_token && res.json.refresh_token !== refreshToken) {
      updates.X_OAUTH2_REFRESH_TOKEN = String(res.json.refresh_token).trim();
    }
    if (persistSecret) persistSecret(updates);
    if (http === httpRequest) {
      const ttlSec = Math.max(60, safeNum(res.json.expires_in || 7200) - 60);
      cachedXToken = { token: newAccess, expiresAt: Date.now() + ttlSec * 1000, keyHash };
    }
    return newAccess;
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

export async function fetchX(config, secrets = {}, opts = {}) {
  const handle = String(config?.x?.handle || '').trim();
  const hasRefresh = Boolean(secrets.X_CLIENT_ID && secrets.X_CLIENT_SECRET && secrets.X_OAUTH2_REFRESH_TOKEN);
  const hasStatic = Boolean(secrets.X_OAUTH2_ACCESS_TOKEN);
  if (!hasRefresh && !hasStatic) {
    return {
      ok: false,
      unconfigured: true,
      label: 'X / Twitter',
      handle: handle || 'BYOK Optional',
      url: handle ? `https://x.com/${encodeURIComponent(handle.replace(/^@/, ''))}` : 'https://x.com/',
      error: 'Optional BYOK: add your X API v2 OAuth2 token in Settings.',
      stats: { followers: 0, views: 0, likes: 0, comments: 0, posts: 0 },
      items: [],
      comments: [],
    };
  }

  const http = opts.http || httpRequest;
  const persistSecret = opts.persistSecret || null;
  const timeoutMs = safeNum(opts.timeoutMs || 4500);

  let token = await getXAccessToken(secrets, { forceRefresh: false, http, persistSecret, timeoutMs });
  let meRes = await http('https://api.x.com/2/users/me?user.fields=public_metrics,username,name', {
    headers: { Authorization: `Bearer ${token}` },
    timeoutMs,
  });
  if (meRes.status === 401 && hasRefresh) {
    token = await getXAccessToken(secrets, { forceRefresh: true, http, persistSecret, timeoutMs });
    meRes = await http('https://api.x.com/2/users/me?user.fields=public_metrics,username,name', {
      headers: { Authorization: `Bearer ${token}` },
      timeoutMs,
    });
  }
  if (!meRes.ok || !meRes.json?.data?.id) {
    throw new Error(meRes.json?.detail || meRes.json?.title || `X /2/users/me HTTP ${meRes.status}`);
  }

  const user = meRes.json.data;
  const uid = String(user.id);
  const username = String(user.username || handle.replace(/^@/, '') || 'user');
  const authHeaders = { Authorization: `Bearer ${token}` };

  const [tweetsRes, mentionsRes] = await Promise.all([
    http(`https://api.x.com/2/users/${encodeURIComponent(uid)}/tweets?max_results=15&tweet.fields=created_at,public_metrics&exclude=retweets`, {
      headers: authHeaders,
      timeoutMs,
    }),
    http(`https://api.x.com/2/users/${encodeURIComponent(uid)}/mentions?max_results=25&tweet.fields=created_at,author_id,conversation_id,public_metrics&expansions=author_id&user.fields=username,name`, {
      headers: authHeaders,
      timeoutMs,
    }),
  ]);

  const tweets = tweetsRes.ok && Array.isArray(tweetsRes.json?.data) ? tweetsRes.json.data : [];
  let totalViews = 0;
  let totalLikes = 0;
  let totalReplies = 0;
  const items = [];

  for (const t of tweets) {
    const pm = t.public_metrics || {};
    const views = safeNum(pm.impression_count);
    const likes = safeNum(pm.like_count);
    const replies = safeNum(pm.reply_count);
    totalViews += views;
    totalLikes += likes;
    totalReplies += replies;
    items.push({
      uid: `x:${t.id}`,
      id: String(t.id),
      platform: 'x',
      title: truncateClean(decodeHtmlEntities(t.text || 'X Post'), 84),
      url: `https://x.com/${encodeURIComponent(username)}/status/${encodeURIComponent(t.id)}`,
      publishedAt: t.created_at || '',
      views,
      likes,
      comments: replies,
      extra: 'POST',
    });
  }

  const usersById = new Map();
  if (mentionsRes.ok && Array.isArray(mentionsRes.json?.includes?.users)) {
    for (const u of mentionsRes.json.includes.users) usersById.set(String(u.id), u);
  }
  const mentions = mentionsRes.ok && Array.isArray(mentionsRes.json?.data) ? mentionsRes.json.data : [];
  const comments = [];
  for (const m of mentions) {
    const authorId = String(m.author_id || '');
    const authorHandle = usersById.get(authorId)?.username || 'x_user';
    const isOwner = authorId === uid || authorHandle.toLowerCase() === username.toLowerCase();
    comments.push({
      uid: `x:${m.id}`,
      id: String(m.id),
      platform: 'x',
      platformLabel: 'X',
      author: `@${authorHandle}`,
      isOwner,
      text: decodeHtmlEntities(m.text || ''),
      createdAt: m.created_at || '',
      postTitle: `Mention on X (@${authorHandle})`,
      postUrl: `https://x.com/${encodeURIComponent(authorHandle)}/status/${encodeURIComponent(m.id)}`,
      canReplyDirect: !isOwner,
      replies: [],
    });
  }

  return {
    ok: true,
    label: 'X / Twitter',
    handle: `@${username}`,
    url: `https://x.com/${encodeURIComponent(username)}`,
    stats: {
      followers: safeNum(user.public_metrics?.followers_count),
      posts: safeNum(user.public_metrics?.tweet_count || items.length),
      views: totalViews,
      likes: totalLikes,
      comments: Math.max(comments.filter((c) => !c.isOwner).length, totalReplies),
    },
    items,
    comments,
  };
}
