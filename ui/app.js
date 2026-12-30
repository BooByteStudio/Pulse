// Frontend UI controller and HTML5 Canvas Flex Card exporter (zero external dependencies, strict CSP).
import { MILESTONE_PRESETS, buildMilestoneSnippet, buildPresetPatch } from './milestone-presets.js';

const PLATFORM_META = {
  youtube: { label: 'YouTube', short: 'YT', pill: 'pill-yt', color: '#FF4D5E' },
  instagram: { label: 'Instagram', short: 'IG', pill: 'pill-ig', color: '#F45B9A' },
  facebook: { label: 'Facebook', short: 'FB', pill: 'pill-fb', color: '#4D9BFF' },
  tiktok: { label: 'TikTok', short: 'TT', pill: 'pill-tt', color: '#00F2EA' },
  x: { label: 'X / Twitter', short: 'X', pill: 'pill-x', color: '#E2E8F0' },
  github: { label: 'GitHub', short: 'GH', pill: 'pill-gh', color: '#22E58A' },
};

const VAULT_SPEC = [
  { key: 'GITHUB_TOKEN', label: 'GitHub Fine-Grained PAT (optional: Selected repos + Administration: Read-only + Metadata: Read-only + short expiry, zero write access; public stars/releases need no token)' },
  { key: 'YOUTUBE_DATA_API_KEY', label: 'YouTube Data API v3 Key (optional, unlocks subs & comments)' },
  { key: 'GOOGLE_OAUTH_CLIENT_ID', label: 'Google OAuth Client ID (optional, local PKCE for YouTube & Gmail Read-Only)' },
  { key: 'GOOGLE_OAUTH_CLIENT_SECRET', label: 'Google OAuth Client Secret (optional, for local Google PKCE)' },
  { key: 'YOUTUBE_OAUTH_REFRESH_TOKEN', label: 'YouTube OAuth Refresh Token (optional, unlocks heldForReview comments)' },
  { key: 'GMAIL_OAUTH_REFRESH_TOKEN', label: 'Gmail Read-Only Refresh Token (gmail.readonly ONLY, Support Inbox)' },
  { key: 'META_PAGE_ACCESS_TOKEN', label: 'Meta Page Access Token (IG Reels insights + FB Reels + replies)' },
  { key: 'TIKTOK_CLIENT_KEY', label: 'TikTok Display API Client Key' },
  { key: 'TIKTOK_CLIENT_SECRET', label: 'TikTok Display API Client Secret' },
  { key: 'TIKTOK_REFRESH_TOKEN', label: 'TikTok Refresh Token (auto-rotates in vault)' },
  { key: 'X_CLIENT_ID', label: 'X API v2 OAuth2 Client ID (optional BYOK)' },
  { key: 'X_CLIENT_SECRET', label: 'X API v2 OAuth2 Client Secret (optional BYOK)' },
  { key: 'X_OAUTH2_REFRESH_TOKEN', label: 'X API v2 OAuth2 Refresh Token' },
  { key: 'X_OAUTH2_ACCESS_TOKEN', label: 'X API v2 OAuth2 Access Token (fallback)' },
];

const ACCENT_THEMES = {
  cyan: { primary: '#00E5FF', soft: 'rgba(0, 229, 255, 0.14)', border: 'rgba(0, 229, 255, 0.45)', secondary: '#22E58A' },
  green: { primary: '#22E58A', soft: 'rgba(34, 229, 138, 0.14)', border: 'rgba(34, 229, 138, 0.45)', secondary: '#00E5FF' },
  gold: { primary: '#FFB020', soft: 'rgba(255, 176, 32, 0.15)', border: 'rgba(255, 176, 32, 0.48)', secondary: '#00E5FF' },
};

const DRAFT_STATUS_ORDER = ['idea', 'scripted', 'filmed', 'rendered', 'scheduled', 'published'];
const DRAFT_PLATFORM_LABELS = {
  youtube: 'YT 16:9',
  youtube_shorts: 'SHORTS',
  tiktok: 'TIKTOK',
  instagram_reels: 'IG',
  facebook_page: 'FB',
  x: 'X',
};
const OFFICIAL_SLOGAN = "BooByte: programming, apps, tech news, and reviews that's scary good!";

const state = {
  snapshot: null,
  config: null,
  credentials: {},
  dataDir: '',
  demoMode: false,
  commentFilter: 'all',
  inboxTab: 'comments',
  supportFilter: 'all',
  draftFilter: 'all',
  drafts: [],
  draftCounts: { total: 0, scheduledUpcoming: 0, byStatus: {} },
  editingDraftId: null,
  growth: null,
  growthTab: 'overview',
  hideOwner: true,
  onboardingDismissed: false,
  flex: {
    preset: 'overview',
    snippetMode: 'social',
    format: 'landscape',
    accent: 'cyan',
    headline: 'Launch & Growth Snapshot',
    subtitle: '',
    showViews: true,
    showInstalls: true,
    showStars: true,
    showPackages: true,
    showShowdown: true,
    showRevenue: false,
    showWatermark: true,
  },
};

const $ = (id) => document.getElementById(id);

function fmtInt(n) {
  const num = Number(n);
  if (!Number.isFinite(num)) return '0';
  return Math.round(num).toLocaleString('en-US');
}

function fmtCompact(n) {
  const num = Number(n);
  if (!Number.isFinite(num)) return '0';
  const abs = Math.abs(num);
  if (abs >= 1_000_000_000) return `${(num / 1_000_000_000).toFixed(2)}B`;
  if (abs >= 1_000_000) return `${(num / 1_000_000).toFixed(abs >= 10_000_000 ? 0 : 1)}M`;
  if (abs >= 10_000) return `${(num / 1_000).toFixed(1)}K`;
  return Math.round(num).toLocaleString('en-US');
}

function fmtDelta(n, suffix = '') {
  const num = Number(n);
  if (!Number.isFinite(num) || num === 0) return { text: '0', cls: 'delta-flat' };
  const sign = num > 0 ? '+' : '';
  return { text: `${sign}${fmtInt(num)}${suffix}`, cls: num > 0 ? 'delta-up' : 'delta-flat' };
}

function fmtPlural(n, singular, plural = `${singular}s`) {
  const num = Number(n);
  return `${fmtInt(num)} ${Math.abs(num) === 1 ? singular : plural}`;
}

function fmtRelativeTime(iso) {
  if (!iso) return '-';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '-';
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return `${Math.floor(diffSec / 86400)}d ago`;
}

function safeHref(url) {
  const s = String(url || '').trim();
  return /^https?:\/\//i.test(s) ? s : '';
}

function parseCsvList(str) {
  return String(str || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = String(v);
    else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2).toLowerCase(), v);
    else node.setAttribute(k, v === true ? '' : String(v));
  }
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    if (typeof child === 'string' || typeof child === 'number') {
      node.appendChild(document.createTextNode(String(child)));
    } else {
      node.appendChild(child);
    }
  }
  return node;
}

let toastTimer = null;
function showToast(message, isError = false) {
  const bar = $('toastBar');
  bar.textContent = message;
  bar.classList.toggle('is-err', Boolean(isError));
  bar.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => bar.classList.add('hidden'), 3600);
}

async function apiJson(url, options = {}) {
  const method = String(options.method || 'GET').toUpperCase();
  const isMutating = method === 'POST' || method === 'PUT' || method === 'DELETE';
  const baseHeaders = method === 'DELETE'
    ? { 'X-Pulse-Request': '1' }
    : isMutating
      ? { 'Content-Type': 'application/json', 'X-Pulse-Request': '1' }
      : {};
  const res = await fetch(url, {
    ...options,
    headers: { ...baseHeaders, ...(options.headers || {}) },
  });
  const data = await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }));
  if (!res.ok && data.ok !== false) {
    return { ok: false, error: data.error || `HTTP ${res.status}` };
  }
  return data;
}

/* ============================================================
 * Render Functions
 * ============================================================ */

function renderHeaderAndBanner(snap) {
  const brand = snap.brandName || 'BooByte Pulse';
  $('brandTitle').textContent = brand;
  $('brandTagline').textContent = snap.brandTagline || 'Local-first release & channel stats (127.0.0.1)';
  $('versionPill').textContent = `v${snap.version || '1.0.0'}`;
  $('footerVersion').textContent = `v${snap.version || '1.0.0'}`;
  document.title = `${brand} | BooByte Pulse`;

  const modePill = $('modePill');
  modePill.textContent = '';
  if (snap.demoMode) {
    modePill.className = 'pill pill-gold';
    modePill.append(el('span', { class: 'demo-dot' }), ' DEMO MODE');
    $('btnDemoToggle').textContent = 'Exit Demo';
  } else {
    modePill.className = 'pill pill-green';
    modePill.append(el('span', { class: 'live-dot' }), ' LIVE');
    $('btnDemoToggle').textContent = 'Demo Mode';
  }

  const banner = $('statusBanner');
  banner.classList.remove('is-demo', 'is-active');
  const btnConnectDemo = $('btnConnectFromDemo');
  if (snap.demoMode) {
    banner.classList.add('is-demo');
    $('statusText').textContent = 'Viewing Demo Mode (@northwind_dev). Click Connect Your Accounts to load your own GitHub, YouTube, and package stats in 10 seconds.';
    btnConnectDemo.textContent = 'Connect Your Accounts (10s)';
    btnConnectDemo.classList.remove('hidden');
  } else if (snap.needsOnboarding) {
    $('statusText').textContent = 'No sources configured yet. Add a GitHub handle, YouTube @handle, or package name in 10 seconds (zero API keys required).';
    btnConnectDemo.textContent = 'Quick Setup (10s)';
    btnConnectDemo.classList.remove('hidden');
  } else {
    btnConnectDemo.classList.add('hidden');
    if (snap.hasNewActivity) banner.classList.add('is-active');
    const cacheTag = snap.cache?.status ? ` | Cache: ${snap.cache.status}` : '';
    const checked = snap.checkedAt ? `Checked ${fmtRelativeTime(snap.checkedAt)}` : 'Ready';
    const actText = snap.hasNewActivity ? ' | New activity detected since last baseline' : ' | All caught up';
    $('statusText').textContent = `${checked}${actText}${cacheTag}`;
  }

  const ql = $('quickLinks');
  ql.textContent = '';
  for (const link of snap.quickLinks || []) {
    const href = safeHref(link.url);
    if (!href) continue;
    ql.appendChild(
      el('a', { class: 'quick-link', href, target: '_blank', rel: 'noopener noreferrer', text: link.label })
    );
  }
}

function renderKpis(snap) {
  const t = snap.totals || {};
  const d = snap.deltas || {};

  $('kpiViews').textContent = fmtInt(t.views);
  const vd = fmtDelta(d.views);
  $('kpiViewsDelta').textContent = vd.text;
  $('kpiViewsDelta').className = vd.cls;
  const activeVideoPlats = ['youtube', 'instagram', 'facebook', 'tiktok', 'x']
    .filter((k) => snap.platforms?.[k]?.ok && Number(snap.platforms[k].stats?.views) > 0)
    .map((k) => `${PLATFORM_META[k].short} ${fmtCompact(snap.platforms[k].stats.views)}`);
  $('kpiViewsSub').textContent = activeVideoPlats.length
    ? activeVideoPlats.join(' | ')
    : 'Connect YouTube, IG, FB, TikTok, or X';

  const combinedLikesStars = (t.likes || 0) + (t.githubStars || 0);
  const combinedDelta = (d.likes || 0) + (d.githubStars || 0);
  $('kpiLikes').textContent = fmtInt(combinedLikesStars);
  const ld = fmtDelta(combinedDelta);
  $('kpiLikesDelta').textContent = ld.text;
  $('kpiLikesDelta').className = ld.cls;
  $('kpiLikesSub').textContent = `${fmtInt(t.likes)} social likes | ${fmtInt(t.githubStars)} GitHub stars`;

  $('kpiInstalls').textContent = fmtInt(t.githubDownloads);
  const idelta = fmtDelta(d.githubDownloads);
  $('kpiInstallsDelta').textContent = idelta.text;
  $('kpiInstallsDelta').className = idelta.cls;
  const pkgMonthly = Number(t.packageMonthlyDownloads || 0);
  const uniqueVis = Number(t.githubUniqueVisitors14d || 0);
  if (t.githubTrafficAvailable) {
    $('kpiInstallsSub').textContent = pkgMonthly > 0
      ? `${fmtInt(uniqueVis)} unique GH visitors (14d) | ${fmtCompact(pkgMonthly)}/mo npm+PyPI`
      : `${fmtInt(uniqueVis)} unique GH visitors (14d) | ${fmtInt(t.githubInstallerDownloads)} installer hits`;
  } else {
    $('kpiInstallsSub').textContent = pkgMonthly > 0
      ? `Incl. winget VMs/bots | ${fmtCompact(pkgMonthly)}/mo npm+PyPI`
      : `${fmtInt(t.githubInstallerDownloads)} installer hits (incl. automated VMs/bots)`;
  }

  $('kpiFollowers').textContent = fmtInt(t.followers);
  const newComments = (snap.comments || []).filter((c) => c.isNew).length;
  const badge = $('kpiCommentsBadge');
  badge.textContent = newComments > 0 ? `${newComments} New` : `${fmtInt(t.comments)} Inbox`;
  badge.className = newComments > 0 ? 'pill pill-cyan' : 'pill';
  const fd = fmtDelta(d.followers);
  $('kpiFollowersSub').textContent = `Followers delta ${fd.text} | ${fmtInt(t.comments)} outside comments`;
}

function renderShowdown(snap) {
  const sd = snap.showdown || { rows: [], totalMatchedClips: 0, totalCrossPlatformViews: 0 };
  const meta = $('showdownMeta');
  const body = $('showdownBody');
  meta.textContent = '';
  body.textContent = '';

  meta.appendChild(el('span', { class: 'pill pill-cyan mono', text: `${fmtInt(sd.totalMatchedClips)} Matched Clips` }));
  if (sd.totalCrossPlatformViews > 0) {
    meta.appendChild(el('span', { class: 'pill mono', text: `${fmtInt(sd.totalCrossPlatformViews)} Combined Views` }));
  }
  if (sd.topPlatform?.platform) {
    const pm = PLATFORM_META[sd.topPlatform.platform] || { label: sd.topPlatform.platform };
    meta.appendChild(
      el('span', {
        class: 'pill pill-gold',
        text: `Top Platform: ${pm.label} (${sd.topPlatform.wins} ${sd.topPlatform.wins === 1 ? 'win' : 'wins'})`,
      })
    );
  }

  if (!sd.rows || sd.rows.length === 0) {
    body.appendChild(
      el('div', {
        class: 'empty-state',
        text: 'No cross-platform clip matches yet. Connect at least two video platforms (such as YouTube + TikTok or Instagram Reels) with matching titles or publish dates within 72 hours to unlock side-by-side Video Showdowns.',
      })
    );
    return;
  }

  const plats = ['youtube', 'instagram', 'facebook', 'tiktok', 'x'];
  const thead = el(
    'thead',
    {},
    el(
      'tr',
      {},
      el('th', { text: 'Clip / Video Title' }),
      ...plats.map((p) => el('th', { class: 'num-col', text: PLATFORM_META[p].short })),
      el('th', { class: 'num-col', text: 'Total' }),
      el('th', { text: 'Winner' })
    )
  );

  const tbody = el('tbody');
  for (const row of sd.rows) {
    const winMeta = row.winner ? PLATFORM_META[row.winner] : null;
    const tr = el(
      'tr',
      {},
      el(
        'td',
        {},
        el('span', { class: 'showdown-title', title: row.title, text: row.title }),
        el('div', {
          class: 'showdown-sub',
          text: `${fmtPlural(row.platformCount, 'platform')} | ${fmtPlural(row.totalLikes, 'like')} | ${fmtPlural(row.totalComments, 'comment')} | ${fmtRelativeTime(row.latestPublishedAt)}`,
        })
      ),
      ...plats.map((p) => {
        const entry = row.byPlatform?.[p];
        if (!entry) return el('td', { class: 'num-col cell-dash', text: '-' });
        const isWinner = row.winner === p;
        const href = safeHref(entry.url);
        const cls = isWinner ? 'cell-link cell-winner' : 'cell-link';
        const label = fmtInt(entry.views);
        return el(
          'td',
          { class: 'num-col' },
          href
            ? el('a', { class: cls, href, target: '_blank', rel: 'noopener noreferrer', text: label, title: `${PLATFORM_META[p].label}: ${label} views, ${fmtInt(entry.likes)} likes` })
            : el('span', { class: cls, text: label })
        );
      }),
      el('td', { class: 'num-col mono', text: fmtInt(row.totalViews) }),
      el(
        'td',
        {},
        winMeta
          ? el('span', { class: `pill ${winMeta.pill}`, text: `${winMeta.label} ${row.winnerSharePct}%` })
          : el('span', { class: 'pill', text: 'Tie' })
      )
    );
    tbody.appendChild(tr);
  }

  body.appendChild(el('div', { class: 'table-wrap' }, el('table', { class: 'data-table' }, thead, tbody)));
}

function renderReleasesAndPackages(snap) {
  const gh = snap.platforms?.github;
  const pkgs = snap.packages;
  const meta = $('releasesMeta');
  const body = $('releasesBody');
  meta.textContent = '';
  body.textContent = '';

  const ghConfigured = Boolean(gh && !gh.unconfigured);
  const pkgConfigured = Boolean(pkgs && pkgs.configured && (pkgs.items || []).length > 0);

  if (ghConfigured) {
    meta.appendChild(el('span', { class: gh.ok ? 'pill pill-green' : 'pill pill-red', text: gh.ok ? `@${gh.owner}` : 'GitHub Error' }));
    if (gh.fromCache) meta.appendChild(el('span', { class: 'pill pill-gold', text: gh.rateLimited ? 'Rate-Limit Cache' : 'Cached 5m' }));
    if (gh.authenticated) {
      meta.appendChild(el('span', { class: 'pill pill-cyan', text: 'Token Active' }));
    } else if (gh.rateLimited || (typeof gh.rateLimitRemaining === 'number' && gh.rateLimitRemaining <= 10)) {
      meta.appendChild(
        el('span', {
          class: 'pill pill-gold',
          title: 'GitHub allows 60 unauthenticated requests/hr. Add an optional GITHUB_TOKEN in Settings & Vault for 5,000/hr.',
          text: `Rate limit low (${gh.rateLimitRemaining ?? 0} left)`,
        })
      );
    }
  }
  if (pkgConfigured) {
    meta.appendChild(el('span', { class: 'pill pill-cyan mono', text: `${pkgs.items.length} Packages` }));
  }

  if (!ghConfigured && !pkgConfigured) {
    body.appendChild(
      el(
        'div',
        { class: 'empty-state' },
        'No GitHub owner or package registries configured yet. ',
        el('button', { type: 'button', class: 'btn btn-sm btn-primary', text: 'Configure Now', onClick: () => openSettingsModal() })
      )
    );
    return;
  }

  if (ghConfigured) {
    if (!gh.ok && (!gh.repos || gh.repos.length === 0)) {
      body.appendChild(el('div', { class: 'empty-state', text: `GitHub Releases error: ${gh.error || 'Unable to load repositories'}` }));
    } else {
      const s = gh.stats || {};
      const hd = gh.historyDeltas || {};
      const defaultScopeHint = 'Use a Fine-Grained PAT: Selected repos + Administration: Read-only + short expiry (zero write access)';
      const tr = gh.traffic || { available: false, trafficUnavailable: true, reason: 'token_required', scopeHint: defaultScopeHint, topReferrers: [] };
      const trafficScopeHint = tr.scopeHint || gh.scopeHint || defaultScopeHint;
      const assetHitsNote = gh.assetHitsNote || 'Public GitHub Release asset counts include automated winget validation VMs, AV scanners, and mirror bots (not verified human installs).';
      const formulaTip = `${assetHitsNote} Filtered asset hits exclude checksums/manifests and subtract a configurable offset (${s.crawlerHitsPerAsset ?? 3} per installer asset, adjustable 0 to 20 in Settings).`;

      const trafficMetricVal = tr.available
        ? fmtInt(tr.uniqueVisitors14d)
        : tr.reason === 'push_scope_required'
          ? 'Scope Needed'
          : 'Token Needed';
      const trafficMetricSub = tr.available
        ? `${fmtInt(tr.views14d)} views | ${fmtInt(tr.uniqueCloners14d)} unique cloners`
        : 'Fine-Grained PAT: Selected repos + Admin: Read-only';

      const strip = el(
        'div',
        { class: 'metric-strip' },
        el(
          'div',
          { class: 'mini-metric' },
          el(
            'div',
            { class: 'mini-metric-label' },
            'GitHub Asset Hits',
            el('span', { class: 'help-badge', title: formulaTip, text: '?' })
          ),
          el('div', { class: 'mini-metric-val', text: fmtInt(s.totalDownloads) }),
          el('div', { class: 'mini-metric-sub', text: `${fmtInt(s.estHumanInstalls)} filtered (-${s.crawlerHitsPerAsset ?? 3}/asset) | ${fmtInt(s.totalReleases)} releases` })
        ),
        el(
          'div',
          { class: 'mini-metric' },
          el('div', { class: 'mini-metric-label', text: 'Installer Asset Hits' }),
          el('div', { class: 'mini-metric-val', text: fmtInt(s.installerDownloads) }),
          el('div', {
            class: 'mini-metric-sub',
            text: hd.delta7dInstaller !== null && hd.delta7dInstaller !== undefined
              ? `24h: +${fmtInt(hd.delta24hInstaller)} | 7d: +${fmtInt(hd.delta7dInstaller)} (incl. bots/VMs)`
              : `Latest release: ${fmtInt(s.latestDownloads)} raw hits`,
          })
        ),
        el(
          'div',
          { class: 'mini-metric' },
          el(
            'div',
            { class: 'mini-metric-label' },
            '14d Unique GH Visitors',
            !tr.available ? el('span', { class: 'help-badge', title: trafficScopeHint, text: '?' }) : null
          ),
          el('div', { class: 'mini-metric-val', text: trafficMetricVal }),
          el('div', { class: 'mini-metric-sub', title: tr.available ? '' : trafficScopeHint, text: trafficMetricSub })
        ),
        el(
          'div',
          { class: 'mini-metric' },
          el('div', { class: 'mini-metric-label', text: 'GitHub Stars' }),
          el('div', { class: 'mini-metric-val', text: fmtInt(s.totalStars) }),
          el('div', { class: 'mini-metric-sub', text: `${fmtInt(s.totalForks)} forks | ${fmtInt(s.totalOpenIssues)} open issues` })
        )
      );
      body.appendChild(strip);

      const refWrap = el('div', { class: 'traffic-referrers' });
      if (tr.available && Array.isArray(tr.topReferrers) && tr.topReferrers.length > 0) {
        refWrap.appendChild(el('span', { class: 'field-hint', text: '14d Referrers:' }));
        for (const ref of tr.topReferrers.slice(0, 5)) {
          refWrap.appendChild(
            el('span', {
              class: 'pill pill-cyan mono',
              title: `${ref.referrer}: ${fmtInt(ref.uniques)} unique visitors (${fmtInt(ref.count)} views)`,
              text: `${ref.referrer} (${fmtInt(ref.uniques)})`,
            })
          );
        }
      } else if (tr.available) {
        refWrap.appendChild(el('span', { class: 'pill pill-green', text: '14d Repo Traffic Active' }));
      } else {
        refWrap.appendChild(
          el('span', {
            class: 'pill',
            title: trafficScopeHint,
            text: `14d Traffic: ${trafficScopeHint}`,
          })
        );
      }
      body.appendChild(
        el(
          'div',
          { class: 'traffic-callout' },
          el('span', { text: assetHitsNote }),
          refWrap
        )
      );

      if (gh.repos && gh.repos.length > 0) {
        const grid = el('div', { class: 'repo-grid' });
        for (const repo of gh.repos) {
          const ab = repo.assetBreakdown || {};
          const osTags = [
            ['EXE', ab.exe],
            ['MSI', ab.msi],
            ['MSIX', ab.msix],
            ['APK', ab.apk],
            ['MAC', ab.mac],
            ['LINUX', ab.linux],
            ['ZIP', ab.archive],
            ['CHK', ab.checksum],
          ].filter(([, count]) => Number(count) > 0);

          const repoUrl = safeHref(repo.url);
          const hasReleases = Number(repo.releasesCount || 0) > 0;
          const tagText = hasReleases ? (repo.latestTag || 'Release') : (repo.language || 'Source');
          const tagCls = hasReleases ? 'pill pill-cyan mono' : 'pill mono';
          const repoTrafficSpan = repo.traffic?.available
            ? el('span', { title: `14d: ${fmtInt(repo.traffic.views14d)} views, ${fmtInt(repo.traffic.uniqueCloners14d)} unique cloners` }, '14d Visitors: ', el('strong', { text: fmtInt(repo.traffic.uniqueVisitors14d) }))
            : null;
          const statsRow = hasReleases
            ? el(
                'div',
                { class: 'repo-stats' },
                el('span', {}, 'Asset Hits: ', el('strong', { text: fmtInt(repo.totalDownloads) })),
                el('span', {}, 'Installers: ', el('strong', { text: fmtInt(repo.installerDownloads) })),
                el('span', {}, 'Filtered: ', el('strong', { text: fmtInt(repo.estHumanInstalls) })),
                repoTrafficSpan,
                el('span', {}, 'Stars: ', el('strong', { text: fmtInt(repo.stars) }))
              )
            : el(
                'div',
                { class: 'repo-stats' },
                el('span', {}, 'Stars: ', el('strong', { text: fmtInt(repo.stars) })),
                el('span', {}, 'Forks: ', el('strong', { text: fmtInt(repo.forks) })),
                repoTrafficSpan,
                el('span', {}, 'Open issues: ', el('strong', { text: fmtInt(repo.openIssues) })),
                el('span', { class: 'field-hint', text: 'No binary releases' })
              );
          const card = el(
            'div',
            { class: 'repo-card' },
            el(
              'div',
              { class: 'repo-card-head' },
              repoUrl
                ? el('a', { class: 'repo-name', href: repoUrl, target: '_blank', rel: 'noopener noreferrer', text: repo.repo })
                : el('span', { class: 'repo-name', text: repo.repo }),
              el('span', { class: tagCls, text: tagText })
            ),
            statsRow,
            osTags.length > 0
              ? el(
                  'div',
                  { class: 'os-pills' },
                  ...osTags.map(([k, v]) => el('span', { class: k === 'CHK' ? 'pill' : 'pill pill-gh', text: `${k} ${fmtInt(v)}` }))
                )
              : null
          );

          if (repo.latestAssets && repo.latestAssets.length > 0) {
            const assetList = el('div', { class: 'asset-list' });
            for (const a of repo.latestAssets) {
              assetList.appendChild(
                el(
                  'div',
                  { class: 'asset-row' },
                  el('span', { class: 'asset-name', title: a.name, text: a.name }),
                  el(
                    'span',
                    { class: 'mono' },
                    a.isInstaller
                      ? `${fmtInt(a.downloadCount)} hits (${fmtInt(a.estHumanInstalls)} filtered)`
                      : `${fmtInt(a.downloadCount)} checksum`
                  )
                )
              );
            }
            card.appendChild(
              el(
                'details',
                { class: 'asset-details' },
                el('summary', { text: `Latest release assets (${repo.latestAssets.length})` }),
                assetList
              )
            );
          }

          grid.appendChild(card);
        }
        body.appendChild(grid);
      }

      if (gh.trackedPrs && gh.trackedPrs.length > 0) {
        const prStrip = el('div', { class: 'pr-strip' });
        for (const pr of gh.trackedPrs) {
          const prHref = safeHref(pr.url);
          const statusCls = pr.status === 'Merged' ? 'pill pill-green' : pr.status === 'Open' ? 'pill pill-cyan' : 'pill';
          prStrip.appendChild(
            el(
              'div',
              { class: 'pr-row' },
              el(
                'div',
                { class: 'comment-author-wrap' },
                el('span', { class: statusCls, text: pr.status }),
                prHref
                  ? el('a', { href: prHref, target: '_blank', rel: 'noopener noreferrer', text: `${pr.repo} #${pr.number}` })
                  : el('span', { class: 'mono', text: `${pr.repo} #${pr.number}` }),
                el('span', { text: pr.title })
              ),
              el(
                'div',
                { class: 'os-pills' },
                ...(pr.labels || []).slice(0, 3).map((lb) =>
                  el('span', { class: /passed/i.test(lb) ? 'pill pill-green' : 'pill', text: lb })
                )
              )
            )
          );
        }
        body.appendChild(prStrip);
      }
    }
  }

  if (pkgConfigured) {
    const pkgGrid = el('div', { class: 'pkg-grid' });
    for (const item of pkgs.items) {
      const href = safeHref(item.url);
      const regBadge = item.registry === 'npm' ? 'pill-red' : item.registry === 'pypi' ? 'pill-cyan' : 'pill-fb';
      const primaryMetric = item.indexing
        ? `${item.version ? `v${item.version} ` : ''}published`
        : item.registry === 'docker'
          ? `${fmtInt(item.total)} total pulls`
          : `${fmtInt(item.monthly)} / 30d`;
      const secondaryMetric = item.indexing
        ? 'Stats sync ~24h'
        : item.registry === 'docker'
          ? `${fmtInt(item.stars)} Docker stars`
          : `${fmtInt(item.weekly)} / 7d`;

      pkgGrid.appendChild(
        el(
          'div',
          { class: 'pkg-card' },
          el(
            'div',
            { class: 'repo-card-head' },
            href
              ? el('a', { class: 'repo-name mono', href, target: '_blank', rel: 'noopener noreferrer', text: item.name })
              : el('span', { class: 'repo-name mono', text: item.name }),
            el('span', { class: `pill ${regBadge}`, text: item.registry.toUpperCase() })
          ),
          item.ok
            ? el(
                'div',
                { class: 'repo-stats' },
                el('strong', { text: primaryMetric }),
                el('span', { text: secondaryMetric })
              )
            : el('div', { class: 'field-hint', text: item.error || 'Unavailable' })
        )
      );
    }
    body.appendChild(pkgGrid);
  }
}

function renderFunnel(snap) {
  const panel = $('funnelPanel');
  const fn = snap.funnel;
  if (!fn || !fn.configured) {
    panel.classList.add('hidden');
    return;
  }

  panel.classList.remove('hidden');
  $('funnelTitle').textContent = fn.label || 'Store & Funnel';
  const meta = $('funnelMeta');
  const body = $('funnelBody');
  meta.textContent = '';
  body.textContent = '';

  meta.appendChild(el('span', { class: 'pill pill-green', text: 'Zero-PII Verified' }));
  meta.appendChild(el('span', { class: 'pill mono', text: `${fn.windowDays || 30}d Window` }));

  if (!fn.ok) {
    body.appendChild(el('div', { class: 'empty-state', text: `Funnel endpoint warning: ${fn.error || 'Unavailable'}` }));
    return;
  }

  body.appendChild(
    el(
      'div',
      { class: 'metric-strip' },
      el('div', { class: 'mini-metric' }, el('div', { class: 'mini-metric-label', text: 'Gross Revenue' }), el('div', { class: 'mini-metric-val', text: fn.grossRevenueFormatted || '$0.00' })),
      el('div', { class: 'mini-metric' }, el('div', { class: 'mini-metric-label', text: 'Completed Orders' }), el('div', { class: 'mini-metric-val', text: fmtInt(fn.ordersCount) })),
      el('div', { class: 'mini-metric' }, el('div', { class: 'mini-metric-label', text: 'Checkout Clicks' }), el('div', { class: 'mini-metric-val', text: fmtInt(fn.checkoutClicks) })),
      el('div', { class: 'mini-metric' }, el('div', { class: 'mini-metric-label', text: 'Conversion Rate' }), el('div', { class: 'mini-metric-val', text: `${Number(fn.overallConversionPct || 0).toFixed(2)}%` }))
    )
  );

  if (fn.products && fn.products.length > 0) {
    const table = el(
      'table',
      { class: 'data-table' },
      el(
        'thead',
        {},
        el(
          'tr',
          {},
          el('th', { text: 'Product' }),
          el('th', { class: 'num-col', text: 'Downloads' }),
          el('th', { class: 'num-col', text: 'Clicks' }),
          el('th', { class: 'num-col', text: 'Orders' }),
          el('th', { class: 'num-col', text: 'Gross' }),
          el('th', { class: 'num-col', text: 'Conv.' })
        )
      ),
      el(
        'tbody',
        {},
        ...fn.products.map((p) =>
          el(
            'tr',
            {},
            el('td', { text: p.label || p.product }),
            el('td', { class: 'num-col', text: fmtInt(p.downloads) }),
            el('td', { class: 'num-col', text: fmtInt(p.checkoutClicks) }),
            el('td', { class: 'num-col', text: fmtInt(p.completedOrders) }),
            el('td', { class: 'num-col mono', text: p.grossFormatted || '$0.00' }),
            el('td', { class: 'num-col', text: `${Number(p.conversionPct || 0).toFixed(2)}%` })
          )
        )
      )
    );
    body.appendChild(el('div', { class: 'table-wrap' }, table));
  }
}

function updateInboxTabUi(snap) {
  const tab = state.inboxTab;
  const si = snap?.supportInbox || {};
  const counts = si.counts || {};
  const p0 = Number(counts.p0 || 0);
  const totalSupport = Number(counts.total || 0);
  const totalDrafts = Number(state.draftCounts?.total || state.drafts.length || 0);

  $('btnTabComments').classList.toggle('active', tab === 'comments');
  $('btnTabComments').setAttribute('aria-selected', String(tab === 'comments'));
  $('btnTabSupport').classList.toggle('active', tab === 'support');
  $('btnTabSupport').setAttribute('aria-selected', String(tab === 'support'));
  $('btnTabDrafts').classList.toggle('active', tab === 'drafts');
  $('btnTabDrafts').setAttribute('aria-selected', String(tab === 'drafts'));

  $('btnTabSupport').textContent = p0 > 0
    ? `Support Inbox (${p0} P0 | ${totalSupport})`
    : totalSupport > 0
      ? `Support Inbox (${totalSupport})`
      : 'Support Inbox';
  $('btnTabDrafts').textContent = totalDrafts > 0 ? `Draft Queue (${totalDrafts})` : 'Draft Queue';

  $('commentInboxView').classList.toggle('hidden', tab !== 'comments');
  $('supportInboxView').classList.toggle('hidden', tab !== 'support');
  $('draftQueueView').classList.toggle('hidden', tab !== 'drafts');

  if (tab === 'support') {
    $('inboxPanelTitle').textContent = 'Headless Support Inbox';
    $('inboxPanelDesc').textContent = 'Strictly read-only Gmail priority triage (Inbox, Spam, Promotions) + YouTube held-for-review comments';
  } else if (tab === 'drafts') {
    $('inboxPanelTitle').textContent = 'Local Draft Queue & Post Scheduler';
    $('inboxPanelDesc').textContent = 'Plan Hook A/B/C drafts on local disk (drafts.json) with live X/Shorts limits, hygiene linter, and 1-click captions.json export';
  } else {
    $('inboxPanelTitle').textContent = 'Unified Comment Inbox';
    $('inboxPanelDesc').textContent = 'Outside comments across connected official APIs with 1-click replies';
  }
}

function getDraftFormValues() {
  const platforms = [...document.querySelectorAll('input[name="draftPlatform"]:checked')].map((n) => n.value);
  return {
    title: $('draftTitle').value.trim(),
    shortTitle: $('draftShortTitle').value.trim(),
    productTag: $('draftProductTag').value.trim() || 'General',
    hookVariant: $('draftHookVariant').value || 'A',
    status: $('draftStatus').value || 'idea',
    scheduledFor: $('draftScheduledFor').value.trim(),
    platforms,
    caption: $('draftCaption').value.trim(),
    xText: $('draftXText').value.trim(),
    tags: parseCsvList($('draftTags').value),
    packPath: $('draftPackPath').value.trim(),
  };
}

function updateDraftEditorLint() {
  const v = getDraftFormValues();
  const shortEff = v.shortTitle || v.title;
  const xEff = v.xText || v.caption || v.title;
  const combined = `${v.title}\n${v.shortTitle}\n${v.caption}\n${v.xText}`;

  const titleCountEl = $('draftTitleCount');
  titleCountEl.textContent = `${v.title.length}/100`;
  titleCountEl.classList.toggle('draft-char-over', v.title.length > 100);

  const shortCountEl = $('draftShortCount');
  shortCountEl.textContent = `${shortEff.length}/100`;
  shortCountEl.classList.toggle('draft-char-over', v.platforms.includes('youtube_shorts') && shortEff.length > 100);

  const xCountEl = $('draftXCount');
  xCountEl.textContent = `${xEff.length}/280`;
  xCountEl.classList.toggle('draft-char-over', v.platforms.includes('x') && xEff.length > 280);

  const bar = $('draftLintBar');
  bar.textContent = '';

  const hasDash = /[\u2013\u2014]/.test(combined);
  const hasAngles = (v.platforms.includes('youtube') || v.platforms.includes('youtube_shorts')) && /[<>]/.test(`${v.title}\n${v.shortTitle}\n${v.caption}`);
  const xOver = v.platforms.includes('x') && xEff.length > 280;
  const shortsOver = v.platforms.includes('youtube_shorts') && shortEff.length > 100;
  const mentionsSlogan = /scary\s+good|boobyte:\s*programming/i.test(combined);
  const exactSlogan = combined.includes(OFFICIAL_SLOGAN);

  bar.appendChild(el('span', { class: hasDash ? 'pill pill-red' : 'pill pill-green', text: hasDash ? 'FAIL: Em/En Dash Found' : '0 Em/En Dashes' }));
  bar.appendChild(el('span', { class: xOver ? 'pill pill-red' : 'pill pill-green', text: `X ${xEff.length}/280` }));
  bar.appendChild(el('span', { class: shortsOver ? 'pill pill-red' : 'pill pill-green', text: `Shorts ${shortEff.length}/100` }));
  if (hasAngles) {
    bar.appendChild(el('span', { class: 'pill pill-red', text: 'FAIL: Raw < or > Breaks YT API' }));
  }
  if (exactSlogan) {
    bar.appendChild(el('span', { class: 'pill pill-cyan', text: 'Verbatim Slogan OK' }));
  } else if (mentionsSlogan) {
    bar.appendChild(el('span', { class: 'pill pill-p1', text: 'Check Exact Brand Slogan' }));
  }
}

function openDraftEditor(draft = null) {
  state.editingDraftId = draft ? draft.id : null;
  $('draftEditorTitle').textContent = draft ? `Edit Draft (${draft.productTag || 'General'})` : 'New Local Draft';
  $('draftTitle').value = draft?.title || '';
  $('draftShortTitle').value = draft?.shortTitle || '';
  $('draftProductTag').value = draft?.productTag || '';
  $('draftHookVariant').value = draft?.hookVariant || 'A';
  $('draftStatus').value = draft?.status || 'idea';
  $('draftScheduledFor').value = draft?.scheduledFor ? String(draft.scheduledFor).slice(0, 16) : '';
  $('draftCaption').value = draft?.caption || '';
  $('draftXText').value = draft?.xText || '';
  $('draftTags').value = Array.isArray(draft?.tags) ? draft.tags.join(', ') : '';
  $('draftPackPath').value = draft?.packPath || '';

  const activePlats = new Set(Array.isArray(draft?.platforms) ? draft.platforms : ['youtube', 'youtube_shorts', 'tiktok', 'instagram_reels', 'facebook_page', 'x']);
  for (const box of document.querySelectorAll('input[name="draftPlatform"]')) {
    box.checked = activePlats.has(box.value);
  }
  $('btnSaveDraft').disabled = Boolean(state.demoMode);
  $('draftEditorHint').textContent = state.demoMode
    ? 'Demo Mode: previewing editor & linter. Exit Demo Mode to save drafts to local drafts.json.'
    : 'Saved strictly on local disk (drafts.json, zero cloud sync).';
  $('draftForm').classList.remove('hidden');
  updateDraftEditorLint();
}

async function loadDrafts() {
  const res = await apiJson('/api/drafts');
  if (res.ok) {
    state.drafts = Array.isArray(res.drafts) ? res.drafts : [];
    state.draftCounts = res.counts || { total: state.drafts.length, scheduledUpcoming: 0, byStatus: {} };
    renderDraftQueue();
    if (state.snapshot) updateInboxTabUi(state.snapshot);
  }
}

async function exportDraftPack(draft) {
  const res = await apiJson(`/api/drafts/${encodeURIComponent(draft.id)}/export`);
  if (!res.ok || !res.pack) {
    showToast(res.error || 'Could not export Ready Pack JSON.', true);
    return;
  }
  const jsonText = JSON.stringify(res.pack, null, 2) + '\n';
  const blob = new Blob([jsonText], { type: 'application/json' });
  const blobUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = blobUrl;
  a.download = `${res.pack.slug || 'draft'}-captions.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(blobUrl), 2000);
  if (navigator.clipboard) {
    navigator.clipboard.writeText(jsonText).catch(() => {});
  }
  showToast(`Exported Ready Pack captions.json for "${draft.title.slice(0, 36)}".`);
}

function renderDraftQueue() {
  const filtersEl = $('draftFilters');
  const listEl = $('draftQueueList');
  const meta = $('inboxMeta');
  if (!filtersEl || !listEl) return;
  filtersEl.textContent = '';
  listEl.textContent = '';

  const counts = state.draftCounts?.byStatus || {};
  if (state.inboxTab === 'drafts') {
    meta.textContent = '';
    if (Number(state.draftCounts?.scheduledUpcoming || 0) > 0) {
      meta.appendChild(el('span', { class: 'pill pill-cyan mono', text: `${state.draftCounts.scheduledUpcoming} Scheduled` }));
    }
    meta.appendChild(el('span', { class: 'pill mono', text: `${state.drafts.length} Local Drafts` }));
  }

  const filterSpecs = [
    ['all', 'All', state.drafts.length],
    ...DRAFT_STATUS_ORDER.map((st) => [st, st.charAt(0).toUpperCase() + st.slice(1), Number(counts[st] || 0)]),
  ];
  for (const [key, label, cnt] of filterSpecs) {
    filtersEl.appendChild(
      el('button', {
        type: 'button',
        class: `filter-pill${state.draftFilter === key ? ' active' : ''}`,
        text: `${label} (${cnt})`,
        onClick: () => {
          state.draftFilter = key;
          renderDraftQueue();
        },
      })
    );
  }

  const visible = state.draftFilter === 'all'
    ? state.drafts
    : state.drafts.filter((d) => d.status === state.draftFilter);

  if (visible.length === 0) {
    listEl.appendChild(
      el('div', {
        class: 'empty-state',
        text: state.drafts.length === 0
          ? 'No local drafts yet. Click "+ New Draft" to queue your next cross-platform release with live character counters and captions.json export.'
          : 'No drafts match this pipeline status filter.',
      })
    );
    return;
  }

  for (const d of visible) {
    const lint = d.lint || { ok: true, errors: [], warnings: [], counts: { xLen: 0, shortTitleLen: 0 } };
    const statusPillCls =
      d.status === 'published' ? 'pill pill-green' : d.status === 'scheduled' ? 'pill pill-cyan' : d.status === 'rendered' ? 'pill pill-p1' : 'pill';
    const nextIdx = DRAFT_STATUS_ORDER.indexOf(d.status) + 1;
    const nextStatus = nextIdx > 0 && nextIdx < DRAFT_STATUS_ORDER.length ? DRAFT_STATUS_ORDER[nextIdx] : '';

    const schedText = d.scheduledFor
      ? new Date(d.scheduledFor).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
      : 'Unscheduled';

    const card = el(
      'div',
      { class: `draft-card status-${d.status}` },
      el(
        'div',
        { class: 'comment-head' },
        el(
          'div',
          { class: 'comment-author-wrap' },
          el('span', { class: statusPillCls, text: String(d.status || 'idea').toUpperCase() }),
          el('span', { class: 'pill mono', text: `HOOK ${d.hookVariant || 'A'}` }),
          d.productTag ? el('span', { class: 'pill', text: d.productTag }) : null,
          el('span', {
            class: lint.ok ? 'pill pill-green' : 'pill pill-red',
            text: lint.ok ? `HYGIENE OK | X ${lint.counts?.xLen ?? 0}/280` : `${lint.errors.length} LINT ISSUE${lint.errors.length === 1 ? '' : 'S'}`,
          })
        ),
        el('span', { class: 'comment-time mono', text: schedText })
      ),
      el('div', { class: 'comment-author', text: d.title }),
      d.caption ? el('div', { class: 'comment-text', text: d.caption.slice(0, 220) + (d.caption.length > 220 ? '...' : '') }) : null,
      el(
        'div',
        { class: 'os-pills' },
        ...(d.platforms || []).map((p) => el('span', { class: 'pill mono', text: DRAFT_PLATFORM_LABELS[p] || p })),
        d.packPath ? el('span', { class: 'pill mono', text: d.packPath }) : null
      ),
      !lint.ok
        ? el('div', { class: 'reply-status is-err', text: lint.errors.join(' | ') })
        : lint.warnings?.length
          ? el('div', { class: 'field-hint', text: lint.warnings.join(' | ') })
          : null,
      el(
        'div',
        { class: 'draft-actions' },
        el('button', { type: 'button', class: 'btn btn-sm', text: 'Edit', onClick: () => openDraftEditor(d) }),
        nextStatus && !state.demoMode
          ? el('button', {
              type: 'button',
              class: 'btn btn-sm',
              text: `Advance -> ${nextStatus}`,
              onClick: async () => {
                const res = await apiJson(`/api/drafts/${encodeURIComponent(d.id)}`, {
                  method: 'PUT',
                  body: JSON.stringify({ status: nextStatus }),
                });
                if (res.ok) {
                  showToast(`Moved draft to ${nextStatus}.`);
                  await loadDrafts();
                } else {
                  showToast(res.error || 'Could not update draft.', true);
                }
              },
            })
          : null,
        el('button', { type: 'button', class: 'btn btn-sm btn-primary', text: 'Export Ready Pack JSON', onClick: () => exportDraftPack(d) }),
        !state.demoMode
          ? el('button', {
              type: 'button',
              class: 'btn btn-sm btn-danger',
              text: 'Delete',
              onClick: async () => {
                const res = await apiJson(`/api/drafts/${encodeURIComponent(d.id)}`, { method: 'DELETE' });
                if (res.ok) {
                  showToast('Local draft deleted.');
                  await loadDrafts();
                } else {
                  showToast(res.error || 'Delete failed.', true);
                }
              },
            })
          : null
      )
    );
    listEl.appendChild(card);
  }
}

function renderSupportInbox(snap) {
  const si = snap?.supportInbox || {
    ok: true,
    gmailConfigured: false,
    youtubeHeldAuthorized: false,
    setupHint: 'Run node scripts/oauth-gmail-readonly.mjs or click Connect Gmail (Read-Only) in Settings.',
    counts: { total: 0, p0: 0, p1: 0, p2: 0, gmailTotal: 0, youtubeHeld: 0, spam: 0, promotions: 0, unread: 0 },
    items: [],
  };
  const items = Array.isArray(si.items) ? si.items : [];
  const counts = si.counts || {};
  const filtersEl = $('supportFilters');
  const body = $('supportInboxBody');
  const meta = $('inboxMeta');
  filtersEl.textContent = '';
  body.textContent = '';

  if (state.inboxTab === 'support') {
    meta.textContent = '';
    if (Number(counts.p0 || 0) > 0) meta.appendChild(el('span', { class: 'pill pill-p0 mono', text: `${counts.p0} P0` }));
    if (Number(counts.p1 || 0) > 0) meta.appendChild(el('span', { class: 'pill pill-p1 mono', text: `${counts.p1} P1` }));
    meta.appendChild(
      el('span', {
        class: si.gmailConfigured ? 'pill pill-green mono' : 'pill mono',
        text: si.gmailConfigured ? 'GMAIL READ-ONLY' : 'GMAIL SETUP NEEDED',
      })
    );
  }

  const filterSpecs = [
    ['all', 'All', items.length],
    ['P0', 'P0 Red-Zone', Number(counts.p0 || 0)],
    ['P1', 'P1 High-Touch', Number(counts.p1 || 0)],
    ['P2', 'P2 Green-Zone', Number(counts.p2 || 0)],
    ['spam', 'Spam/Promo', items.filter((i) => i.folder === 'SPAM' || i.folder === 'PROMOTIONS').length],
    ['youtube_held', 'YT Held', Number(counts.youtubeHeld || 0)],
  ];

  for (const [key, label, cnt] of filterSpecs) {
    filtersEl.appendChild(
      el('button', {
        type: 'button',
        class: `filter-pill${state.supportFilter === key ? ' active' : ''}`,
        text: `${label} (${cnt})`,
        onClick: () => {
          state.supportFilter = key;
          renderSupportInbox(state.snapshot);
        },
      })
    );
  }

  if (!si.gmailConfigured) {
    const setupFallback = el('div', { id: 'supportOAuthFallback', class: 'field-hint hidden' });
    body.appendChild(
      el(
        'div',
        { class: 'unconfigured-strip' },
        el(
          'div',
          {},
          el('span', { text: si.setupHint || 'Authorize read-only Gmail (gmail.readonly) to poll Inbox, Spam, and Promotions headlessly.' }),
          setupFallback
        ),
        el('button', {
          type: 'button',
          class: 'btn btn-sm btn-primary',
          text: 'Connect Gmail (Read-Only)',
          onClick: () => startOAuthConnect('gmail_readonly', setupFallback),
        })
      )
    );
  } else if (si.gmailError) {
    body.appendChild(el('div', { class: 'empty-state', text: `Gmail Read-Only warning: ${si.gmailError}` }));
  }

  const visible = items.filter((item) => {
    if (state.supportFilter === 'all') return true;
    if (state.supportFilter === 'spam') return item.folder === 'SPAM' || item.folder === 'PROMOTIONS';
    if (state.supportFilter === 'youtube_held') return item.source === 'youtube_held';
    return item.priority === state.supportFilter;
  });

  if (visible.length === 0) {
    body.appendChild(
      el('div', {
        class: 'empty-state',
        text: si.gmailConfigured
          ? 'No matching priority support emails or held YouTube comments right now.'
          : 'Connect Gmail (Read-Only) or YouTube OAuth to populate the Headless Support Inbox.',
      })
    );
    return;
  }

  for (const item of visible) {
    const pKey = String(item.priority || 'P2').toLowerCase();
    const pCls = pKey === 'p0' ? 'pill-p0' : pKey === 'p1' ? 'pill-p1' : 'pill-p2';
    const cardCls = `support-card priority-${pKey}`;
    const href = safeHref(item.url);

    body.appendChild(
      el(
        'div',
        { class: cardCls },
        el(
          'div',
          { class: 'comment-head' },
          el(
            'div',
            { class: 'comment-author-wrap' },
            el('span', { class: `pill ${pCls}`, text: item.priorityLabel || item.priority }),
            el('span', { class: 'pill mono', text: item.sourceLabel || item.source }),
            item.folder ? el('span', { class: item.folder === 'SPAM' ? 'pill pill-red' : 'pill', text: item.folder }) : null,
            item.category ? el('span', { class: 'pill', text: item.category }) : null,
            item.unread ? el('span', { class: 'pill pill-cyan', text: 'UNREAD' }) : null
          ),
          el('span', { class: 'comment-time', text: fmtRelativeTime(item.receivedAt) })
        ),
        el('div', { class: 'comment-author', text: item.subject || '(No subject)' }),
        el('div', { class: 'comment-context', text: `From: ${item.from || 'Unknown'}` }),
        el('div', { class: 'comment-text', text: item.snippet || '(No preview snippet)' }),
        href
          ? el('div', {}, el('a', { class: 'quick-link', href, target: '_blank', rel: 'noopener noreferrer', text: item.source === 'youtube_held' ? 'Review in YouTube Studio' : 'Open in Gmail' }))
          : null
      )
    );
  }
}

function renderOAuthFallbackStatus(container, message, authUrl) {
  if (!container) return;
  container.textContent = '';
  container.classList.remove('hidden');
  container.appendChild(document.createTextNode(`${message} `));
  const link = el('a', {
    class: 'quick-link',
    href: authUrl,
    target: '_blank',
    rel: 'noopener noreferrer',
    text: 'Open Google Consent ->',
  });
  container.appendChild(link);
}

async function startOAuthConnect(provider, extraStatusEl = null) {
  const statusEl = $('oauthConnectStatus');
  let popup = null;
  try {
    popup = window.open('about:blank', '_blank');
    if (popup) popup.opener = null;
  } catch {
    popup = null;
  }

  if (statusEl) statusEl.textContent = `Starting ${provider} loopback PKCE flow...`;
  if (extraStatusEl) {
    extraStatusEl.classList.remove('hidden');
    extraStatusEl.textContent = `Starting ${provider} loopback PKCE flow...`;
  }

  let res;
  try {
    res = await apiJson('/api/oauth/start', {
      method: 'POST',
      body: JSON.stringify({ provider }),
    });
  } catch (err) {
    res = { ok: false, error: err?.message || 'Could not start OAuth flow.' };
  }

  const safeAuthUrl = safeHref(res?.authUrl);
  if (!res?.ok || !safeAuthUrl) {
    try {
      if (popup && !popup.closed) popup.close();
    } catch {
      // ignore close errors
    }
    const errText = res?.error || 'Could not start OAuth flow.';
    if (statusEl) statusEl.textContent = errText;
    if (extraStatusEl) {
      extraStatusEl.classList.remove('hidden');
      extraStatusEl.textContent = errText;
    }
    showToast(errText, true);
    return;
  }

  let openedPopup = false;
  if (popup && !popup.closed) {
    try {
      popup.location.href = safeAuthUrl;
      openedPopup = true;
    } catch {
      try { popup.close(); } catch { /* ignore */ }
    }
  }

  const modeLabel = res.mode === 'local_pkce' ? 'Direct Local PKCE' : 'Stateless boobyte.com/pulse/oauth Broker';
  const msg = openedPopup
    ? `Opened ${res.label} (${modeLabel}, scope: ${res.scope}). Complete consent in the new tab, or click here:`
    : `Popup blocked for ${res.label} (${modeLabel}). Click to continue consent:`;

  renderOAuthFallbackStatus(statusEl, msg, safeAuthUrl);
  if (extraStatusEl && extraStatusEl !== statusEl) {
    renderOAuthFallbackStatus(extraStatusEl, msg, safeAuthUrl);
  }
  showToast(openedPopup ? `Opened ${res.label} OAuth flow.` : `Click "Open Google Consent ->" to continue ${res.label} OAuth.`);
}

function renderInbox(snap) {
  updateInboxTabUi(snap);
  const comments = Array.isArray(snap.comments) ? snap.comments : [];
  const filtersEl = $('inboxFilters');
  const body = $('inboxBody');
  const meta = $('inboxMeta');
  filtersEl.textContent = '';
  body.textContent = '';
  if (state.inboxTab === 'comments') meta.textContent = '';

  const filteredByOwner = state.hideOwner ? comments.filter((c) => !c.isOwner) : comments;
  const counts = { all: filteredByOwner.length, youtube: 0, instagram: 0, facebook: 0, x: 0 };
  for (const c of filteredByOwner) {
    if (counts[c.platform] !== undefined) counts[c.platform] += 1;
  }

  const visible = state.commentFilter === 'all'
    ? filteredByOwner
    : filteredByOwner.filter((c) => c.platform === state.commentFilter);

  if (state.inboxTab === 'comments') {
    meta.appendChild(
      el('span', {
        class: 'pill mono',
        text: state.commentFilter === 'all' ? `${visible.length} Showing` : `${visible.length} of ${counts.all} Showing`,
      })
    );
  }

  for (const key of ['all', 'youtube', 'instagram', 'facebook', 'x']) {
    const label = key === 'all' ? 'All' : PLATFORM_META[key].label;
    const btn = el('button', {
      type: 'button',
      class: `filter-pill${state.commentFilter === key ? ' active' : ''}`,
      text: `${label} (${counts[key]})`,
      onClick: () => {
        state.commentFilter = key;
        renderInbox(state.snapshot);
      },
    });
    filtersEl.appendChild(btn);
  }

  if (visible.length === 0) {
    body.appendChild(
      el('div', {
        class: 'empty-state',
        text: 'No matching comments in the inbox right now. Outside comments from YouTube Data API, Instagram, Facebook, and X appear here automatically.',
      })
    );
    return;
  }

  for (const c of visible) {
    const pm = PLATFORM_META[c.platform] || { label: c.platformLabel || c.platform, pill: '' };
    const postHref = safeHref(c.postUrl);
    const card = el('div', { class: `comment-card${c.isNew ? ' is-new' : ''}` });

    card.appendChild(
      el(
        'div',
        { class: 'comment-head' },
        el(
          'div',
          { class: 'comment-author-wrap' },
          el('span', { class: `pill ${pm.pill}`, text: pm.short || pm.label }),
          el('span', { class: 'comment-author', text: c.author || 'Unknown' }),
          c.heldForReview ? el('span', { class: 'pill pill-p1', text: 'HELD REVIEW' }) : null,
          c.isNew ? el('span', { class: 'pill pill-cyan', text: 'NEW' }) : null,
          c.isOwner ? el('span', { class: 'pill', text: 'YOU' }) : null
        ),
        el('span', { class: 'comment-time', text: fmtRelativeTime(c.createdAt) })
      )
    );

    const cleanCommentText = String(c.text || '').trim();
    card.appendChild(
      el('div', {
        class: cleanCommentText ? 'comment-text' : 'comment-text field-hint',
        text: cleanCommentText || '(Emoji, sticker, or empty comment)',
      })
    );

    if (c.postTitle) {
      card.appendChild(
        el(
          'div',
          { class: 'comment-context' },
          'On: ',
          postHref
            ? el('a', { href: postHref, target: '_blank', rel: 'noopener noreferrer', text: c.postTitle })
            : el('span', { text: c.postTitle })
        )
      );
    }

    if (c.canReplyDirect) {
      const statusNode = el('div', { class: 'reply-status hidden' });
      const input = el('input', {
        type: 'text',
        class: 'reply-input',
        placeholder: snap.demoMode ? 'Demo mode (connect accounts to send real replies)' : `Reply directly via official ${pm.label} API...`,
        maxlength: '280',
        disabled: Boolean(snap.demoMode),
      });
      const sendBtn = el('button', {
        type: 'submit',
        class: 'btn btn-sm btn-primary',
        text: 'Reply',
        disabled: Boolean(snap.demoMode),
      });
      const form = el(
        'form',
        {
          class: 'reply-form',
          onSubmit: async (ev) => {
            ev.preventDefault();
            const message = input.value.trim();
            if (!message) return;
            sendBtn.disabled = true;
            sendBtn.textContent = 'Sending...';
            statusNode.classList.add('hidden');
            const out = await apiJson('/api/reply', {
              method: 'POST',
              body: JSON.stringify({ platform: c.platform, commentId: c.id, message }),
            });
            sendBtn.disabled = false;
            sendBtn.textContent = 'Reply';
            if (out.ok) {
              input.value = '';
              statusNode.textContent = 'Reply posted via official API.';
              statusNode.className = 'reply-status';
              showToast(`Reply posted on ${pm.label}`);
            } else {
              statusNode.textContent = out.error || 'Reply failed.';
              statusNode.className = 'reply-status is-err';
            }
          },
        },
        input,
        sendBtn
      );
      card.appendChild(form);
      card.appendChild(statusNode);
    } else if (postHref) {
      card.appendChild(
        el(
          'div',
          {},
          el('a', { class: 'quick-link', href: postHref, target: '_blank', rel: 'noopener noreferrer', text: `Open in ${pm.label}` })
        )
      );
    }

    body.appendChild(card);
  }
}

function renderPlatforms(snap) {
  const body = $('platformsBody');
  const meta = $('platformsMeta');
  body.textContent = '';
  meta.textContent = '';

  const order = ['youtube', 'instagram', 'facebook', 'tiktok', 'x'];
  const active = [];
  const unconfigured = [];

  for (const key of order) {
    const p = snap.platforms?.[key];
    if (!p || p.unconfigured) unconfigured.push(PLATFORM_META[key].label);
    else active.push([key, p]);
  }

  meta.appendChild(el('span', { class: 'pill pill-green mono', text: `${active.filter(([, p]) => p.ok).length} Connected` }));

  for (const [key, p] of active) {
    const pm = PLATFORM_META[key];
    const badgeText = !p.ok
      ? 'ERROR'
      : p.apiMode === 'atom_feed'
        ? 'ZERO-KEY ATOM'
        : p.insightsMissingScope || p.missingScope
          ? 'PARTIAL SCOPE'
          : 'LIVE';
    const badgeCls = !p.ok
      ? 'pill-red'
      : p.apiMode === 'atom_feed'
        ? 'pill-cyan'
        : p.insightsMissingScope || p.missingScope
          ? 'pill-gold'
          : 'pill-green';

    const href = safeHref(p.url);
    const card = el(
      'div',
      { class: 'platform-card' },
      el(
        'div',
        { class: 'platform-card-head' },
        el(
          'div',
          { class: 'comment-author-wrap' },
          el('span', { class: `pill ${pm.pill}`, text: pm.label }),
          href
            ? el('a', { href, target: '_blank', rel: 'noopener noreferrer', text: p.handle || pm.label })
            : el('span', { text: p.handle || pm.label })
        ),
        el('span', { class: `pill ${badgeCls}`, text: badgeText })
      )
    );

    if (!p.ok) {
      card.appendChild(el('div', { class: 'field-hint', text: p.error || 'Connection error' }));
    } else {
      const s = p.stats || {};
      const statSpans = [
        el('span', {}, 'Views: ', el('strong', { text: fmtInt(s.views) })),
        el('span', {}, 'Likes: ', el('strong', { text: fmtInt(s.likes) })),
        el('span', {}, 'Followers: ', el('strong', { text: fmtInt(s.followers) })),
      ];
      if (s.reach) statSpans.push(el('span', {}, 'Reach: ', el('strong', { text: fmtInt(s.reach) })));
      card.appendChild(el('div', { class: 'platform-stats-row' }, ...statSpans));

      if (p.insightsHint || p.scopeHint) {
        card.appendChild(el('div', { class: 'field-hint', text: p.insightsHint || p.scopeHint }));
      }

      const items = (p.items || []).slice(0, 3);
      if (items.length > 0) {
        const list = el('div', { class: 'post-list' });
        for (const it of items) {
          const itemHref = safeHref(it.url);
          list.appendChild(
            el(
              'div',
              { class: 'post-row' },
              itemHref
                ? el('a', { class: 'post-title', href: itemHref, target: '_blank', rel: 'noopener noreferrer', text: it.title || 'Untitled', title: it.title })
                : el('span', { class: 'post-title', text: it.title || 'Untitled' }),
              el('span', { class: 'post-metrics', text: `${fmtCompact(it.views)} v | ${fmtCompact(it.likes)} l` })
            )
          );
        }
        card.appendChild(list);
      }
    }

    body.appendChild(card);
  }

  if (unconfigured.length > 0) {
    body.appendChild(
      el(
        'div',
        { class: 'unconfigured-strip' },
        el('span', { text: `Optional official APIs not connected yet: ${unconfigured.join(', ')}` }),
        el('button', { type: 'button', class: 'btn btn-sm', text: 'Connect in Vault', onClick: () => openSettingsModal() })
      )
    );
  }
}

function renderAll(snap) {
  state.snapshot = snap;
  state.demoMode = Boolean(snap.demoMode);
  renderHeaderAndBanner(snap);
  renderKpis(snap);
  renderShowdown(snap);
  renderReleasesAndPackages(snap);
  renderFunnel(snap);
  renderInbox(snap);
  renderSupportInbox(snap);
  renderPlatforms(snap);

  if (snap.needsOnboarding && !snap.demoMode && !state.onboardingDismissed) {
    openOnboardingModal();
  }
}

/* ============================================================
 * OLED Growth / Launch Flex Card Canvas Studio
 * ============================================================ */

function fitText(ctx, text, maxWidth) {
  const str = String(text || '');
  if (ctx.measureText(str).width <= maxWidth) return str;
  let cut = str;
  while (cut.length > 4 && ctx.measureText(`${cut}...`).width > maxWidth) {
    cut = cut.slice(0, -1);
  }
  return `${cut}...`;
}

function drawRoundedRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function renderFlexCanvas() {
  const snap = state.snapshot;
  if (!snap) return;
  const canvas = $('flexCanvas');
  const isSquare = state.flex.format === 'square';
  const W = isSquare ? 1080 : 1200;
  const H = isSquare ? 1080 : 675;
  if (canvas.width !== W || canvas.height !== H) {
    canvas.width = W;
    canvas.height = H;
  }

  const ctx = canvas.getContext('2d');
  const theme = ACCENT_THEMES[state.flex.accent] || ACCENT_THEMES.cyan;
  const pad = isSquare ? 56 : 46;

  // Pure #000000 OLED canvas
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, W, H);

  // Subtle architectural corner frame
  ctx.strokeStyle = '#182436';
  ctx.lineWidth = 2;
  drawRoundedRect(ctx, 20, 20, W - 40, H - 40, 20);
  ctx.stroke();

  // Top accent bar
  ctx.fillStyle = theme.primary;
  drawRoundedRect(ctx, 20, 20, W - 40, 6, 3);
  ctx.fill();

  // Header pulse mark + title
  const pulseX = pad;
  const pulseY = isSquare ? pad + 8 : pad + 2;
  ctx.strokeStyle = theme.primary;
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(pulseX, pulseY + 18);
  ctx.lineTo(pulseX + 10, pulseY + 18);
  ctx.lineTo(pulseX + 15, pulseY + 4);
  ctx.lineTo(pulseX + 22, pulseY + 30);
  ctx.lineTo(pulseX + 28, pulseY + 11);
  ctx.lineTo(pulseX + 33, pulseY + 18);
  ctx.lineTo(pulseX + 44, pulseY + 18);
  ctx.stroke();

  const subtitle = state.flex.subtitle.trim() || snap.brandName || 'My Studio';
  const presetMeta = MILESTONE_PRESETS[state.flex.preset] || MILESTONE_PRESETS.overview;
  ctx.fillStyle = theme.primary;
  ctx.font = '700 20px "Segoe UI", -apple-system, sans-serif';
  const maxSubW = presetMeta.badgeText ? W - pad * 2 - 420 : W - pad * 2 - 220;
  ctx.fillText(fitText(ctx, subtitle.toUpperCase(), Math.max(140, maxSubW)), pulseX + 58, pulseY + 25);

  // Date stamp pill on top right
  const stamp = new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  ctx.font = '600 17px Consolas, monospace';
  const stampW = ctx.measureText(stamp).width + 28;
  ctx.fillStyle = '#0A0F18';
  ctx.strokeStyle = '#24344B';
  ctx.lineWidth = 1.5;
  drawRoundedRect(ctx, W - pad - stampW, pulseY, stampW, 34, 17);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#9BB0C9';
  ctx.fillText(stamp, W - pad - stampW + 14, pulseY + 23);

  // Optional Milestone Preset badge pill beside date stamp
  if (presetMeta.badgeText) {
    ctx.font = '700 14px Consolas, monospace';
    const badgeW = ctx.measureText(presetMeta.badgeText).width + 24;
    const badgeX = W - pad - stampW - badgeW - 10;
    ctx.fillStyle = theme.soft;
    ctx.strokeStyle = theme.border;
    ctx.lineWidth = 1.5;
    drawRoundedRect(ctx, badgeX, pulseY + 2, badgeW, 30, 15);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = theme.primary;
    ctx.fillText(presetMeta.badgeText, badgeX + 12, pulseY + 22);
  }

  // Headline
  const headlineY = isSquare ? pulseY + 78 : pulseY + 66;
  ctx.fillStyle = '#F5F8FD';
  ctx.font = isSquare ? '800 46px "Segoe UI", -apple-system, sans-serif' : '800 40px "Segoe UI", -apple-system, sans-serif';
  ctx.fillText(fitText(ctx, state.flex.headline || 'Launch & Growth Snapshot', W - pad * 2), pad, headlineY);

  // Assemble chosen stat tiles
  const t = snap.totals || {};
  const d = snap.deltas || {};
  const tiles = [];
  if (state.flex.showViews) {
    tiles.push({
      label: 'TOTAL TRACKED VIEWS',
      value: fmtInt(t.views),
      sub: d.views > 0 ? `+${fmtInt(d.views)} recent | ${fmtInt(t.likes)} likes` : `${fmtInt(t.likes)} likes across platforms`,
      accent: theme.primary,
    });
  }
  if (state.flex.showInstalls) {
    const hasUniqueTraffic = Boolean(t.githubTrafficAvailable && Number(t.githubUniqueVisitors14d || 0) > 0);
    tiles.push({
      label: 'GITHUB ASSET HITS',
      value: fmtInt(t.githubDownloads),
      sub: hasUniqueTraffic
        ? `${fmtInt(t.githubUniqueVisitors14d)} unique GH visitors (14d) | incl. bots/VMs`
        : `${fmtInt(t.githubInstallerDownloads)} installer hits | incl. winget VMs & bots`,
      accent: '#22E58A',
    });
  }
  if (state.flex.showStars) {
    if (Number(t.githubStars || 0) > 0) {
      tiles.push({
        label: 'GITHUB STARS',
        value: fmtInt(t.githubStars),
        sub: `${fmtInt(t.followers)} total followers`,
        accent: '#FFB020',
      });
    } else {
      const igReach = Number(snap.platforms?.instagram?.stats?.reach || 0);
      tiles.push({
        label: 'AUDIENCE & ENGAGEMENT',
        value: fmtInt(t.followers),
        sub: igReach > 0 ? `${fmtInt(igReach)} IG reach | ${fmtInt(t.likes)} likes` : `${fmtInt(t.likes)} likes | ${fmtInt(t.comments)} comments`,
        accent: '#FFB020',
      });
    }
  }
  if (state.flex.showPackages) {
    const pkgItems = Array.isArray(snap.packages?.items) ? snap.packages.items : [];
    const indexingPkg = pkgItems.find((i) => i && i.ok && i.indexing);
    if (snap.packages?.configured || Number(t.packageMonthlyDownloads || 0) > 0) {
      if (Number(t.packageMonthlyDownloads || 0) === 0 && indexingPkg) {
        tiles.push({
          label: 'NPM PACKAGE LIVE',
          value: indexingPkg.version ? `v${indexingPkg.version}` : 'LIVE',
          sub: `${indexingPkg.name} | npm stats sync ~24h`,
          accent: '#4D9BFF',
        });
      } else {
        tiles.push({
          label: 'PACKAGE DOWNLOADS (30D)',
          value: fmtInt(t.packageMonthlyDownloads),
          sub: `${fmtInt(snap.packages?.stats?.totalDockerPulls || 0)} Docker pulls`,
          accent: '#4D9BFF',
        });
      }
    } else {
      const topPlat = snap.showdown?.topPlatform;
      const topMeta = topPlat?.platform ? PLATFORM_META[topPlat.platform] : null;
      const connectedCount = ['youtube', 'instagram', 'facebook', 'tiktok', 'x', 'github']
        .filter((k) => snap.platforms?.[k]?.ok).length;
      tiles.push({
        label: topMeta ? 'TOP VIDEO PLATFORM' : 'ACTIVE PLATFORMS',
        value: topMeta ? topMeta.label : String(connectedCount),
        sub: topMeta
          ? `${fmtPlural(topPlat.wins, 'showdown win')} | ${fmtInt(snap.showdown.totalMatchedClips)} clips`
          : `${fmtInt(snap.platforms?.github?.stats?.totalReleases || 0)} GitHub releases tracked`,
        accent: '#4D9BFF',
      });
    }
  }
  if (state.flex.showRevenue && snap.funnel?.configured) {
    tiles.push({
      label: 'STORE REVENUE (30D)',
      value: snap.funnel.grossRevenueFormatted || '$0.00',
      sub: `${fmtInt(snap.funnel.ordersCount)} orders | ${Number(snap.funnel.overallConversionPct || 0).toFixed(2)}% conv`,
      accent: '#22E58A',
    });
  }

  if (tiles.length === 0) {
    tiles.push({
      label: 'TOTAL TRACKED VIEWS',
      value: fmtInt(t.views),
      sub: 'Local-first release & channel stats',
      accent: theme.primary,
    });
  }

  const topShowdown = snap.showdown?.rows?.[0] || null;
  const topRepos = (snap.platforms?.github?.repos || [])
    .filter((r) => r && r.ok && r.releasesCount > 0)
    .slice(0, 4);
  const hasBottomBanner = Boolean(state.flex.showShowdown && (topShowdown || topRepos.length > 0));

  const shownTiles = tiles.slice(0, 4);
  const gridTop = headlineY + (isSquare ? 36 : 22);
  const gap = isSquare ? 18 : 14;
  const cols = isSquare ? 2 : Math.min(shownTiles.length, shownTiles.length === 3 ? 3 : 2);
  const rows = Math.ceil(shownTiles.length / cols);
  const tileW = (W - pad * 2 - gap * (cols - 1)) / cols;
  const tileH = hasBottomBanner
    ? (isSquare ? (rows === 1 ? 210 : 184) : (rows === 1 ? 186 : 134))
    : (isSquare ? (rows === 1 ? 300 : 265) : (rows === 1 ? 250 : 206));

  shownTiles.forEach((tile, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const tx = pad + col * (tileW + gap);
    const ty = gridTop + row * (tileH + gap);

    ctx.fillStyle = '#080C14';
    ctx.strokeStyle = '#1C293D';
    ctx.lineWidth = 1.5;
    drawRoundedRect(ctx, tx, ty, tileW, tileH, 14);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = tile.accent;
    drawRoundedRect(ctx, tx + 18, ty + 14, 36, 4, 2);
    ctx.fill();

    ctx.fillStyle = '#8FA1B8';
    ctx.font = '700 14px "Segoe UI", -apple-system, sans-serif';
    ctx.fillText(tile.label, tx + 18, ty + (isSquare ? 44 : 40));

    ctx.fillStyle = '#FFFFFF';
    const bigFontPx = hasBottomBanner ? (isSquare ? 50 : 42) : (isSquare ? 56 : 52);
    ctx.font = `700 ${bigFontPx}px Consolas, monospace`;
    const valY = hasBottomBanner
      ? (isSquare ? (rows === 1 ? 110 : 98) : (rows === 1 ? 104 : 88))
      : Math.round(tileH * 0.57);
    ctx.fillText(fitText(ctx, tile.value, tileW - 36), tx + 18, ty + valY);

    ctx.fillStyle = '#7F94AE';
    ctx.font = '500 15.5px "Segoe UI", -apple-system, sans-serif';
    ctx.fillText(fitText(ctx, tile.sub, tileW - 36), tx + 18, ty + tileH - (isSquare ? 24 : 20));
  });

  // Optional Bottom Feature Banner: Top Video Showdown OR Top Released GitHub Repos
  const afterGridY = gridTop + rows * tileH + (rows - 1) * gap + (isSquare ? 22 : 16);
  const footerY = H - (isSquare ? 46 : 38);
  const availShowdownH = footerY - 30 - afterGridY;

  if (hasBottomBanner && topShowdown && availShowdownH >= 112) {
    const boxH = Math.min(isSquare ? 245 : 136, availShowdownH);
    ctx.fillStyle = '#070B12';
    ctx.strokeStyle = theme.border;
    ctx.lineWidth = 1.5;
    drawRoundedRect(ctx, pad, afterGridY, W - pad * 2, boxH, 14);
    ctx.fill();
    ctx.stroke();

    const winMeta = topShowdown.winner ? PLATFORM_META[topShowdown.winner] : null;
    ctx.fillStyle = theme.primary;
    ctx.font = '700 14px "Segoe UI", -apple-system, sans-serif';
    ctx.fillText('TOP CROSS-PLATFORM VIDEO SHOWDOWN', pad + 20, afterGridY + 28);

    if (winMeta) {
      const pillTxt = `WINNER: ${winMeta.label.toUpperCase()} (${topShowdown.winnerSharePct}%)`;
      ctx.font = '700 14px Consolas, monospace';
      const pw = ctx.measureText(pillTxt).width + 24;
      ctx.fillStyle = 'rgba(255, 176, 32, 0.16)';
      ctx.strokeStyle = 'rgba(255, 176, 32, 0.55)';
      drawRoundedRect(ctx, W - pad - pw - 18, afterGridY + 12, pw, 28, 14);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#FFB020';
      ctx.fillText(pillTxt, W - pad - pw - 6, afterGridY + 31);
    }

    ctx.fillStyle = '#F2F6FC';
    ctx.font = '700 22px "Segoe UI", -apple-system, sans-serif';
    ctx.fillText(fitText(ctx, topShowdown.title, W - pad * 2 - 40), pad + 20, afterGridY + 62);

    const plats = Object.values(topShowdown.byPlatform || {}).sort((a, b) => b.views - a.views);
    if (isSquare && boxH >= 200) {
      let rowY = afterGridY + 104;
      const maxViews = Math.max(1, plats[0]?.views || 1);
      for (const item of plats.slice(0, 4)) {
        const pm = PLATFORM_META[item.platform] || { label: item.platform, color: theme.primary };
        ctx.fillStyle = '#B2C3D8';
        ctx.font = '600 17px Consolas, monospace';
        ctx.fillText(pm.short.padEnd(4, ' '), pad + 20, rowY);

        const barX = pad + 82;
        const barMaxW = W - pad * 2 - 230;
        const barW = Math.max(12, Math.round((item.views / maxViews) * barMaxW));
        ctx.fillStyle = '#121B29';
        drawRoundedRect(ctx, barX, rowY - 14, barMaxW, 18, 6);
        ctx.fill();
        ctx.fillStyle = pm.color;
        drawRoundedRect(ctx, barX, rowY - 14, barW, 18, 6);
        ctx.fill();

        ctx.fillStyle = '#FFFFFF';
        ctx.textAlign = 'right';
        ctx.fillText(`${fmtInt(item.views)} views`, W - pad - 20, rowY);
        ctx.textAlign = 'left';
        rowY += 32;
      }
    } else {
      let chipX = pad + 20;
      const chipY = afterGridY + 84;
      for (const item of plats.slice(0, 5)) {
        const pm = PLATFORM_META[item.platform] || { short: item.platform, color: theme.primary };
        const txt = `${pm.short}: ${fmtCompact(item.views)}`;
        ctx.font = '700 15px Consolas, monospace';
        const cw = ctx.measureText(txt).width + 24;
        if (chipX + cw > W - pad - 18) break;
        ctx.fillStyle = '#0F1623';
        ctx.strokeStyle = item.platform === topShowdown.winner ? '#FFB020' : '#25364F';
        ctx.lineWidth = 1.25;
        drawRoundedRect(ctx, chipX, chipY, cw, 32, 8);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = pm.color;
        ctx.fillText(txt, chipX + 12, chipY + 21);
        chipX += cw + 10;
      }
    }
  } else if (hasBottomBanner && topRepos.length > 0 && availShowdownH >= 112) {
    const boxH = Math.min(isSquare ? 245 : 136, availShowdownH);
    ctx.fillStyle = '#070B12';
    ctx.strokeStyle = theme.border;
    ctx.lineWidth = 1.5;
    drawRoundedRect(ctx, pad, afterGridY, W - pad * 2, boxH, 14);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = theme.primary;
    ctx.font = '700 14px "Segoe UI", -apple-system, sans-serif';
    ctx.fillText('TOP GITHUB RELEASES (ASSET HITS)', pad + 20, afterGridY + 28);

    const ghOwner = snap.platforms?.github?.owner || '';
    if (ghOwner) {
      const pillTxt = `GITHUB.COM/${ghOwner.toUpperCase()}`;
      ctx.font = '700 13.5px Consolas, monospace';
      const pw = ctx.measureText(pillTxt).width + 24;
      ctx.fillStyle = 'rgba(34, 229, 138, 0.14)';
      ctx.strokeStyle = 'rgba(34, 229, 138, 0.5)';
      drawRoundedRect(ctx, W - pad - pw - 18, afterGridY + 12, pw, 28, 14);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#22E58A';
      ctx.fillText(pillTxt, W - pad - pw - 6, afterGridY + 31);
    }

    if (isSquare && boxH >= 200) {
      let rowY = afterGridY + 76;
      const maxHits = Math.max(1, topRepos[0]?.totalDownloads || topRepos[0]?.installerDownloads || 1);
      for (const r of topRepos.slice(0, 4)) {
        const val = r.totalDownloads || r.installerDownloads || 0;
        ctx.fillStyle = '#F2F6FC';
        ctx.font = '700 17px "Segoe UI", -apple-system, sans-serif';
        ctx.fillText(fitText(ctx, `${r.repo} (${r.latestTag})`, 260), pad + 20, rowY);

        const barX = pad + 290;
        const barMaxW = W - pad * 2 - 445;
        const barW = Math.max(12, Math.round((val / maxHits) * barMaxW));
        ctx.fillStyle = '#121B29';
        drawRoundedRect(ctx, barX, rowY - 14, barMaxW, 18, 6);
        ctx.fill();
        ctx.fillStyle = '#22E58A';
        drawRoundedRect(ctx, barX, rowY - 14, barW, 18, 6);
        ctx.fill();

        ctx.fillStyle = '#FFFFFF';
        ctx.font = '600 16px Consolas, monospace';
        ctx.textAlign = 'right';
        ctx.fillText(`${fmtInt(val)} hits`, W - pad - 20, rowY);
        ctx.textAlign = 'left';
        rowY += 38;
      }
    } else {
      const chipGap = 12;
      const chipCount = Math.min(topRepos.length, 4);
      const chipW = Math.floor((W - pad * 2 - 40 - chipGap * (chipCount - 1)) / chipCount);
      const chipY = afterGridY + 50;
      const chipH = 66;
      topRepos.slice(0, chipCount).forEach((r, idx) => {
        const cx = pad + 20 + idx * (chipW + chipGap);
        ctx.fillStyle = '#0D1420';
        ctx.strokeStyle = idx === 0 ? '#22E58A' : '#24344C';
        ctx.lineWidth = 1.25;
        drawRoundedRect(ctx, cx, chipY, chipW, chipH, 10);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#F2F6FC';
        ctx.font = '700 15px "Segoe UI", -apple-system, sans-serif';
        ctx.fillText(fitText(ctx, r.repo, chipW - 22), cx + 11, chipY + 25);

        ctx.fillStyle = '#22E58A';
        ctx.font = '700 15px Consolas, monospace';
        const statTxt = `${fmtCompact(r.totalDownloads)} hits | ${r.latestTag}`;
        ctx.fillText(fitText(ctx, statTxt, chipW - 22), cx + 11, chipY + 50);
      });
    }
  }

  // Footer
  ctx.fillStyle = '#60738C';
  ctx.font = '600 16px Consolas, monospace';
  ctx.fillText('LOCAL-FIRST STATS | ZERO CLOUD TRACKERS', pad, footerY);

  if (state.flex.showWatermark) {
    const footerLink = (MILESTONE_PRESETS[state.flex.preset] || MILESTONE_PRESETS.overview).footerDomain || 'boobyte.com/pulse';
    ctx.textAlign = 'right';
    ctx.fillStyle = theme.primary;
    ctx.font = '700 17px Consolas, monospace';
    ctx.fillText(footerLink, W - pad, footerY);
    ctx.textAlign = 'left';
  }

  const snippetBox = $('flexSnippet');
  if (snippetBox) {
    snippetBox.value = buildMilestoneSnippet(snap, state.flex, state.flex.snippetMode);
  }
}

function syncFlexControlInputs() {
  $('btnPresetOverview').classList.toggle('active', state.flex.preset === 'overview');
  $('btnPresetGithub').classList.toggle('active', state.flex.preset === 'github');
  $('btnPresetNpm').classList.toggle('active', state.flex.preset === 'npm');
  $('btnPresetVibehub').classList.toggle('active', state.flex.preset === 'vibehub');
  $('btnAccentCyan').classList.toggle('active', state.flex.accent === 'cyan');
  $('btnAccentGreen').classList.toggle('active', state.flex.accent === 'green');
  $('btnAccentGold').classList.toggle('active', state.flex.accent === 'gold');
  $('btnSnippetSocial').classList.toggle('active', state.flex.snippetMode === 'social');
  $('btnSnippetBadge').classList.toggle('active', state.flex.snippetMode === 'badge');
  $('flexHeadline').value = state.flex.headline;
  $('flexSubtitle').value = state.flex.subtitle;
  $('chkFlexViews').checked = state.flex.showViews;
  $('chkFlexInstalls').checked = state.flex.showInstalls;
  $('chkFlexStars').checked = state.flex.showStars;
  $('chkFlexPackages').checked = state.flex.showPackages;
  $('chkFlexShowdown').checked = state.flex.showShowdown;
  $('chkFlexRevenue').checked = state.flex.showRevenue;
  $('chkFlexWatermark').checked = state.flex.showWatermark;
}

function applyFlexPreset(presetId) {
  if (!state.snapshot) return;
  Object.assign(state.flex, buildPresetPatch(presetId, state.snapshot));
  syncFlexControlInputs();
  renderFlexCanvas();
}

let flexInitialized = false;
function openFlexModal() {
  if (!state.snapshot) return;
  if (!state.flex.subtitle) {
    state.flex.subtitle = state.snapshot.brandName || 'My Studio';
  }
  if (!flexInitialized) {
    flexInitialized = true;
    const hasPkgs = Boolean(state.snapshot.packages?.configured || Number(state.snapshot.totals?.packageMonthlyDownloads || 0) > 0);
    const hasShowdown = Boolean(state.snapshot.showdown?.topPlatform?.platform);
    state.flex.showPackages = hasPkgs || hasShowdown;
    if (state.config?.ui && typeof state.config.ui.flexWatermark === 'boolean') {
      state.flex.showWatermark = state.config.ui.flexWatermark;
    }
  }
  syncFlexControlInputs();
  $('flexModal').classList.remove('hidden');
  renderFlexCanvas();
}

/* ============================================================
 * Modals (Onboarding & Settings/Vault)
 * ============================================================ */

function openOnboardingModal() {
  const cfg = state.config || {};
  $('obBrandName').value = cfg.brandName && cfg.brandName !== 'My Studio' ? cfg.brandName : '';
  $('obGithubOwner').value = cfg.github?.owner || '';
  $('obYoutubeInput').value = cfg.youtube?.channelInput || '';
  $('obNpm').value = (cfg.packages?.npm || []).join(', ');
  $('obPypi').value = (cfg.packages?.pypi || []).join(', ');
  $('onboardingModal').classList.remove('hidden');
}

function renderVaultFields() {
  const wrap = $('vaultFields');
  wrap.textContent = '';

  for (const spec of VAULT_SPEC) {
    const isSaved = Boolean(state.credentials?.[spec.key]);
    const input = el('input', {
      id: `vault_${spec.key}`,
      class: 'input mono',
      type: 'password',
      autocomplete: 'off',
      placeholder: isSaved ? 'Saved in encrypted vault (leave blank to keep)' : 'Not set',
    });

    const clearBtn = isSaved
      ? el('button', {
          type: 'button',
          class: 'btn btn-sm btn-danger',
          text: 'Clear',
          onClick: async () => {
            const res = await apiJson('/api/credentials', {
              method: 'POST',
              body: JSON.stringify({ [spec.key]: '' }),
            });
            if (res.ok) {
              state.credentials = res.status || {};
              renderVaultFields();
              showToast(`Cleared ${spec.key} from local vault.`);
            }
          },
        })
      : null;

    wrap.appendChild(
      el(
        'div',
        { class: 'field' },
        el(
          'label',
          { for: `vault_${spec.key}` },
          el('span', { text: spec.label }),
          el('span', { class: isSaved ? 'pill pill-green' : 'pill', text: isSaved ? 'Saved' : 'Not set' })
        ),
        el('div', { class: 'secret-row' }, input, clearBtn)
      )
    );
  }
}

async function openSettingsModal() {
  const cfgRes = await apiJson('/api/config');
  if (cfgRes.ok) {
    state.config = cfgRes.config;
    state.credentials = cfgRes.credentials || {};
    state.dataDir = cfgRes.dataDir || '';
  }

  const c = state.config || {};
  $('settingsDataDir').textContent = `Local data directory: ${state.dataDir || 'local app data'}`;
  $('cfgBrandName').value = c.brandName || '';
  $('cfgBrandTagline').value = c.brandTagline || '';
  $('cfgGithubOwner').value = c.github?.owner || '';
  $('cfgGithubCrawler').value = String(c.github?.crawlerHitsPerAsset ?? 3);
  $('cfgGithubRepos').value = (c.github?.repos || []).join(', ');
  $('cfgGithubPrRepos').value = (c.github?.prRepos || []).join(', ');
  $('cfgNpm').value = (c.packages?.npm || []).join(', ');
  $('cfgPypi').value = (c.packages?.pypi || []).join(', ');
  $('cfgDocker').value = (c.packages?.docker || []).join(', ');
  $('cfgYoutubeInput').value = c.youtube?.channelInput || c.youtube?.channelId || '';
  $('cfgIgUserId').value = c.meta?.igUserId || '';
  $('cfgIgHandle').value = c.meta?.igHandle || '';
  $('cfgFbPageId').value = c.meta?.fbPageId || '';
  $('cfgFbPageUrl').value = c.meta?.fbPageUrl || '';
  $('cfgTiktokHandle').value = c.tiktok?.handle || '';
  $('cfgXHandle').value = c.x?.handle || '';
  $('cfgFunnelUrl').value = c.funnel?.url || '';
  $('cfgFunnelLabel').value = c.funnel?.label || 'Store & Funnel';
  $('cfgPublishDir').value = c.publish?.dir || '';

  renderVaultFields();
  $('settingsModal').classList.remove('hidden');
}

/* ============================================================
 * Data Fetching & Event Wiring
 * ============================================================ */

let snapshotReqSeq = 0;
async function loadSnapshot(force = false) {
  const reqId = ++snapshotReqSeq;
  const refreshBtn = $('btnRefresh');
  refreshBtn.disabled = true;
  refreshBtn.textContent = force ? 'Refreshing...' : 'Loading...';
  try {
    const snap = await apiJson(force ? '/api/snapshot?refresh=1' : '/api/snapshot');
    if (reqId !== snapshotReqSeq) return;
    if (snap.ok) {
      renderAll(snap);
    } else {
      showToast(snap.error || 'Failed to fetch snapshot.', true);
    }
  } finally {
    if (reqId === snapshotReqSeq) {
      refreshBtn.disabled = false;
      refreshBtn.textContent = 'Refresh Live';
    }
  }
}

function growthStatusPillClass(status) {
  const s = String(status || '').toLowerCase();
  if (s === 'live' || s === 'merged' || s === 'approved' || s === 'published') return 'pill pill-green';
  if (s === 'replied') return 'pill pill-p1';
  if (s === 'open' || s === 'submitted' || s === 'sent') return 'pill pill-cyan';
  if (s === 'action_required' || s === 'hold' || s === 'closed') return 'pill pill-red';
  if (s === 'waiting' || s === 'in_progress' || s === 'under_review' || s === 'pending') return 'pill pill-p1';
  return 'pill';
}

function nextCycleStatus(section, current) {
  const cycles = {
    directories: ['queued', 'pending', 'submitted', 'live', 'hold'],
    outreach: ['staged', 'sent', 'replied', 'published', 'hold'],
    waitWalls: ['waiting', 'in_progress', 'under_review', 'action_required', 'approved'],
  };
  const seq = cycles[section] || [];
  if (!seq.length) return current;
  const idx = seq.indexOf(String(current || '').toLowerCase());
  return seq[(idx + 1) % seq.length];
}

async function loadGrowthTracker(force = false) {
  const btn = $('btnGrowthRefresh');
  if (btn) {
    btn.disabled = true;
    btn.textContent = force ? 'Refreshing...' : 'Loading...';
  }
  try {
    const res = await apiJson(force ? '/api/growth-tracker?refresh=1' : '/api/growth-tracker');
    if (res.ok) {
      state.growth = res;
      renderGrowthTracker();
    }
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = 'Refresh Growth';
    }
  }
}

async function updateGrowthStatus(section, item, nextStatus) {
  const res = await apiJson('/api/growth-tracker/item', {
    method: 'POST',
    body: JSON.stringify({
      section,
      action: 'upsert',
      item: { ...item, status: nextStatus },
    }),
  });
  if (res.ok && res.tracker) {
    state.growth = res.tracker;
    renderGrowthTracker();
    showToast(`Updated "${item.name}" to ${nextStatus.toUpperCase()}.`);
  } else {
    showToast(res.error || 'Could not update growth item.', true);
  }
}

function renderMatchedReplyBox(matchedReply, labelPrefix = 'Live Gmail Reply') {
  if (!matchedReply) return null;
  const href = safeHref(matchedReply.url);
  return el(
    'div',
    { class: 'growth-reply-banner' },
    el(
      'div',
      { class: 'comment-author-wrap' },
      el('span', { class: matchedReply.priority === 'P0' ? 'pill pill-p0' : 'pill pill-p1', text: `${labelPrefix} (${matchedReply.priority})` }),
      el('span', { class: 'comment-time', text: fmtRelativeTime(matchedReply.receivedAt) })
    ),
    el('div', { text: `${matchedReply.subject || '(No subject)'}` }),
    el(
      'div',
      { class: 'comment-context' },
      `From: ${matchedReply.from || 'Sender'} `,
      href ? el('a', { class: 'quick-link', href, target: '_blank', rel: 'noopener noreferrer', text: 'Open Thread ->' }) : null
    )
  );
}

function renderGrowthTracker() {
  const g = state.growth;
  const body = $('growthBody');
  const meta = $('growthMeta');
  if (!body || !meta) return;
  body.textContent = '';
  meta.textContent = '';

  const tabs = [
    ['overview', 'btnGrowthTabOverview'],
    ['prs', 'btnGrowthTabPrs'],
    ['dirs', 'btnGrowthTabDirs'],
    ['outreach', 'btnGrowthTabOutreach'],
    ['funnel', 'btnGrowthTabFunnel'],
  ];
  for (const [key, id] of tabs) {
    const b = $(id);
    if (!b) continue;
    b.classList.toggle('active', state.growthTab === key);
    b.setAttribute('aria-selected', String(state.growthTab === key));
  }

  if (!g) {
    body.appendChild(el('div', { class: 'empty-state', text: 'Loading Growth & Distribution Monitor...' }));
    return;
  }

  const s = g.summary || {};
  meta.appendChild(el('span', { class: 'pill pill-cyan mono', text: `PRs ${fmtInt(s.prsMerged)}/${fmtInt(s.prsTotal)} Merged` }));
  meta.appendChild(el('span', { class: 'pill pill-green mono', text: `Dirs ${fmtInt(s.dirsLive)} Live / ${fmtInt(s.dirsSubmitted)} Sub` }));
  meta.appendChild(el('span', { class: s.outreachReplied > 0 ? 'pill pill-p1 mono' : 'pill mono', text: `Outreach ${fmtInt(s.outreachReplied)} Replied` }));
  if (s.routesTotal > 0) {
    meta.appendChild(el('span', { class: s.routesOk === s.routesTotal ? 'pill pill-green mono' : 'pill pill-red mono', text: `Routes ${s.routesOk}/${s.routesTotal} OK` }));
  }

  if (!g.configured && !g.demoMode) {
    body.appendChild(
      el(
        'div',
        { class: 'empty-state' },
        'No local growth-tracker.json items yet. Click "+ Add Item" to track package manager PRs, directory submissions, creator outreach, or store reviews.'
      )
    );
    return;
  }

  const tab = state.growthTab;

  if (tab === 'overview') {
    const strip = el(
      'div',
      { class: 'metric-strip' },
      el(
        'div',
        { class: 'mini-metric' },
        el('div', { class: 'mini-metric-label', text: 'Package PRs' }),
        el('div', { class: 'mini-metric-val', text: `${fmtInt(s.prsOpen)} Open | ${fmtInt(s.prsMerged)} Merged` }),
        el('div', { class: 'mini-metric-sub', text: `${fmtInt(s.prsPipelinePassed)}/${fmtInt(s.prsTotal)} Azure Pipeline Passed | ${fmtInt(s.prsHumanComments)} human comments` })
      ),
      el(
        'div',
        { class: 'mini-metric' },
        el('div', { class: 'mini-metric-label', text: 'Directories & Launches' }),
        el('div', { class: 'mini-metric-val', text: `${fmtInt(s.dirsLive)} Live` }),
        el('div', { class: 'mini-metric-sub', text: `${fmtInt(s.dirsSubmitted)} submitted | ${fmtInt(s.dirsPending)} queued/pending (${fmtInt(s.dirsTotal)} total)` })
      ),
      el(
        'div',
        { class: 'mini-metric' },
        el('div', { class: 'mini-metric-label', text: 'Creator Outreach' }),
        el('div', { class: 'mini-metric-val', text: `${fmtInt(s.outreachReplied)} Replied` }),
        el('div', { class: 'mini-metric-sub', text: `${fmtInt(s.outreachTotalSent)} pitches sent across ${fmtInt(s.outreachTotal)} waves` })
      ),
      el(
        'div',
        { class: 'mini-metric' },
        el('div', { class: 'mini-metric-label', text: 'Website & Wait-Walls' }),
        el('div', { class: 'mini-metric-val', text: g.funnel?.stats ? `${fmtInt(g.funnel.stats.foundingClaimed)}/${fmtInt(g.funnel.stats.foundingMax)} Founding` : `${fmtInt(s.routesOk)}/${fmtInt(s.routesTotal)} Routes` }),
        el('div', { class: 'mini-metric-sub', text: `${fmtInt(g.funnel?.metrics?.downloads || 0)} DLs | ${fmtInt(g.funnel?.metrics?.benchCount || 0)} Bench | ${fmtInt(s.waitWallsTotal)} Wait-Walls` })
      )
    );
    body.appendChild(strip);
  }

  if (tab === 'overview' || tab === 'prs') {
    const prs = Array.isArray(g.packagePrs) ? g.packagePrs : [];
    if (prs.length > 0) {
      if (tab === 'overview') body.appendChild(el('div', { class: 'growth-section-title', text: 'Package Manager PR Tracker' }));
      const grid = el('div', { class: 'growth-grid' });
      for (const pr of prs) {
        const href = safeHref(pr.url);
        const cardCls = `growth-card ${pr.state === 'MERGED' ? 'state-live' : 'state-open'}`;
        grid.appendChild(
          el(
            'div',
            { class: cardCls },
            el(
              'div',
              { class: 'comment-head' },
              el(
                'div',
                { class: 'comment-author-wrap' },
                el('span', { class: growthStatusPillClass(pr.state), text: pr.state || 'OPEN' }),
                el('span', { class: 'pill mono', text: pr.app || 'Package' }),
                pr.azurePipelinePassed ? el('span', { class: 'pill pill-green', text: 'Azure-Pipeline-Passed' }) : null
              ),
              el('span', { class: 'comment-time mono', text: `#${pr.number}` })
            ),
            href
              ? el('a', { class: 'repo-name', href, target: '_blank', rel: 'noopener noreferrer', text: pr.title || pr.label })
              : el('div', { class: 'repo-name', text: pr.title || pr.label }),
            el(
              'div',
              { class: 'repo-stats' },
              el('span', {}, 'Assignee: ', el('strong', { text: pr.assignee || 'Unassigned' })),
              el('span', {}, 'Human Reviews: ', el('strong', { text: fmtInt(pr.humanCommentsCount) })),
              pr.cachedFallback ? el('span', { class: 'field-hint', text: '(cached)' }) : null
            ),
            pr.latestHumanComment
              ? el('div', { class: 'comment-context', text: `Latest human (${pr.latestHumanComment.author}): ${pr.latestHumanComment.snippet}` })
              : null
          )
        );
      }
      body.appendChild(grid);
    }
  }

  if (tab === 'overview' || tab === 'dirs') {
    const dirs = Array.isArray(g.directories) ? g.directories : [];
    if (dirs.length > 0) {
      if (tab === 'overview') body.appendChild(el('div', { class: 'growth-section-title', text: 'Directories & Launch Submissions' }));
      const grid = el('div', { class: 'growth-grid' });
      for (const d of dirs) {
        const href = safeHref(d.url);
        const cardCls = `growth-card ${d.status === 'live' ? 'state-live' : d.repliedDetected ? 'state-replied' : ''}`;
        const nextSt = nextCycleStatus('directories', d.status);
        grid.appendChild(
          el(
            'div',
            { class: cardCls },
            el(
              'div',
              { class: 'comment-head' },
              el(
                'div',
                { class: 'comment-author-wrap' },
                el('span', { class: growthStatusPillClass(d.status), text: String(d.status || 'queued').toUpperCase() }),
                d.repliedDetected ? el('span', { class: 'pill pill-p1', text: 'GMAIL ACTIVITY' }) : null
              ),
              !g.demoMode
                ? el('button', {
                    type: 'button',
                    class: 'seg-btn seg-btn-xs',
                    text: `Mark ${nextSt}`,
                    onClick: () => updateGrowthStatus('directories', d, nextSt),
                  })
                : null
            ),
            href
              ? el('a', { class: 'repo-name', href, target: '_blank', rel: 'noopener noreferrer', text: d.name })
              : el('div', { class: 'repo-name', text: d.name }),
            d.notes ? el('div', { class: 'comment-context', text: d.notes }) : null,
            renderMatchedReplyBox(d.matchedReply, 'Gmail Notice')
          )
        );
      }
      body.appendChild(grid);
    }
  }

  if (tab === 'overview' || tab === 'outreach') {
    const out = Array.isArray(g.outreach) ? g.outreach : [];
    if (out.length > 0) {
      if (tab === 'overview') body.appendChild(el('div', { class: 'growth-section-title', text: 'Creator & Newsletter Outreach + Gmail Cross-Match' }));
      const grid = el('div', { class: 'growth-grid' });
      for (const o of out) {
        const eff = o.effectiveStatus || o.status;
        const href = safeHref(o.url);
        const cardCls = `growth-card ${eff === 'replied' ? 'state-replied' : eff === 'published' ? 'state-live' : ''}`;
        const nextSt = nextCycleStatus('outreach', o.status);
        grid.appendChild(
          el(
            'div',
            { class: cardCls },
            el(
              'div',
              { class: 'comment-head' },
              el(
                'div',
                { class: 'comment-author-wrap' },
                el('span', { class: growthStatusPillClass(eff), text: String(eff || 'staged').toUpperCase() }),
                el('span', { class: 'pill mono', text: o.wave || 'Outreach' }),
                o.sentCount > 0 ? el('span', { class: 'pill', text: `${fmtInt(o.sentCount)} Sent` }) : null
              ),
              !g.demoMode
                ? el('button', {
                    type: 'button',
                    class: 'seg-btn seg-btn-xs',
                    text: `Mark ${nextSt}`,
                    onClick: () => updateGrowthStatus('outreach', o, nextSt),
                  })
                : null
            ),
            href
              ? el('a', { class: 'repo-name', href, target: '_blank', rel: 'noopener noreferrer', text: o.name })
              : el('div', { class: 'repo-name', text: o.name }),
            o.notes ? el('div', { class: 'comment-context', text: o.notes }) : null,
            renderMatchedReplyBox(o.matchedReply, 'REPLIED via Gmail')
          )
        );
      }
      body.appendChild(grid);
    }
  }

  if (tab === 'overview' || tab === 'funnel') {
    const fn = g.funnel;
    if (fn && fn.configured) {
      body.appendChild(el('div', { class: 'growth-section-title', text: 'Website Growth Funnel & Landing Page Health' }));
      const fnCard = el('div', { class: 'growth-card' });
      const statsRow = el('div', { class: 'repo-stats' });
      if (fn.stats) {
        statsRow.appendChild(el('span', {}, 'Founding: ', el('strong', { text: `${fmtInt(fn.stats.foundingClaimed)}/${fmtInt(fn.stats.foundingMax)}` })));
        statsRow.appendChild(el('span', {}, 'Users: ', el('strong', { text: fmtInt(fn.stats.registeredUsers) })));
        statsRow.appendChild(el('span', {}, 'Apps: ', el('strong', { text: fmtInt(fn.stats.totalApps) })));
      }
      if (fn.metrics) {
        statsRow.appendChild(el('span', {}, '30d DLs: ', el('strong', { text: fmtInt(fn.metrics.downloads) })));
        statsRow.appendChild(el('span', {}, 'Checkout Clicks: ', el('strong', { text: fmtInt(fn.metrics.checkoutClicks) })));
        statsRow.appendChild(el('span', {}, 'Bench Cards: ', el('strong', { text: fmtInt(fn.metrics.benchCount) })));
      }
      fnCard.appendChild(statsRow);

      if (fn.metrics?.downloadsByApp) {
        const appPills = el('div', { class: 'os-pills' });
        for (const [appKey, dlVal] of Object.entries(fn.metrics.downloadsByApp)) {
          appPills.appendChild(el('span', { class: 'pill pill-cyan mono', text: `${appKey}: ${fmtInt(dlVal)}` }));
        }
        fnCard.appendChild(appPills);
      }

      if (Array.isArray(fn.routes) && fn.routes.length > 0) {
        const rtWrap = el('div', { class: 'growth-route-grid' });
        for (const rt of fn.routes) {
          const href = safeHref(rt.url);
          const pill = el('span', {
            class: rt.ok ? 'pill pill-green mono' : 'pill pill-red mono',
            text: `${rt.label} (${rt.status || 'ERR'})`,
          });
          rtWrap.appendChild(
            href ? el('a', { href, target: '_blank', rel: 'noopener noreferrer' }, pill) : pill
          );
        }
        fnCard.appendChild(rtWrap);
      }
      body.appendChild(fnCard);
    }

    const waits = Array.isArray(g.waitWalls) ? g.waitWalls : [];
    if (waits.length > 0) {
      body.appendChild(el('div', { class: 'growth-section-title', text: 'Store & Signing Wait-Wall Status' }));
      const grid = el('div', { class: 'growth-grid' });
      for (const w of waits) {
        const href = safeHref(w.url);
        const cardCls = `growth-card ${w.repliedDetected || w.status === 'action_required' ? 'state-alert' : w.status === 'approved' ? 'state-live' : ''}`;
        const nextSt = nextCycleStatus('waitWalls', w.status);
        grid.appendChild(
          el(
            'div',
            { class: cardCls },
            el(
              'div',
              { class: 'comment-head' },
              el(
                'div',
                { class: 'comment-author-wrap' },
                el('span', { class: growthStatusPillClass(w.status), text: String(w.status || 'waiting').replace(/_/g, ' ').toUpperCase() }),
                w.reference ? el('span', { class: 'pill mono', text: w.reference }) : null
              ),
              !g.demoMode
                ? el('button', {
                    type: 'button',
                    class: 'seg-btn seg-btn-xs',
                    text: `Mark ${nextSt}`,
                    onClick: () => updateGrowthStatus('waitWalls', w, nextSt),
                  })
                : null
            ),
            href
              ? el('a', { class: 'repo-name', href, target: '_blank', rel: 'noopener noreferrer', text: w.name })
              : el('div', { class: 'repo-name', text: w.name }),
            w.notes ? el('div', { class: 'comment-context', text: `${w.updatedDate ? `[${w.updatedDate}] ` : ''}${w.notes}` }) : null,
            renderMatchedReplyBox(w.matchedReply, 'P0 / Inbox Alert')
          )
        );
      }
      body.appendChild(grid);
    }
  }
}

async function setDemoMode(enabled) {
  const res = await apiJson('/api/demo', {
    method: 'POST',
    body: JSON.stringify({ enabled: Boolean(enabled) }),
  });
  if (res.ok && res.snapshot) {
    renderAll(res.snapshot);
    await Promise.all([loadDrafts(), loadGrowthTracker(false)]);
    showToast(enabled ? 'Demo Mode active.' : 'Switched back to your live dashboard.');
  }
}

function wireEvents() {
  $('btnRefresh').addEventListener('click', () => loadSnapshot(true));
  $('btnFlexCard').addEventListener('click', () => openFlexModal());
  $('btnSettings').addEventListener('click', () => openSettingsModal());
  $('btnDemoToggle').addEventListener('click', () => setDemoMode(!state.demoMode));
  $('btnConnectFromDemo').addEventListener('click', () => openOnboardingModal());

  $('btnMarkSeen').addEventListener('click', async () => {
    const res = await apiJson('/api/mark-seen', { method: 'POST', body: '{}' });
    if (res.ok) {
      if (res.snapshot) renderAll(res.snapshot);
      showToast(res.demoMode ? 'Demo mode: baseline unchanged.' : 'Baseline saved and all comments marked seen.');
    }
  });

  let quitArmed = false;
  let quitArmTimer = null;
  const resetQuitBtn = () => {
    quitArmed = false;
    const qb = $('btnQuit');
    qb.textContent = 'Quit';
    qb.classList.remove('btn-quit-armed');
  };
  $('btnQuit').addEventListener('click', async () => {
    if (!quitArmed) {
      quitArmed = true;
      const qb = $('btnQuit');
      qb.textContent = 'Confirm Quit?';
      qb.classList.add('btn-quit-armed');
      clearTimeout(quitArmTimer);
      quitArmTimer = setTimeout(resetQuitBtn, 3500);
      return;
    }
    clearTimeout(quitArmTimer);
    resetQuitBtn();
    await apiJson('/api/shutdown', { method: 'POST', body: '{}' });
    showToast('BooByte Pulse server stopped. You can close this tab.');
  });

  $('chkHideOwner').addEventListener('change', (ev) => {
    state.hideOwner = ev.target.checked;
    if (state.snapshot) renderInbox(state.snapshot);
  });

  $('btnTabComments').addEventListener('click', () => {
    state.inboxTab = 'comments';
    if (state.snapshot) {
      renderInbox(state.snapshot);
      renderSupportInbox(state.snapshot);
    }
  });
  $('btnTabSupport').addEventListener('click', () => {
    state.inboxTab = 'support';
    if (state.snapshot) {
      renderInbox(state.snapshot);
      renderSupportInbox(state.snapshot);
    }
  });
  $('btnTabDrafts').addEventListener('click', () => {
    state.inboxTab = 'drafts';
    if (state.snapshot) updateInboxTabUi(state.snapshot);
    renderDraftQueue();
  });

  $('btnNewDraft').addEventListener('click', () => openDraftEditor(null));
  $('btnImportPacks').addEventListener('click', async () => {
    if (state.demoMode) {
      showToast('Exit Demo Mode to import local publish packs into drafts.json.', true);
      return;
    }
    const configuredDir = String(state.config?.publish?.dir || '').trim();
    if (!configuredDir) {
      showToast('Set your Local Publish Packs Directory in Settings first.', true);
      openSettingsModal();
      return;
    }
    const btn = $('btnImportPacks');
    btn.disabled = true;
    btn.textContent = 'Importing...';
    try {
      const res = await apiJson('/api/drafts/import-publish-packs', {
        method: 'POST',
        body: JSON.stringify({ publishDir: configuredDir }),
      });
      if (res.ok) {
        await loadDrafts();
        const msg = res.importedCount > 0
          ? `Imported ${res.importedCount} drafts from ${res.packsMatched} packs (${res.skippedCount} already queued).`
          : `All ${res.skippedCount} drafts from ${res.packsMatched} packs are already in your queue.`;
        showToast(msg);
      } else {
        showToast(res.error || 'Could not import publish packs.', true);
      }
    } finally {
      btn.disabled = false;
      btn.textContent = 'Import Ready Packs';
    }
  });
  $('btnCancelDraft').addEventListener('click', () => {
    state.editingDraftId = null;
    $('draftForm').classList.add('hidden');
  });
  $('btnInsertSlogan').addEventListener('click', () => {
    const cur = $('draftCaption').value.trim();
    if (!cur.includes(OFFICIAL_SLOGAN)) {
      $('draftCaption').value = cur ? `${cur}\n\n${OFFICIAL_SLOGAN}` : OFFICIAL_SLOGAN;
      updateDraftEditorLint();
    }
  });
  for (const id of ['draftTitle', 'draftShortTitle', 'draftCaption', 'draftXText']) {
    $(id).addEventListener('input', () => updateDraftEditorLint());
  }
  for (const box of document.querySelectorAll('input[name="draftPlatform"]')) {
    box.addEventListener('change', () => updateDraftEditorLint());
  }
  $('draftForm').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (state.demoMode) {
      showToast('Exit Demo Mode to save drafts to local disk.', true);
      return;
    }
    const payload = getDraftFormValues();
    if (!payload.title) {
      showToast('Draft title is required.', true);
      return;
    }
    const isEdit = Boolean(state.editingDraftId);
    const url = isEdit ? `/api/drafts/${encodeURIComponent(state.editingDraftId)}` : '/api/drafts';
    const res = await apiJson(url, { method: isEdit ? 'PUT' : 'POST', body: JSON.stringify(payload) });
    if (res.ok) {
      state.editingDraftId = null;
      $('draftForm').classList.add('hidden');
      showToast(isEdit ? 'Local draft updated.' : 'Local draft saved to drafts.json.');
      await loadDrafts();
    } else {
      showToast(res.error || 'Could not save local draft.', true);
    }
  });

  $('btnOAuthYoutube').addEventListener('click', () => startOAuthConnect('youtube'));
  $('btnOAuthGmail').addEventListener('click', () => startOAuthConnect('gmail_readonly'));

  // Growth & Distribution Monitor events
  $('btnGrowthRefresh').addEventListener('click', () => loadGrowthTracker(true));
  $('btnGrowthAdd').addEventListener('click', () => {
    $('growthForm').classList.toggle('hidden');
  });
  $('btnCancelGrowthAdd').addEventListener('click', () => $('growthForm').classList.add('hidden'));
  for (const [key, id] of [
    ['overview', 'btnGrowthTabOverview'],
    ['prs', 'btnGrowthTabPrs'],
    ['dirs', 'btnGrowthTabDirs'],
    ['outreach', 'btnGrowthTabOutreach'],
    ['funnel', 'btnGrowthTabFunnel'],
  ]) {
    $(id).addEventListener('click', () => {
      state.growthTab = key;
      renderGrowthTracker();
    });
  }
  $('growthForm').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (state.demoMode) {
      showToast('Exit Demo Mode to save items to local growth-tracker.json.', true);
      return;
    }
    const section = $('growthSection').value;
    const nameVal = $('growthName').value.trim();
    const metaVal = $('growthMetaField').value.trim();
    const statusVal = $('growthStatus').value;
    const urlVal = $('growthUrl').value.trim();
    const matchDomains = parseCsvList($('growthMatchDomains').value);
    const notesVal = $('growthNotes').value.trim();

    let item;
    if (section === 'packagePrs') {
      item = { repo: nameVal, number: Number(metaVal) || 0, app: notesVal || 'Package', label: `${nameVal} #${metaVal}`, url: urlVal };
    } else if (section === 'outreach') {
      item = { name: nameVal, wave: metaVal || 'Wave', status: statusVal, url: urlVal, matchDomains, notes: notesVal };
    } else if (section === 'waitWalls') {
      item = { name: nameVal, reference: metaVal, status: statusVal, url: urlVal, matchDomains, notes: notesVal };
    } else {
      item = { name: nameVal, status: statusVal, url: urlVal, matchDomains, notes: notesVal };
    }

    const res = await apiJson('/api/growth-tracker/item', {
      method: 'POST',
      body: JSON.stringify({ section, action: 'upsert', item }),
    });
    if (res.ok && res.tracker) {
      state.growth = res.tracker;
      $('growthForm').reset();
      $('growthForm').classList.add('hidden');
      renderGrowthTracker();
      showToast('Saved item to local growth-tracker.json.');
    } else {
      showToast(res.error || 'Could not save growth item.', true);
    }
  });

  // Onboarding modal events
  $('btnCloseOnboarding').addEventListener('click', () => {
    state.onboardingDismissed = true;
    $('onboardingModal').classList.add('hidden');
  });

  $('btnOnboardingDemo').addEventListener('click', async () => {
    state.onboardingDismissed = true;
    $('onboardingModal').classList.add('hidden');
    await setDemoMode(true);
  });

  let onboardingSaving = false;
  $('onboardingForm').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (onboardingSaving) return;
    const ghOwner = $('obGithubOwner').value.trim();
    const ytInput = $('obYoutubeInput').value.trim();
    const npm = parseCsvList($('obNpm').value);
    const pypi = parseCsvList($('obPypi').value);
    const ghHandleGuess = ghOwner.replace(/^(?:https?:\/\/)?(?:www\.)?github\.com\//i, '').replace(/^@+/, '').split('/')[0];
    const brandName = $('obBrandName').value.trim() || (ghHandleGuess ? ghHandleGuess : 'My Studio');

    if (!ghOwner && !ytInput && npm.length === 0 && pypi.length === 0) {
      showToast('Enter at least one handle or package, or try Demo Mode.', true);
      return;
    }

    const submitBtn = ev.submitter || $('onboardingForm').querySelector('button[type="submit"]');
    onboardingSaving = true;
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = 'Launching...';
    }

    try {
      const nextConfig = {
        ...(state.config || {}),
        brandName,
        github: { ...(state.config?.github || {}), owner: ghOwner },
        youtube: {
          ...(state.config?.youtube || {}),
          channelInput: ytInput,
          channelId: /^UC[a-zA-Z0-9_-]{20,}$/.test(ytInput) ? ytInput : '',
        },
        packages: { ...(state.config?.packages || {}), npm, pypi },
        ui: { ...(state.config?.ui || {}), onboardingCompleted: true },
      };

      const res = await apiJson('/api/config', {
        method: 'POST',
        body: JSON.stringify({ config: nextConfig, exitDemo: true }),
      });
      if (res.ok) {
        state.config = res.config;
        state.onboardingDismissed = true;
        $('onboardingModal').classList.add('hidden');
        showToast('Sources saved. Fetching live stats...');
        await loadSnapshot(true);
      } else {
        showToast(res.error || 'Could not save config.', true);
      }
    } finally {
      onboardingSaving = false;
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Save & Open Dashboard';
      }
    }
  });

  // Flex Card Studio events
  $('btnCloseFlex').addEventListener('click', () => $('flexModal').classList.add('hidden'));

  for (const [btnId, presetId] of [
    ['btnPresetOverview', 'overview'],
    ['btnPresetGithub', 'github'],
    ['btnPresetNpm', 'npm'],
    ['btnPresetVibehub', 'vibehub'],
  ]) {
    $(btnId).addEventListener('click', () => applyFlexPreset(presetId));
  }

  for (const [btnId, mode] of [
    ['btnSnippetSocial', 'social'],
    ['btnSnippetBadge', 'badge'],
  ]) {
    $(btnId).addEventListener('click', () => {
      state.flex.snippetMode = mode;
      $('btnSnippetSocial').classList.toggle('active', mode === 'social');
      $('btnSnippetBadge').classList.toggle('active', mode === 'badge');
      renderFlexCanvas();
    });
  }

  $('btnCopySnippet').addEventListener('click', async () => {
    const text = $('flexSnippet').value;
    try {
      await navigator.clipboard.writeText(text);
      const label = state.flex.snippetMode === 'badge' ? 'README badge Markdown' : 'social share caption';
      $('flexStatus').textContent = `Copied ${label} to clipboard.`;
      showToast(`Copied ${label} to clipboard.`);
    } catch {
      $('flexSnippet').select();
      $('flexStatus').textContent = 'Press Ctrl+C to copy the selected snippet.';
      showToast('Snippet selected. Press Ctrl+C to copy.');
    }
  });

  $('btnFlexLandscape').addEventListener('click', () => {
    state.flex.format = 'landscape';
    $('btnFlexLandscape').classList.add('active');
    $('btnFlexSquare').classList.remove('active');
    renderFlexCanvas();
  });
  $('btnFlexSquare').addEventListener('click', () => {
    state.flex.format = 'square';
    $('btnFlexSquare').classList.add('active');
    $('btnFlexLandscape').classList.remove('active');
    renderFlexCanvas();
  });

  for (const [btnId, accentKey] of [['btnAccentCyan', 'cyan'], ['btnAccentGreen', 'green'], ['btnAccentGold', 'gold']]) {
    $(btnId).addEventListener('click', () => {
      state.flex.accent = accentKey;
      $('btnAccentCyan').classList.toggle('active', accentKey === 'cyan');
      $('btnAccentGreen').classList.toggle('active', accentKey === 'green');
      $('btnAccentGold').classList.toggle('active', accentKey === 'gold');
      renderFlexCanvas();
    });
  }

  $('flexHeadline').addEventListener('input', (ev) => {
    state.flex.headline = ev.target.value;
    renderFlexCanvas();
  });
  $('flexSubtitle').addEventListener('input', (ev) => {
    state.flex.subtitle = ev.target.value;
    renderFlexCanvas();
  });

  const flexCheckMap = [
    ['chkFlexViews', 'showViews'],
    ['chkFlexInstalls', 'showInstalls'],
    ['chkFlexStars', 'showStars'],
    ['chkFlexPackages', 'showPackages'],
    ['chkFlexShowdown', 'showShowdown'],
    ['chkFlexRevenue', 'showRevenue'],
    ['chkFlexWatermark', 'showWatermark'],
  ];
  for (const [id, prop] of flexCheckMap) {
    $(id).addEventListener('change', (ev) => {
      state.flex[prop] = ev.target.checked;
      renderFlexCanvas();
      if (prop === 'showWatermark' && state.config) {
        const nextCfg = {
          ...state.config,
          ui: { ...(state.config.ui || {}), flexWatermark: ev.target.checked },
        };
        state.config = nextCfg;
        apiJson('/api/config', {
          method: 'POST',
          body: JSON.stringify({ config: nextCfg, exitDemo: false }),
        }).catch(() => {});
      }
    });
  }

  $('btnDownloadFlex').addEventListener('click', () => {
    renderFlexCanvas();
    const canvas = $('flexCanvas');
    const slug = (state.snapshot?.brandName || 'pulse').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    const a = document.createElement('a');
    a.download = `boobyte-pulse-${slug}-${state.flex.format}.png`;
    a.href = canvas.toDataURL('image/png');
    a.click();
    showToast('OLED Flex Card PNG downloaded.');
  });

  $('btnCopyFlex').addEventListener('click', async () => {
    renderFlexCanvas();
    const canvas = $('flexCanvas');
    try {
      if (!navigator.clipboard || typeof window.ClipboardItem === 'undefined') {
        throw new Error('Clipboard image API unavailable in this browser.');
      }
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
      await navigator.clipboard.write([new window.ClipboardItem({ 'image/png': blob })]);
      $('flexStatus').textContent = 'Copied PNG to clipboard! Paste directly into X, Discord, or LinkedIn.';
      showToast('Flex Card PNG copied to clipboard.');
    } catch {
      $('flexStatus').textContent = 'Clipboard copy unavailable in this browser context. Use Download PNG instead.';
      showToast('Use Download PNG to save the image.', true);
    }
  });

  $('btnBeamFlex').addEventListener('click', async () => {
    renderFlexCanvas();
    const canvas = $('flexCanvas');
    const btn = $('btnBeamFlex');
    const slug = (state.snapshot?.brandName || 'pulse').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    const filename = `boobyte-pulse-${slug}-${state.flex.format}.png`;
    const label = state.flex.headline || 'BooByte Pulse Flex Card';
    btn.disabled = true;
    btn.textContent = 'Beaming to Phone...';
    try {
      const res = await apiJson('/api/flex/beam-to-phone', {
        method: 'POST',
        body: JSON.stringify({
          pngDataUrl: canvas.toDataURL('image/png'),
          filename,
          label,
        }),
      });
      if (res.ok) {
        $('flexStatus').textContent = res.message || 'Flex Card PNG beamed straight to your phone via BooByte Beam (:8590)!';
        showToast('Flex Card PNG beamed to phone via BooByte Beam!');
      } else {
        const msg = res.error || 'Could not reach BooByte Beam (:8590).';
        $('flexStatus').textContent = msg;
        showToast(msg, true);
      }
    } finally {
      btn.disabled = false;
      btn.textContent = 'Beam PNG to Phone (Beam :8590)';
    }
  });

  // Settings & Vault modal events
  $('btnCloseSettings').addEventListener('click', () => $('settingsModal').classList.add('hidden'));
  $('btnCancelSettings').addEventListener('click', () => $('settingsModal').classList.add('hidden'));

  let settingsSaving = false;
  $('settingsForm').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (settingsSaving) return;
    const submitBtn = ev.submitter || $('settingsForm').querySelector('button[type="submit"]');
    settingsSaving = true;
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = 'Saving...';
    }
    try {
      const nextConfig = {
        ...(state.config || {}),
        brandName: $('cfgBrandName').value.trim() || 'My Studio',
        brandTagline: $('cfgBrandTagline').value.trim() || 'Local-first release & channel stats',
        github: {
          owner: $('cfgGithubOwner').value.trim().replace(/^@+/, ''),
          repos: parseCsvList($('cfgGithubRepos').value),
          prRepos: parseCsvList($('cfgGithubPrRepos').value),
          crawlerHitsPerAsset: Number($('cfgGithubCrawler').value || 3),
        },
        packages: {
          npm: parseCsvList($('cfgNpm').value),
          pypi: parseCsvList($('cfgPypi').value),
          docker: parseCsvList($('cfgDocker').value),
        },
        youtube: {
          ...(state.config?.youtube || {}),
          channelInput: $('cfgYoutubeInput').value.trim(),
          channelId: /^UC[a-zA-Z0-9_-]{20,}$/.test($('cfgYoutubeInput').value.trim()) ? $('cfgYoutubeInput').value.trim() : '',
        },
        meta: {
          igUserId: $('cfgIgUserId').value.trim(),
          igHandle: $('cfgIgHandle').value.trim(),
          fbPageId: $('cfgFbPageId').value.trim(),
          fbPageUrl: $('cfgFbPageUrl').value.trim(),
        },
        tiktok: {
          handle: $('cfgTiktokHandle').value.trim(),
        },
        x: {
          handle: $('cfgXHandle').value.trim(),
        },
        funnel: {
          url: $('cfgFunnelUrl').value.trim(),
          label: $('cfgFunnelLabel').value.trim() || 'Store & Funnel',
        },
        publish: {
          dir: $('cfgPublishDir').value.trim(),
        },
        ui: {
          ...(state.config?.ui || {}),
          onboardingCompleted: true,
        },
      };

      const credUpdates = {};
      for (const spec of VAULT_SPEC) {
        const val = $(`vault_${spec.key}`)?.value?.trim();
        if (val) credUpdates[spec.key] = val;
      }

      const res = await apiJson('/api/config', {
        method: 'POST',
        body: JSON.stringify({ config: nextConfig, credentials: credUpdates, exitDemo: true }),
      });

      if (res.ok) {
        state.config = res.config;
        state.credentials = res.credentials || {};
        $('settingsModal').classList.add('hidden');
        showToast('Configuration and encrypted vault saved.');
        await loadSnapshot(true);
      } else {
        showToast(res.error || 'Failed to save configuration.', true);
      }
    } finally {
      settingsSaving = false;
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Save & Refresh Live';
      }
    }
  });

  // Backdrop click closes open modal
  for (const modalId of ['flexModal', 'settingsModal', 'onboardingModal']) {
    const modalEl = $(modalId);
    modalEl.addEventListener('click', (ev) => {
      if (ev.target !== modalEl) return;
      if (modalId === 'onboardingModal') state.onboardingDismissed = true;
      modalEl.classList.add('hidden');
    });
  }

  // Escape closes modals; single-key shortcuts work on dashboard when no input or modal is active
  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') {
      $('flexModal').classList.add('hidden');
      $('settingsModal').classList.add('hidden');
      if (!$('onboardingModal').classList.contains('hidden')) {
        state.onboardingDismissed = true;
        $('onboardingModal').classList.add('hidden');
      }
      return;
    }

    if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
    const active = document.activeElement;
    if (
      active &&
      (active.tagName === 'INPUT' ||
        active.tagName === 'TEXTAREA' ||
        active.tagName === 'SELECT' ||
        active.isContentEditable)
    ) {
      return;
    }
    const anyModalOpen =
      !$('flexModal').classList.contains('hidden') ||
      !$('settingsModal').classList.contains('hidden') ||
      !$('onboardingModal').classList.contains('hidden');
    if (anyModalOpen) return;

    const k = String(ev.key || '').toLowerCase();
    if (k === 'r') {
      ev.preventDefault();
      loadSnapshot(true);
    } else if (k === 'f') {
      ev.preventDefault();
      openFlexModal();
    } else if (k === 'g') {
      ev.preventDefault();
      $('growthPanel')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else if (k === 'q') {
      ev.preventDefault();
      state.inboxTab = 'drafts';
      if (state.snapshot) updateInboxTabUi(state.snapshot);
      renderDraftQueue();
    } else if (k === 's') {
      ev.preventDefault();
      openSettingsModal();
    } else if (k === 'd') {
      ev.preventDefault();
      setDemoMode(!state.demoMode);
    }
  });
}

async function init() {
  wireEvents();
  const cfgRes = await apiJson('/api/config');
  if (cfgRes.ok) {
    state.config = cfgRes.config;
    state.credentials = cfgRes.credentials || {};
    state.dataDir = cfgRes.dataDir || '';
  }
  await Promise.all([loadSnapshot(false), loadDrafts(), loadGrowthTracker(false)]);
}

init();
