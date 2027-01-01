// Frontend UI controller and HTML5 Canvas Flex Card exporter (zero external dependencies, strict CSP).
import { MILESTONE_PRESETS, buildMilestoneSnippet, buildPresetPatch } from './milestone-presets.js';

const PLATFORM_META = {
  youtube: { label: 'YouTube', short: 'YT', pill: 'pill-yt', color: '#E4E4E7' },
  instagram: { label: 'Instagram', short: 'IG', pill: 'pill-ig', color: '#D4D4D8' },
  facebook: { label: 'Facebook', short: 'FB', pill: 'pill-fb', color: '#A1A1AA' },
  tiktok: { label: 'TikTok', short: 'TT', pill: 'pill-tt', color: '#E4E4E7' },
  x: { label: 'X / Twitter', short: 'X', pill: 'pill-x', color: '#A1A1AA' },
  github: { label: 'GitHub', short: 'GH', pill: 'pill-gh', color: '#E4E4E7' },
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

const THEME_ORDER = ['signal-oled', 'daylight-paper', 'lab-ice', 'swiss-mono'];
const THEME_STORAGE_KEY = 'boobyte_pulse_theme';
const DENSITY_STORAGE_KEY = 'boobyte_pulse_density';
const SVG_NS = 'http://www.w3.org/2000/svg';

const PRECISION_THEMES = {
  'signal-oled': {
    id: 'signal-oled',
    label: 'SIGNAL OLED',
    bg: '#000000',
    surface: '#050505',
    border: '#1F1F1F',
    borderStrong: '#262626',
    barTrack: '#141414',
    barMuted: '#52525B',
    dotMuted: '#52525B',
    ink: '#FFFFFF',
    inkSecondary: '#E4E4E7',
    inkMuted: '#A1A1AA',
    inkDim: '#71717A',
    primary: '#FF4F17',
    text: '#FF6B3D',
    soft: 'rgba(255, 79, 23, 0.14)',
    accentBorder: 'rgba(255, 79, 23, 0.52)',
    sparkBase: '#1A1A1A',
    sparkPrimary: '#FF4F17',
    sparkMarker: '#FF6B3D',
    sparkMuted: '#71717A',
    sparkMutedMarker: '#E4E4E7',
  },
  'daylight-paper': {
    id: 'daylight-paper',
    label: 'DAYLIGHT PAPER',
    bg: '#F8F8F7',
    surface: '#FFFFFF',
    border: '#E4E4E7',
    borderStrong: '#D4D4D8',
    barTrack: '#EAEAE6',
    barMuted: '#A1A1AA',
    dotMuted: '#A1A1AA',
    ink: '#09090B',
    inkSecondary: '#18181B',
    inkMuted: '#52525B',
    inkDim: '#71717A',
    primary: '#D93805',
    text: '#C23508',
    soft: 'rgba(217, 56, 5, 0.09)',
    accentBorder: 'rgba(217, 56, 5, 0.42)',
    sparkBase: '#E4E4E7',
    sparkPrimary: '#D93805',
    sparkMarker: '#C23508',
    sparkMuted: '#71717A',
    sparkMutedMarker: '#09090B',
  },
  'lab-ice': {
    id: 'lab-ice',
    label: 'LAB ICE',
    bg: '#000000',
    surface: '#050505',
    border: '#1F1F1F',
    borderStrong: '#262626',
    barTrack: '#141414',
    barMuted: '#52525B',
    dotMuted: '#52525B',
    ink: '#FFFFFF',
    inkSecondary: '#E4E4E7',
    inkMuted: '#A1A1AA',
    inkDim: '#71717A',
    primary: '#38BDF8',
    text: '#7DD3FC',
    soft: 'rgba(56, 189, 248, 0.14)',
    accentBorder: 'rgba(56, 189, 248, 0.48)',
    sparkBase: '#1A1A1A',
    sparkPrimary: '#38BDF8',
    sparkMarker: '#7DD3FC',
    sparkMuted: '#71717A',
    sparkMutedMarker: '#E4E4E7',
  },
  'swiss-mono': {
    id: 'swiss-mono',
    label: 'SWISS MONO',
    bg: '#FFFFFF',
    surface: '#F4F4F5',
    border: '#E4E4E7',
    borderStrong: '#D4D4D8',
    barTrack: '#E4E4E7',
    barMuted: '#71717A',
    dotMuted: '#A1A1AA',
    ink: '#09090B',
    inkSecondary: '#18181B',
    inkMuted: '#52525B',
    inkDim: '#71717A',
    primary: '#18181B',
    text: '#09090B',
    soft: 'rgba(24, 24, 27, 0.08)',
    accentBorder: 'rgba(24, 24, 27, 0.42)',
    sparkBase: '#E4E4E7',
    sparkPrimary: '#09090B',
    sparkMarker: '#18181B',
    sparkMuted: '#71717A',
    sparkMutedMarker: '#09090B',
  },
};

function resolvePrecisionTheme(id) {
  return PRECISION_THEMES[id] || PRECISION_THEMES['signal-oled'];
}

const DRAFT_STATUS_ORDER = ['idea', 'scripted', 'filmed', 'rendered', 'scheduled', 'published'];
const TECH_WIRE_CATEGORY_ORDER = ['all', 'benchmarks', 'coding-agents', 'local-ai', 'models', 'hardware', 'devtools'];
const TECH_WIRE_CATEGORY_LABELS = {
  all: 'All',
  benchmarks: 'Benchmarks',
  'coding-agents': 'Coding Agents',
  'local-ai': 'Local AI',
  models: 'Models',
  hardware: 'Hardware',
  devtools: 'Devtools',
};
const DRAFT_PLATFORM_LABELS = {
  youtube: 'YT 16:9',
  youtube_shorts: 'SHORTS',
  tiktok: 'TIKTOK',
  instagram_reels: 'IG',
  facebook_page: 'FB',
  x: 'X',
};
const OFFICIAL_SLOGAN = "BooByte: programming, apps, tech news, and reviews that's scary good!";
const MCP_CLIENT_CONFIG_SNIPPET = JSON.stringify(
  {
    mcpServers: {
      'boobyte-pulse': {
        command: 'npx',
        args: ['-y', 'boobyte-pulse', '--mcp'],
      },
    },
  },
  null,
  2
);
const OPENCODE_MCP_CONFIG_SNIPPET = JSON.stringify(
  {
    mcp: {
      'boobyte-pulse': {
        type: 'local',
        command: ['npx', '-y', 'boobyte-pulse', '--mcp'],
        enabled: true,
      },
    },
  },
  null,
  2
);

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
  techWire: null,
  techWireCategory: 'all',
  techWireSort: { key: 'score', dir: 'desc' },
  hideOwner: true,
  theme: 'signal-oled',
  denseMode: false,
  showdownSort: { key: 'totalViews', dir: 'desc' },
  paletteSelectedIdx: 0,
  paletteFiltered: [],
  onboardingDismissed: false,
  starToastShown: false,
  flex: {
    preset: 'overview',
    snippetMode: 'social',
    format: 'landscape',
    accent: 'signal-oled',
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
function showToast(message, isError = false, opts = {}) {
  const bar = $('toastBar');
  bar.textContent = '';
  bar.appendChild(document.createTextNode(String(message || '')));
  if (opts?.action?.href && opts?.action?.label) {
    const safeUrl = safeHref(opts.action.href);
    if (safeUrl) {
      bar.appendChild(
        el('a', {
          class: 'toast-action',
          href: safeUrl,
          target: '_blank',
          rel: 'noopener noreferrer',
          text: opts.action.label,
        })
      );
    }
  }
  bar.classList.toggle('is-err', Boolean(isError));
  bar.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => bar.classList.add('hidden'), opts?.action ? 6000 : 3600);
}

function showPostAhaStarToast(message) {
  if (state.starToastShown) {
    showToast(message);
    return;
  }
  state.starToastShown = true;
  showToast(message, false, {
    action: { label: 'Star on GitHub ->', href: 'https://github.com/BooByteStudio/Pulse' },
  });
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
  $('versionPill').textContent = `v${snap.version || '1.1.1'}`;
  $('footerVersion').textContent = `v${snap.version || '1.1.1'}`;
  document.title = `${brand} | BooByte Pulse`;

  const modePill = $('modePill');
  modePill.textContent = '';
  if (snap.demoMode) {
    modePill.className = 'pill';
    modePill.append(el('span', { class: 'demo-dot' }), ' [DEMO]');
    $('btnDemoToggle').textContent = 'Exit Demo';
  } else {
    modePill.className = 'pill pill-accent';
    modePill.append(el('span', { class: 'live-dot' }), ' [LIVE]');
    $('btnDemoToggle').textContent = 'Demo Mode';
  }

  const banner = $('statusBanner');
  banner.classList.remove('is-demo', 'is-active');
  const btnConnectDemo = $('btnConnectFromDemo');
  if (snap.demoMode) {
    banner.classList.add('is-demo');
    $('statusText').textContent = '[DEMO] Viewing sample dataset (@northwind_dev). Connect your handles in 10s for live stats.';
    btnConnectDemo.textContent = 'Connect Your Accounts (10s)';
    btnConnectDemo.classList.remove('hidden');
  } else if (snap.needsOnboarding) {
    $('statusText').textContent = '[SETUP] No sources configured yet. Add a GitHub handle, YouTube @handle, or package name in 10 seconds.';
    btnConnectDemo.textContent = 'Quick Setup (10s)';
    btnConnectDemo.classList.remove('hidden');
  } else {
    btnConnectDemo.classList.add('hidden');
    if (snap.hasNewActivity) banner.classList.add('is-active');
    const cacheTag = snap.cache?.status ? ` | CACHE:${String(snap.cache.status).toUpperCase()}` : '';
    const checked = snap.checkedAt ? `SYNCED ${fmtRelativeTime(snap.checkedAt)}` : 'READY';
    const actText = snap.hasNewActivity ? ' | [DELTA:ACTIVE]' : ' | [OK]';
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

/* ============================================================
 * Zero-Library Crisp SVG Sparklines, Density, Copy Micro-Actions & Telemetry Rail
 * ============================================================ */

function createSparklineSvg(rawValues, { stroke = '#71717A', markerFill = '#E4E4E7', baseStroke = '#1A1A1A' } = {}) {
  const values = (Array.isArray(rawValues) ? rawValues : [])
    .map((v) => Number(v))
    .filter((v) => Number.isFinite(v) && v >= 0);
  const series = values.length >= 2 ? values : values.length === 1 ? [values[0], values[0]] : [0, 0];

  const W = 180;
  const H = 18;
  const padX = 2;
  const padY = 2;
  const minVal = Math.min(...series);
  const maxVal = Math.max(...series);
  const span = maxVal - minVal;

  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('class', 'kpi-sparkline');
  svg.setAttribute('shape-rendering', 'crispEdges');

  const baseLine = document.createElementNS(SVG_NS, 'line');
  baseLine.setAttribute('x1', '0');
  baseLine.setAttribute('y1', String(H - 1));
  baseLine.setAttribute('x2', String(W));
  baseLine.setAttribute('y2', String(H - 1));
  baseLine.setAttribute('stroke', baseStroke);
  baseLine.setAttribute('stroke-width', '1');
  svg.appendChild(baseLine);

  const pts = [];
  let lastX = padX;
  let lastY = H - padY - 1;
  for (let i = 0; i < series.length; i += 1) {
    const x = Math.round(padX + (i / Math.max(1, series.length - 1)) * (W - padX * 2));
    const norm = span > 0 ? (series[i] - minVal) / span : 0.35;
    const y = Math.round(H - padY - 1 - norm * (H - padY * 2 - 2));
    pts.push(`${x},${y}`);
    lastX = x;
    lastY = y;
  }

  const poly = document.createElementNS(SVG_NS, 'polyline');
  poly.setAttribute('fill', 'none');
  poly.setAttribute('stroke', stroke);
  poly.setAttribute('stroke-width', '1.25');
  poly.setAttribute('points', pts.join(' '));
  svg.appendChild(poly);

  const dot = document.createElementNS(SVG_NS, 'rect');
  dot.setAttribute('x', String(Math.max(0, lastX - 2)));
  dot.setAttribute('y', String(Math.max(0, lastY - 2)));
  dot.setAttribute('width', '3');
  dot.setAttribute('height', '3');
  dot.setAttribute('fill', markerFill);
  svg.appendChild(dot);

  return svg;
}

function renderKpiSparklines(snap) {
  const plats = snap.platforms || {};
  const videoItems = ['youtube', 'instagram', 'facebook', 'tiktok', 'x']
    .flatMap((k) => (Array.isArray(plats[k]?.items) ? plats[k].items : []))
    .filter((it) => it && Number(it.views) >= 0)
    .sort((a, b) => Date.parse(a.publishedAt || '') - Date.parse(b.publishedAt || ''));

  const viewsSeries = videoItems.length >= 2
    ? videoItems.slice(-12).map((it) => Number(it.views || 0))
    : ['youtube', 'instagram', 'facebook', 'tiktok', 'x'].map((k) => Number(plats[k]?.stats?.views || 0));

  const likesSeries = videoItems.length >= 2
    ? videoItems.slice(-12).map((it) => Number(it.likes || 0))
    : ['youtube', 'instagram', 'facebook', 'tiktok', 'x'].map((k) => Number(plats[k]?.stats?.likes || 0));

  const ghHist = Array.isArray(plats.github?.history) ? plats.github.history : [];
  const installsSeries = ghHist.length >= 2
    ? ghHist.map((h) => Number(h.raw || h.installer || 0))
    : (plats.github?.repos || []).map((r) => Number(r.totalDownloads || 0)).reverse();

  const followerSeries = ['youtube', 'instagram', 'facebook', 'tiktok', 'x', 'github']
    .map((k) => Number(plats[k]?.stats?.followers || 0));

  const mount = (id, vals, opts) => {
    const slot = $(id);
    if (!slot) return;
    slot.textContent = '';
    slot.appendChild(createSparklineSvg(vals, opts));
  };

  const theme = resolvePrecisionTheme(state.theme);
  mount('sparkViews', viewsSeries, { stroke: theme.sparkPrimary, markerFill: theme.sparkMarker, baseStroke: theme.sparkBase });
  mount('sparkLikes', likesSeries, { stroke: theme.sparkMuted, markerFill: theme.sparkMutedMarker, baseStroke: theme.sparkBase });
  mount('sparkInstalls', installsSeries, { stroke: theme.sparkMuted, markerFill: theme.sparkMutedMarker, baseStroke: theme.sparkBase });
  mount('sparkFollowers', followerSeries, { stroke: theme.sparkMuted, markerFill: theme.sparkMutedMarker, baseStroke: theme.sparkBase });
}

function applyTheme(themeId, persist = true, notify = false) {
  const theme = resolvePrecisionTheme(themeId);
  state.theme = theme.id;
  state.flex.accent = theme.id;
  document.documentElement.dataset.theme = theme.id;

  const btn = $('btnThemeToggle');
  if (btn) {
    btn.textContent = `[THEME: ${theme.label}]`;
    btn.setAttribute('aria-label', `Theme: ${theme.label}. Press T or click to cycle.`);
  }

  if (persist) {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme.id);
    } catch { /* ignore */ }
  }

  if (state.snapshot) {
    renderKpiSparklines(state.snapshot);
    if (!$('flexModal')?.classList.contains('hidden')) {
      syncFlexControlInputs();
      renderFlexCanvas();
    }
  }
  if (notify) {
    showToast(`Theme switched to ${theme.label}.`);
  }
}

function cycleTheme() {
  const idx = THEME_ORDER.indexOf(state.theme);
  const nextId = THEME_ORDER[(idx + 1) % THEME_ORDER.length];
  applyTheme(nextId, true, true);
}

function renderTelemetryRail(snap) {
  const rt = snap?.runtime || {};
  const port = rt.port || (window.location.port ? Number(window.location.port) : 8791);
  const cacheStatus = String(snap?.cache?.status || (snap?.demoMode ? 'DEMO' : 'LIVE')).toUpperCase();
  const heapVal = Number.isFinite(Number(rt.heapMb)) ? `${Number(rt.heapMb).toFixed(1)} MB` : '0.0 MB';
  const fetchMs = Number.isFinite(Number(rt.fetchMs)) ? Number(rt.fetchMs) : 0;

  if ($('railHost')) $('railHost').textContent = `${rt.host || '127.0.0.1'}:${port}`;
  if ($('railLatency')) $('railLatency').textContent = `${fetchMs}ms`;
  if ($('railCache')) $('railCache').textContent = `CACHE:${cacheStatus}`;
  if ($('railHeap')) $('railHeap').textContent = heapVal;
  if ($('railDeps')) $('railDeps').textContent = rt.zeroDeps === false ? 'DEPS' : '0 DEPS';
  if ($('railVault')) $('railVault').textContent = rt.dpapiLocked === false ? 'VAULT:0600' : 'DPAPI:LOCKED';
  if ($('railOtp')) $('railOtp').textContent = 'OTP_SCRUB:ACTIVE';
  if ($('railNode')) $('railNode').textContent = rt.nodeVersion ? `NODE ${rt.nodeVersion}` : 'NODE 20+';
}

function applyDenseMode(enabled, persist = true) {
  state.denseMode = Boolean(enabled);
  document.documentElement.dataset.density = state.denseMode ? 'dense' : 'normal';
  const btn = $('btnDenseToggle');
  if (btn) {
    btn.textContent = state.denseMode ? '[DENSE:ON]' : '[DENSE]';
    btn.classList.toggle('btn-dense-active', state.denseMode);
    btn.setAttribute('aria-pressed', String(state.denseMode));
  }
  if (persist) {
    try {
      window.localStorage.setItem(DENSITY_STORAGE_KEY, state.denseMode ? 'dense' : 'normal');
    } catch { /* ignore */ }
  }
}

function flashMicroCopied(btn) {
  if (!btn) return;
  const orig = btn.dataset.origLabel || btn.textContent;
  btn.dataset.origLabel = orig;
  btn.textContent = '[COPIED]';
  btn.classList.add('is-copied');
  clearTimeout(btn.__copyTimer);
  btn.__copyTimer = setTimeout(() => {
    btn.textContent = orig;
    btn.classList.remove('is-copied');
  }, 1400);
}

async function copyClipboardPayload(text, btn = null, toastLabel = 'Copied to clipboard.') {
  try {
    await navigator.clipboard.writeText(text);
    flashMicroCopied(btn);
    showToast(toastLabel);
  } catch {
    showToast('Clipboard write unavailable in this browser context.', true);
  }
}

function buildCurlCommand(endpointPath) {
  const origin = window.location.origin && /^https?:\/\//i.test(window.location.origin)
    ? window.location.origin
    : 'http://127.0.0.1:8791';
  const cleanPath = String(endpointPath || '/api/snapshot').startsWith('/') ? endpointPath : `/${endpointPath}`;
  return `curl -s ${origin}${cleanPath}`;
}

function buildJsonPayload(target) {
  const snap = state.snapshot || {};
  if (target === 'showdown') return JSON.stringify(snap.showdown || {}, null, 2);
  if (target === 'releases') return JSON.stringify({ github: snap.platforms?.github || {}, packages: snap.packages || {} }, null, 2);
  if (target === 'growth') return JSON.stringify(state.growth || {}, null, 2);
  if (target === 'tech-wire') return JSON.stringify(state.techWire || {}, null, 2);
  if (target === 'inbox') return JSON.stringify({ supportInbox: snap.supportInbox || {}, comments: snap.comments || [] }, null, 2);
  return JSON.stringify(snap, null, 2);
}

async function copyMarkdownDigest(btn = null) {
  try {
    const res = await fetch('/api/digest.md', { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const markdown = await res.text();
    await copyClipboardPayload(markdown, btn, 'Copied OTP-scrubbed Markdown digest.');
  } catch (err) {
    showToast(`Failed to copy Markdown digest: ${err?.message || err}`, true);
  }
}

function jumpToSection(id) {
  const node = $(id);
  if (!node) return;
  node.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function openTechWireView() {
  if (!state.techWire) {
    loadTechWire(false);
  }
  jumpToSection('techWirePanel');
}

function getPaletteCommands() {
  return [
    { id: 'tech-wire', label: 'Open BooByte AI Tech Wire (2x Daily)', hint: 'W', run: () => openTechWireView() },
    { id: 'refresh', label: 'Refresh Live Snapshot', hint: 'R', run: () => loadSnapshot(true) },
    { id: 'theme-cycle', label: `Cycle Precision Theme (Current: ${resolvePrecisionTheme(state.theme).label})`, hint: 'T', run: () => cycleTheme() },
    { id: 'theme-signal', label: 'Theme: Signal OLED (Dark + Signal Orange)', hint: 'OLED', run: () => applyTheme('signal-oled', true, true) },
    { id: 'theme-daylight', label: 'Theme: Daylight Paper (Light + Signal Orange)', hint: 'LIGHT', run: () => applyTheme('daylight-paper', true, true) },
    { id: 'theme-lab-ice', label: 'Theme: Lab Ice (Dark + Instrument Ice)', hint: 'ICE', run: () => applyTheme('lab-ice', true, true) },
    { id: 'theme-swiss', label: 'Theme: Swiss Mono (Light + Pure Monochrome)', hint: 'MONO', run: () => applyTheme('swiss-mono', true, true) },
    { id: 'dense', label: state.denseMode ? 'Disable [DENSE] Compact Mode' : 'Enable [DENSE] Compact Mode', hint: 'D', run: () => applyDenseMode(!state.denseMode) },
    { id: 'demo', label: state.demoMode ? 'Exit Demo Mode (Live Data)' : 'Switch to Demo Mode', hint: 'DEMO', run: () => setDemoMode(!state.demoMode) },
    { id: 'jump-1', label: 'Jump: [1] Top KPIs & Overview', hint: '1', run: () => jumpToSection('kpiSection') },
    { id: 'jump-2', label: 'Jump: [2] Cross-Platform Video Showdown', hint: '2', run: () => jumpToSection('showdownPanel') },
    { id: 'jump-3', label: 'Jump: [3] GitHub Releases & 14d Traffic', hint: '3', run: () => jumpToSection('releasesPanel') },
    { id: 'jump-4', label: 'Jump: [4] Growth & Distribution Monitor', hint: '4 / G', run: () => jumpToSection('growthPanel') },
    { id: 'jump-5', label: 'Jump: [5] Unified Comment & Support Inbox', hint: '5', run: () => jumpToSection('inboxPanel') },
    { id: 'tab-support', label: 'Open Headless Support Inbox Tab', hint: 'INBOX', run: () => { state.inboxTab = 'support'; if (state.snapshot) { renderInbox(state.snapshot); renderSupportInbox(state.snapshot); } jumpToSection('inboxPanel'); } },
    { id: 'tab-drafts', label: 'Open Local Draft Queue Tab', hint: 'Q', run: () => { state.inboxTab = 'drafts'; if (state.snapshot) updateInboxTabUi(state.snapshot); renderDraftQueue(); jumpToSection('inboxPanel'); } },
    { id: 'copy-mcp', label: '[MCP Config] Copy Standard MCP JSON (Claude/Cursor/Antigravity/LM Studio)', hint: 'MCP', run: () => copyClipboardPayload(MCP_CLIENT_CONFIG_SNIPPET, $('btnCopyMcpConfig'), 'Copied standard mcpServers JSON config.') },
    { id: 'copy-mcp-opencode', label: '[MCP Config] Copy OpenCode MCP JSON ("mcp")', hint: 'MCP', run: () => copyClipboardPayload(OPENCODE_MCP_CONFIG_SNIPPET, $('btnCopyMcpConfig'), 'Copied OpenCode MCP JSON config.') },
    { id: 'copy-digest-md', label: 'Copy Markdown Digest (/api/digest.md, OTP-Scrubbed)', hint: 'M', run: () => copyMarkdownDigest($('btnCopyDigestMd')) },
    { id: 'copy-curl', label: 'Copy Agent Snapshot curl Command', hint: 'C', run: () => copyClipboardPayload(buildCurlCommand('/api/snapshot'), $('btnCopySnapCurl'), 'Copied snapshot curl command.') },
    { id: 'copy-json', label: 'Copy Full Snapshot JSON', hint: 'E', run: () => copyClipboardPayload(buildJsonPayload('snapshot'), $('btnCopySnapJson'), 'Copied snapshot JSON.') },
    { id: 'flex', label: 'Open OLED Flex Card PNG Studio', hint: 'F', run: () => openFlexModal() },
    { id: 'settings', label: 'Open Settings & Encrypted Vault', hint: 'S', run: () => openSettingsModal() },
    { id: 'shortcuts', label: 'Show Keyboard Shortcuts Cheat-Sheet', hint: '?', run: () => openShortcutsModal() },
    { id: 'star', label: 'Star BooByte Pulse on GitHub', hint: 'GITHUB', run: () => window.open('https://github.com/BooByteStudio/Pulse', '_blank', 'noopener,noreferrer') },
  ];
}

function renderPaletteList(query = '') {
  const listEl = $('cmdPaletteList');
  if (!listEl) return;
  const q = String(query || '').trim().toLowerCase();
  const cmds = getPaletteCommands().filter((c) => !q || c.label.toLowerCase().includes(q) || c.hint.toLowerCase().includes(q));
  state.paletteFiltered = cmds;
  if (state.paletteSelectedIdx >= cmds.length) state.paletteSelectedIdx = Math.max(0, cmds.length - 1);
  listEl.textContent = '';

  if (cmds.length === 0) {
    listEl.appendChild(el('div', { class: 'empty-state', text: 'No matching commands.' }));
    return;
  }

  cmds.forEach((cmd, idx) => {
    const itemBtn = el(
      'button',
      {
        type: 'button',
        role: 'option',
        class: `palette-item${idx === state.paletteSelectedIdx ? ' is-selected' : ''}`,
        onClick: () => {
          closeCommandPalette();
          cmd.run();
        },
      },
      el('span', { text: cmd.label }),
      el('kbd', { text: cmd.hint })
    );
    listEl.appendChild(itemBtn);
  });
}

function openCommandPalette() {
  const modal = $('cmdPaletteModal');
  if (!modal) return;
  state.paletteSelectedIdx = 0;
  $('cmdPaletteInput').value = '';
  renderPaletteList('');
  modal.classList.remove('hidden');
  $('cmdPaletteInput').focus();
}

function closeCommandPalette() {
  $('cmdPaletteModal')?.classList.add('hidden');
}

function openShortcutsModal() {
  $('shortcutsModal')?.classList.remove('hidden');
}

function closeShortcutsModal() {
  $('shortcutsModal')?.classList.add('hidden');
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
  badge.textContent = newComments > 0 ? `[${newComments} NEW]` : `[${fmtInt(t.comments)} INBOX]`;
  badge.className = newComments > 0 ? 'pill pill-accent' : 'pill';
  const fd = fmtDelta(d.followers);
  $('kpiFollowersSub').textContent = `Followers delta ${fd.text} | ${fmtInt(t.comments)} outside comments`;

  renderKpiSparklines(snap);
}

function renderShowdown(snap) {
  const sd = snap.showdown || { rows: [], totalMatchedClips: 0, totalCrossPlatformViews: 0 };
  const meta = $('showdownMeta');
  const body = $('showdownBody');
  meta.textContent = '';
  body.textContent = '';

  meta.appendChild(el('span', { class: 'pill mono', text: `[${fmtInt(sd.totalMatchedClips)} CLIPS]` }));
  if (sd.totalCrossPlatformViews > 0) {
    meta.appendChild(el('span', { class: 'pill mono', text: `${fmtInt(sd.totalCrossPlatformViews)} VIEWS` }));
  }
  if (sd.topPlatform?.platform) {
    const pm = PLATFORM_META[sd.topPlatform.platform] || { label: sd.topPlatform.platform };
    meta.appendChild(
      el('span', {
        class: 'pill pill-accent',
        text: `LEADER: ${pm.label.toUpperCase()} (${sd.topPlatform.wins} ${sd.topPlatform.wins === 1 ? 'WIN' : 'WINS'})`,
      })
    );
  }

  const videoPlats = ['youtube', 'instagram', 'facebook', 'tiktok', 'x'];
  const connectedVideoCount = videoPlats.filter((k) => {
    const p = snap.platforms?.[k];
    return Boolean(p && !p.unconfigured);
  }).length;
  const showdownPanel = $('showdownPanel');
  const releasesPanel = $('releasesPanel');
  const hasRows = Boolean(sd.rows && sd.rows.length > 0);
  const shouldCollapseBelowReleases = !snap.demoMode && connectedVideoCount === 0 && !hasRows;

  // Stranger-first dev UX: when 0 video platforms are connected, place GitHub Releases/Packages/MCP above the fold
  if (showdownPanel && releasesPanel && showdownPanel.parentElement === releasesPanel.parentElement) {
    if (shouldCollapseBelowReleases) {
      if (releasesPanel.nextElementSibling !== showdownPanel) {
        releasesPanel.after(showdownPanel);
      }
    } else if (showdownPanel.nextElementSibling !== releasesPanel) {
      releasesPanel.before(showdownPanel);
    }
  }

  if (!hasRows) {
    if (shouldCollapseBelowReleases) {
      body.appendChild(
        el(
          'details',
          { class: 'showdown-collapsed' },
          el('summary', { text: '0 video platforms connected (collapsed below Releases & MCP) - expand to connect YouTube, Reels, TikTok, or X' }),
          el(
            'div',
            { class: 'showdown-collapsed-body' },
            'Connect at least two video platforms (such as YouTube + TikTok or Instagram Reels) in Settings & Vault to unlock side-by-side Cross-Platform Video Showdowns. ',
            el('button', { type: 'button', class: 'btn btn-sm', text: 'Open Settings', onClick: () => openSettingsModal() })
          )
        )
      );
    } else {
      body.appendChild(
        el('div', {
          class: 'empty-state',
          text: 'No cross-platform clip matches yet. Connect at least two video platforms (such as YouTube + TikTok or Instagram Reels) with matching titles or publish dates within 72 hours to unlock side-by-side Video Showdowns.',
        })
      );
    }
    return;
  }

  const plats = ['youtube', 'instagram', 'facebook', 'tiktok', 'x'];
  const sortKey = state.showdownSort?.key || 'totalViews';
  const sortDir = state.showdownSort?.dir === 'asc' ? 'asc' : 'desc';
  const getSortVal = (row, key) => {
    if (key === 'title') return String(row.title || '').toLowerCase();
    if (key === 'totalViews') return Number(row.totalViews || 0);
    return Number(row.byPlatform?.[key]?.views || 0);
  };
  const sortedRows = [...sd.rows].sort((a, b) => {
    const va = getSortVal(a, sortKey);
    const vb = getSortVal(b, sortKey);
    if (typeof va === 'string' && typeof vb === 'string') {
      return sortDir === 'asc' ? va.localeCompare(vb) : vb.localeCompare(va);
    }
    return sortDir === 'asc' ? va - vb : vb - va;
  });

  const makeSortableTh = (label, key, extraCls = '') => {
    const isActive = sortKey === key;
    const arrow = isActive ? (sortDir === 'asc' ? '\u25B2' : '\u25BC') : '\u25BC';
    return el(
      'th',
      {
        class: `${extraCls} sortable${isActive ? ' sort-active' : ''}`.trim(),
        title: `Sort by ${label}`,
        onClick: () => {
          if (state.showdownSort.key === key) {
            state.showdownSort.dir = state.showdownSort.dir === 'desc' ? 'asc' : 'desc';
          } else {
            state.showdownSort = { key, dir: key === 'title' ? 'asc' : 'desc' };
          }
          if (state.snapshot) renderShowdown(state.snapshot);
        },
      },
      label,
      el('span', { class: 'sort-arrow', text: arrow })
    );
  };

  const thead = el(
    'thead',
    {},
    el(
      'tr',
      {},
      makeSortableTh('Clip / Video Title', 'title'),
      ...plats.map((p) => makeSortableTh(PLATFORM_META[p].short, p, 'num-col')),
      makeSortableTh('Total', 'totalViews', 'num-col'),
      el('th', { text: 'Leader' })
    )
  );

  const tbody = el('tbody');
  for (const row of sortedRows) {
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
          ? el('span', { class: 'pill pill-accent', text: `${winMeta.short} ${row.winnerSharePct}%` })
          : el('span', { class: 'pill', text: 'TIE' })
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
            class: 'pill pill-accent',
            title: trafficScopeHint,
            text: tr.reason === 'push_scope_required' ? 'PAT:ADMIN_RO_NEEDED' : 'PAT:OPTIONAL_TRAFFIC',
          })
        );
        refWrap.appendChild(
          el('span', {
            class: 'pill',
            title: trafficScopeHint,
            text: trafficScopeHint,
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

  const integrity = fn.integrity || null;
  const split = fn.referrerSplit || null;
  const cleanDls = Number(fn.totalDownloads ?? 0);
  const clicks = Number(fn.checkoutClicks ?? 0);

  meta.appendChild(el('span', { class: 'pill pill-green', text: 'Zero-PII Verified' }));
  meta.appendChild(el('span', { class: 'pill mono', text: `${fn.windowDays || 30}d Window` }));
  if (integrity) {
    meta.appendChild(
      el('span', {
        class: integrity.hasSkewWarning ? 'pill pill-accent mono' : 'pill pill-green mono',
        text: integrity.hasSkewWarning ? '[SKEW DETECTED]' : '[INTEGRITY:CLEAN]',
      })
    );
  }

  if (!fn.ok) {
    body.appendChild(el('div', { class: 'empty-state', text: `Funnel endpoint warning: ${fn.error || 'Unavailable'}` }));
    return;
  }

  const clicksSub = split && Number(split.totalTrackedCheckouts || 0) > 0
    ? `${fmtInt(split.siteCheckouts)} ${split.siteHost || 'on-site'} | ${fmtInt(split.directCheckouts)} direct (${Number(split.directCheckoutSharePct || 0).toFixed(1)}%)`
    : `${fmtInt(fn.ordersCount)} settled orders`;

  body.appendChild(
    el(
      'div',
      { class: 'metric-strip' },
      el(
        'div',
        { class: 'mini-metric' },
        el('div', { class: 'mini-metric-label', text: 'Settled Revenue' }),
        el('div', { class: 'mini-metric-val', text: fn.grossRevenueFormatted || '$0.00' }),
        el('div', { class: 'mini-metric-sub', text: `${fmtInt(fn.ordersCount)} completed orders` })
      ),
      el(
        'div',
        { class: 'mini-metric' },
        el('div', { class: 'mini-metric-label', text: 'Clean Downloads' }),
        el('div', { class: 'mini-metric-val', text: fmtInt(cleanDls) }),
        el('div', { class: 'mini-metric-sub', text: `${fmtInt(fn.checksumDownloads || 0)} checksum hits excluded` })
      ),
      el(
        'div',
        { class: 'mini-metric' },
        el('div', { class: 'mini-metric-label', text: 'Checkout Clicks' }),
        el('div', { class: 'mini-metric-val', text: fmtInt(clicks) }),
        el('div', { class: 'mini-metric-sub', text: clicksSub })
      ),
      el(
        'div',
        { class: 'mini-metric' },
        el('div', { class: 'mini-metric-label', text: 'Conversion Rate' }),
        el('div', { class: 'mini-metric-val', text: `${Number(fn.overallConversionPct || 0).toFixed(2)}%` }),
        el('div', { class: 'mini-metric-sub', text: 'Orders / installer downloads' })
      )
    )
  );

  // Funnel Integrity & Referrer Split Callout (distinguishes on-site intent vs raw direct /buy/* hits)
  if (integrity || (split && Number(split.totalTrackedCheckouts || 0) > 0)) {
    const refPills = [];
    if (split && (split.totalTrackedCheckouts > 0 || split.totalTrackedDownloads > 0)) {
      refPills.push(
        el('span', {
          class: 'pill pill-green mono',
          text: `${split.siteHost || 'on-site'}: ${fmtInt(split.siteCheckouts)} checkouts / ${fmtInt(split.siteDownloads)} DLs`,
        })
      );
      refPills.push(
        el('span', {
          class: split.directCheckouts > split.siteCheckouts ? 'pill pill-accent mono' : 'pill mono',
          text: `direct /buy/*: ${fmtInt(split.directCheckouts)} checkouts / ${fmtInt(split.directDownloads)} DLs (${Number(split.directCheckoutSharePct || 0).toFixed(1)}%)`,
        })
      );
      if (Number(split.externalCheckouts || 0) > 0 || Number(split.externalDownloads || 0) > 0) {
        refPills.push(
          el('span', {
            class: 'pill mono',
            text: `external: ${fmtInt(split.externalCheckouts)} checkouts / ${fmtInt(split.externalDownloads)} DLs`,
          })
        );
      }
    }

    const integrityTag = integrity?.hasSkewWarning
      ? (integrity.overallClicksExceedDownloads ? '[CLICKS > DLS]' : '[DIRECT SKEW]')
      : '[INTEGRITY:CLEAN]';

    body.appendChild(
      el(
        'div',
        { class: `traffic-callout funnel-integrity-callout${integrity?.hasSkewWarning ? ' is-skew' : ''}` },
        el(
          'div',
          { class: 'funnel-integrity-note' },
          el('span', { class: integrity?.hasSkewWarning ? 'pill pill-accent mono' : 'pill pill-green mono', text: integrityTag }),
          el('span', { text: integrity?.summary || 'Funnel referrer split active.' })
        ),
        refPills.length > 0 ? el('div', { class: 'traffic-referrers' }, ...refPills) : null
      )
    );
  }

  if (fn.products && fn.products.length > 0) {
    const siteShort = split?.siteHost || 'site';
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
          el('th', { text: 'Referrer Split' }),
          el('th', { class: 'num-col', text: 'Orders' }),
          el('th', { class: 'num-col', text: 'Gross' }),
          el('th', { class: 'num-col', text: 'Conv.' })
        )
      ),
      el(
        'tbody',
        {},
        ...fn.products.map((p) => {
          const isSkewed = Boolean(p.clicksExceedDownloads || Number(p.checkoutClicks || 0) > Number(p.downloads || 0));
          const refs = p.referrers || {};
          const refParts = [];
          if (Number(refs.siteCheckouts || 0) > 0) refParts.push(`${fmtInt(refs.siteCheckouts)} ${siteShort}`);
          if (Number(refs.directCheckouts || 0) > 0) refParts.push(`${fmtInt(refs.directCheckouts)} direct`);
          if (Number(refs.externalCheckouts || 0) > 0) refParts.push(`${fmtInt(refs.externalCheckouts)} ext`);

          return el(
            'tr',
            {},
            el(
              'td',
              {},
              el('span', { text: p.label || p.product }),
              isSkewed
                ? el('span', {
                    class: 'pill pill-accent mono funnel-skew-badge',
                    title: 'Checkout clicks exceed product downloads (possible direct /buy/* hit or link-scanner skew)',
                    text: '[CLICKS > DLS]',
                  })
                : null
            ),
            el('td', { class: 'num-col', text: fmtInt(p.downloads) }),
            el('td', { class: 'num-col', text: fmtInt(p.checkoutClicks) }),
            el('td', { class: 'mono field-hint', text: refParts.length > 0 ? refParts.join(' | ') : '-' }),
            el('td', { class: 'num-col', text: fmtInt(p.completedOrders) }),
            el('td', { class: 'num-col mono', text: p.grossFormatted || '$0.00' }),
            el('td', { class: 'num-col', text: `${Number(p.conversionPct || 0).toFixed(2)}%` })
          );
        })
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
  renderTelemetryRail(snap);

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

const CANVAS_SANS = 'system-ui, -apple-system, "Segoe UI", sans-serif';
const CANVAS_MONO = 'ui-monospace, "Cascadia Mono", Consolas, monospace';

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
  const theme = resolvePrecisionTheme(state.flex.accent || state.theme);
  const pad = isSquare ? 52 : 44;

  // Theme-matched Precision Instrument canvas (Dark OLED or Light Daylight Paper / Swiss Mono)
  ctx.fillStyle = theme.bg;
  ctx.fillRect(0, 0, W, H);

  // Razor-sharp 1px architectural hairline outer frame
  ctx.strokeStyle = theme.borderStrong;
  ctx.lineWidth = 1;
  ctx.strokeRect(20.5, 20.5, W - 41, H - 41);

  // Surgical 3px top-left hardware index mark
  ctx.fillStyle = theme.primary;
  ctx.fillRect(20, 20, 96, 3);

  // Header pulse mark + title
  const pulseX = pad;
  const pulseY = isSquare ? pad + 6 : pad + 2;
  ctx.strokeStyle = theme.ink;
  ctx.lineWidth = 3;
  ctx.lineCap = 'square';
  ctx.lineJoin = 'miter';
  ctx.beginPath();
  ctx.moveTo(pulseX, pulseY + 18);
  ctx.lineTo(pulseX + 10, pulseY + 18);
  ctx.lineTo(pulseX + 15, pulseY + 4);
  ctx.lineTo(pulseX + 22, pulseY + 30);
  ctx.lineTo(pulseX + 28, pulseY + 11);
  ctx.lineTo(pulseX + 33, pulseY + 18);
  ctx.lineTo(pulseX + 42, pulseY + 18);
  ctx.stroke();
  ctx.fillStyle = theme.primary;
  ctx.fillRect(pulseX + 42, pulseY + 15, 6, 6);

  const subtitle = state.flex.subtitle.trim() || snap.brandName || 'My Studio';
  const presetMeta = MILESTONE_PRESETS[state.flex.preset] || MILESTONE_PRESETS.overview;
  ctx.fillStyle = theme.text || theme.primary;
  ctx.font = `700 18px ${CANVAS_MONO}`;
  const maxSubW = presetMeta.badgeText ? W - pad * 2 - 420 : W - pad * 2 - 220;
  ctx.fillText(fitText(ctx, subtitle.toUpperCase(), Math.max(140, maxSubW)), pulseX + 60, pulseY + 24);

  // Date stamp hairline box on top right
  const stamp = new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }).toUpperCase();
  ctx.font = `600 15px ${CANVAS_MONO}`;
  const stampW = ctx.measureText(stamp).width + 24;
  ctx.fillStyle = theme.surface;
  ctx.strokeStyle = theme.borderStrong;
  ctx.lineWidth = 1;
  ctx.fillRect(W - pad - stampW, pulseY + 2, stampW, 30);
  ctx.strokeRect(W - pad - stampW + 0.5, pulseY + 2.5, stampW - 1, 29);
  ctx.fillStyle = theme.inkMuted;
  ctx.fillText(stamp, W - pad - stampW + 12, pulseY + 22);

  // Optional Milestone Preset structured bracket badge beside date stamp
  if (presetMeta.badgeText) {
    const bTxt = `[${presetMeta.badgeText}]`;
    ctx.font = `700 13.5px ${CANVAS_MONO}`;
    const badgeW = ctx.measureText(bTxt).width + 22;
    const badgeX = W - pad - stampW - badgeW - 8;
    ctx.fillStyle = theme.soft;
    ctx.strokeStyle = theme.accentBorder;
    ctx.lineWidth = 1;
    ctx.fillRect(badgeX, pulseY + 2, badgeW, 30);
    ctx.strokeRect(badgeX + 0.5, pulseY + 2.5, badgeW - 1, 29);
    ctx.fillStyle = theme.text || theme.primary;
    ctx.fillText(bTxt, badgeX + 11, pulseY + 22);
  }

  // Headline
  const headlineY = isSquare ? pulseY + 78 : pulseY + 66;
  ctx.fillStyle = theme.ink;
  ctx.font = isSquare ? `800 44px ${CANVAS_SANS}` : `800 38px ${CANVAS_SANS}`;
  ctx.fillText(fitText(ctx, state.flex.headline || 'Launch & Growth Snapshot', W - pad * 2), pad, headlineY);

  // Assemble chosen stat tiles (95% monochrome + 1 surgical accent on primary tile only)
  const t = snap.totals || {};
  const d = snap.deltas || {};
  const tiles = [];
  if (state.flex.showViews) {
    tiles.push({
      label: 'TOTAL TRACKED VIEWS',
      value: fmtInt(t.views),
      sub: d.views > 0 ? `+${fmtInt(d.views)} recent | ${fmtInt(t.likes)} likes` : `${fmtInt(t.likes)} likes across platforms`,
      isPrimary: true,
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
      isPrimary: tiles.length === 0,
    });
  }
  if (state.flex.showStars) {
    if (Number(t.githubStars || 0) > 0) {
      tiles.push({
        label: 'GITHUB STARS',
        value: fmtInt(t.githubStars),
        sub: `${fmtInt(t.followers)} total followers`,
        isPrimary: tiles.length === 0,
      });
    } else {
      const igReach = Number(snap.platforms?.instagram?.stats?.reach || 0);
      tiles.push({
        label: 'AUDIENCE & ENGAGEMENT',
        value: fmtInt(t.followers),
        sub: igReach > 0 ? `${fmtInt(igReach)} IG reach | ${fmtInt(t.likes)} likes` : `${fmtInt(t.likes)} likes | ${fmtInt(t.comments)} comments`,
        isPrimary: tiles.length === 0,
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
          isPrimary: false,
        });
      } else {
        tiles.push({
          label: 'PACKAGE DOWNLOADS (30D)',
          value: fmtInt(t.packageMonthlyDownloads),
          sub: `${fmtInt(snap.packages?.stats?.totalDockerPulls || 0)} Docker pulls`,
          isPrimary: false,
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
        isPrimary: false,
      });
    }
  }
  if (state.flex.showRevenue && snap.funnel?.configured) {
    tiles.push({
      label: 'STORE REVENUE (30D)',
      value: snap.funnel.grossRevenueFormatted || '$0.00',
      sub: `${fmtInt(snap.funnel.ordersCount)} orders | ${Number(snap.funnel.overallConversionPct || 0).toFixed(2)}% conv`,
      isPrimary: false,
    });
  }

  if (tiles.length === 0) {
    tiles.push({
      label: 'TOTAL TRACKED VIEWS',
      value: fmtInt(t.views),
      sub: 'Local-first release & channel stats',
      isPrimary: true,
    });
  }

  const topShowdown = snap.showdown?.rows?.[0] || null;
  const topRepos = (snap.platforms?.github?.repos || [])
    .filter((r) => r && r.ok && r.releasesCount > 0)
    .slice(0, 4);
  const hasBottomBanner = Boolean(state.flex.showShowdown && (topShowdown || topRepos.length > 0));

  // Flat hairline architectural grid (zero floating rounded boxes)
  const shownTiles = tiles.slice(0, 4);
  const gridTop = headlineY + (isSquare ? 34 : 22);
  const cols = isSquare ? 2 : Math.min(shownTiles.length, shownTiles.length === 3 ? 3 : 2);
  const rows = Math.ceil(shownTiles.length / cols);
  const gridW = W - pad * 2;
  const tileW = gridW / cols;
  const tileH = hasBottomBanner
    ? (isSquare ? (rows === 1 ? 210 : 184) : (rows === 1 ? 186 : 134))
    : (isSquare ? (rows === 1 ? 300 : 265) : (rows === 1 ? 250 : 206));

  ctx.fillStyle = theme.surface;
  ctx.fillRect(pad, gridTop, gridW, rows * tileH);
  ctx.strokeStyle = theme.border;
  ctx.lineWidth = 1;
  ctx.strokeRect(pad + 0.5, gridTop + 0.5, gridW - 1, rows * tileH - 1);

  shownTiles.forEach((tile, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const tx = pad + col * tileW;
    const ty = gridTop + row * tileH;

    if (col > 0) {
      ctx.beginPath();
      ctx.moveTo(Math.round(tx) + 0.5, ty);
      ctx.lineTo(Math.round(tx) + 0.5, ty + tileH);
      ctx.strokeStyle = theme.border;
      ctx.stroke();
    }
    if (row > 0) {
      ctx.beginPath();
      ctx.moveTo(pad, Math.round(ty) + 0.5);
      ctx.lineTo(pad + gridW, Math.round(ty) + 0.5);
      ctx.strokeStyle = theme.border;
      ctx.stroke();
    }

    ctx.fillStyle = tile.isPrimary ? theme.primary : theme.dotMuted;
    ctx.fillRect(tx + 18, ty + (isSquare ? 28 : 24), 6, 6);

    ctx.fillStyle = theme.inkMuted;
    ctx.font = `700 13px ${CANVAS_MONO}`;
    ctx.fillText(tile.label, tx + 32, ty + (isSquare ? 35 : 31));

    ctx.fillStyle = theme.ink;
    const bigFontPx = hasBottomBanner ? (isSquare ? 50 : 42) : (isSquare ? 56 : 52);
    ctx.font = `700 ${bigFontPx}px ${CANVAS_MONO}`;
    const valY = hasBottomBanner
      ? (isSquare ? (rows === 1 ? 108 : 96) : (rows === 1 ? 102 : 86))
      : Math.round(tileH * 0.56);
    ctx.fillText(fitText(ctx, tile.value, tileW - 36), tx + 18, ty + valY);

    ctx.fillStyle = theme.inkDim;
    ctx.font = `500 14.5px ${CANVAS_MONO}`;
    ctx.fillText(fitText(ctx, tile.sub, tileW - 36), tx + 18, ty + tileH - (isSquare ? 22 : 18));
  });

  // Optional Bottom Feature Banner: Top Video Showdown OR Top Released GitHub Repos
  const afterGridY = gridTop + rows * tileH + (isSquare ? 20 : 16);
  const footerY = H - (isSquare ? 44 : 36);
  const availShowdownH = footerY - 28 - afterGridY;

  if (hasBottomBanner && topShowdown && availShowdownH >= 112) {
    const boxH = Math.min(isSquare ? 245 : 136, availShowdownH);
    ctx.fillStyle = theme.surface;
    ctx.strokeStyle = theme.borderStrong;
    ctx.lineWidth = 1;
    ctx.fillRect(pad, afterGridY, gridW, boxH);
    ctx.strokeRect(pad + 0.5, afterGridY + 0.5, gridW - 1, boxH - 1);
    ctx.fillStyle = theme.primary;
    ctx.fillRect(pad, afterGridY, 3, boxH);

    const winMeta = topShowdown.winner ? PLATFORM_META[topShowdown.winner] : null;
    ctx.fillStyle = theme.text || theme.primary;
    ctx.font = `700 13px ${CANVAS_MONO}`;
    ctx.fillText('TOP CROSS-PLATFORM VIDEO SHOWDOWN', pad + 18, afterGridY + 28);

    if (winMeta) {
      const pillTxt = `[LEADER: ${winMeta.short} ${topShowdown.winnerSharePct}%]`;
      ctx.font = `700 13.5px ${CANVAS_MONO}`;
      const pw = ctx.measureText(pillTxt).width + 20;
      ctx.fillStyle = theme.soft;
      ctx.strokeStyle = theme.accentBorder;
      ctx.fillRect(W - pad - pw - 14, afterGridY + 11, pw, 26);
      ctx.strokeRect(W - pad - pw - 13.5, afterGridY + 11.5, pw - 1, 25);
      ctx.fillStyle = theme.text || theme.primary;
      ctx.fillText(pillTxt, W - pad - pw - 4, afterGridY + 29);
    }

    ctx.fillStyle = theme.ink;
    ctx.font = `700 21px ${CANVAS_SANS}`;
    ctx.fillText(fitText(ctx, topShowdown.title, gridW - 36), pad + 18, afterGridY + 60);

    const plats = Object.values(topShowdown.byPlatform || {}).sort((a, b) => b.views - a.views);
    if (isSquare && boxH >= 200) {
      let rowY = afterGridY + 104;
      const maxViews = Math.max(1, plats[0]?.views || 1);
      for (const item of plats.slice(0, 4)) {
        const pm = PLATFORM_META[item.platform] || { short: item.platform };
        const isWin = item.platform === topShowdown.winner;
        ctx.fillStyle = isWin ? theme.ink : theme.inkMuted;
        ctx.font = `700 16px ${CANVAS_MONO}`;
        ctx.fillText(pm.short.padEnd(4, ' '), pad + 18, rowY);

        const barX = pad + 82;
        const barMaxW = gridW - 230;
        const barW = Math.max(8, Math.round((item.views / maxViews) * barMaxW));
        ctx.fillStyle = theme.barTrack;
        ctx.fillRect(barX, rowY - 12, barMaxW, 14);
        ctx.fillStyle = isWin ? theme.primary : theme.barMuted;
        ctx.fillRect(barX, rowY - 12, barW, 14);

        ctx.fillStyle = theme.ink;
        ctx.textAlign = 'right';
        ctx.fillText(`${fmtInt(item.views)} views`, W - pad - 18, rowY);
        ctx.textAlign = 'left';
        rowY += 32;
      }
    } else {
      let chipX = pad + 18;
      const chipY = afterGridY + 84;
      for (const item of plats.slice(0, 5)) {
        const pm = PLATFORM_META[item.platform] || { short: item.platform };
        const isWin = item.platform === topShowdown.winner;
        const txt = `${pm.short}: ${fmtCompact(item.views)}`;
        ctx.font = `700 14.5px ${CANVAS_MONO}`;
        const cw = ctx.measureText(txt).width + 22;
        if (chipX + cw > W - pad - 16) break;
        ctx.fillStyle = isWin ? theme.soft : theme.bg;
        ctx.strokeStyle = isWin ? theme.accentBorder : theme.borderStrong;
        ctx.lineWidth = 1;
        ctx.fillRect(chipX, chipY, cw, 30);
        ctx.strokeRect(chipX + 0.5, chipY + 0.5, cw - 1, 29);
        ctx.fillStyle = isWin ? (theme.text || theme.primary) : theme.inkSecondary;
        ctx.fillText(txt, chipX + 11, chipY + 20);
        chipX += cw + 8;
      }
    }
  } else if (hasBottomBanner && topRepos.length > 0 && availShowdownH >= 112) {
    const boxH = Math.min(isSquare ? 245 : 136, availShowdownH);
    ctx.fillStyle = theme.surface;
    ctx.strokeStyle = theme.borderStrong;
    ctx.lineWidth = 1;
    ctx.fillRect(pad, afterGridY, gridW, boxH);
    ctx.strokeRect(pad + 0.5, afterGridY + 0.5, gridW - 1, boxH - 1);
    ctx.fillStyle = theme.primary;
    ctx.fillRect(pad, afterGridY, 3, boxH);

    ctx.fillStyle = theme.text || theme.primary;
    ctx.font = `700 13px ${CANVAS_MONO}`;
    ctx.fillText('TOP GITHUB RELEASES (ASSET HITS)', pad + 18, afterGridY + 28);

    const ghOwner = snap.platforms?.github?.owner || '';
    if (ghOwner) {
      const pillTxt = `GITHUB.COM/${ghOwner.toUpperCase()}`;
      ctx.font = `700 13px ${CANVAS_MONO}`;
      const pw = ctx.measureText(pillTxt).width + 20;
      ctx.fillStyle = theme.bg;
      ctx.strokeStyle = theme.borderStrong;
      ctx.fillRect(W - pad - pw - 14, afterGridY + 11, pw, 26);
      ctx.strokeRect(W - pad - pw - 13.5, afterGridY + 11.5, pw - 1, 25);
      ctx.fillStyle = theme.inkSecondary;
      ctx.fillText(pillTxt, W - pad - pw - 4, afterGridY + 29);
    }

    if (isSquare && boxH >= 200) {
      let rowY = afterGridY + 76;
      const maxHits = Math.max(1, topRepos[0]?.totalDownloads || topRepos[0]?.installerDownloads || 1);
      for (let i = 0; i < Math.min(4, topRepos.length); i += 1) {
        const r = topRepos[i];
        const val = r.totalDownloads || r.installerDownloads || 0;
        ctx.fillStyle = theme.ink;
        ctx.font = `700 16px ${CANVAS_MONO}`;
        ctx.fillText(fitText(ctx, `${r.repo} (${r.latestTag})`, 260), pad + 18, rowY);

        const barX = pad + 290;
        const barMaxW = gridW - 445;
        const barW = Math.max(8, Math.round((val / maxHits) * barMaxW));
        ctx.fillStyle = theme.barTrack;
        ctx.fillRect(barX, rowY - 12, barMaxW, 14);
        ctx.fillStyle = i === 0 ? theme.primary : theme.barMuted;
        ctx.fillRect(barX, rowY - 12, barW, 14);

        ctx.fillStyle = theme.ink;
        ctx.font = `600 15px ${CANVAS_MONO}`;
        ctx.textAlign = 'right';
        ctx.fillText(`${fmtInt(val)} hits`, W - pad - 18, rowY);
        ctx.textAlign = 'left';
        rowY += 38;
      }
    } else {
      const chipGap = 10;
      const chipCount = Math.min(topRepos.length, 4);
      const chipW = Math.floor((gridW - 36 - chipGap * (chipCount - 1)) / chipCount);
      const chipY = afterGridY + 50;
      const chipH = 66;
      topRepos.slice(0, chipCount).forEach((r, idx) => {
        const cx = pad + 18 + idx * (chipW + chipGap);
        ctx.fillStyle = theme.bg;
        ctx.strokeStyle = idx === 0 ? theme.accentBorder : theme.borderStrong;
        ctx.lineWidth = 1;
        ctx.fillRect(cx, chipY, chipW, chipH);
        ctx.strokeRect(cx + 0.5, chipY + 0.5, chipW - 1, chipH - 1);

        ctx.fillStyle = theme.ink;
        ctx.font = `700 15px ${CANVAS_SANS}`;
        ctx.fillText(fitText(ctx, r.repo, chipW - 22), cx + 11, chipY + 25);

        ctx.fillStyle = idx === 0 ? (theme.text || theme.primary) : theme.inkMuted;
        ctx.font = `700 14px ${CANVAS_MONO}`;
        const statTxt = `${fmtCompact(r.totalDownloads)} hits | ${r.latestTag}`;
        ctx.fillText(fitText(ctx, statTxt, chipW - 22), cx + 11, chipY + 49);
      });
    }
  }

  // Footer instrument bar
  ctx.fillStyle = theme.inkDim;
  ctx.font = `600 15px ${CANVAS_MONO}`;
  ctx.fillText('127.0.0.1 | 0 DEPS | LOCAL-FIRST | ZERO TELEMETRY', pad, footerY);

  if (state.flex.showWatermark) {
    const footerLink = (MILESTONE_PRESETS[state.flex.preset] || MILESTONE_PRESETS.overview).footerDomain || 'boobyte.com/pulse';
    ctx.textAlign = 'right';
    ctx.fillStyle = theme.text || theme.primary;
    ctx.font = `700 16px ${CANVAS_MONO}`;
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
  const normTheme = resolvePrecisionTheme(state.flex.accent || state.theme).id;
  $('btnAccentSignalOled')?.classList.toggle('active', normTheme === 'signal-oled');
  $('btnAccentDaylightPaper')?.classList.toggle('active', normTheme === 'daylight-paper');
  $('btnAccentLabIce')?.classList.toggle('active', normTheme === 'lab-ice');
  $('btnAccentSwissMono')?.classList.toggle('active', normTheme === 'swiss-mono');
  $('btnSnippetSocial').classList.toggle('active', state.flex.snippetMode === 'social');
  $('btnSnippetBadge').classList.toggle('active', state.flex.snippetMode === 'badge');
  $('btnSnippetSvg')?.classList.toggle('active', state.flex.snippetMode === 'svg');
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
  const patch = buildPresetPatch(presetId, state.snapshot);
  Object.assign(state.flex, patch, { accent: state.theme });
  syncFlexControlInputs();
  renderFlexCanvas();
}

let flexInitialized = false;
function openFlexModal() {
  if (!state.snapshot) return;
  if (!state.flex.subtitle) {
    state.flex.subtitle = state.snapshot.brandName || 'My Studio';
  }
  state.flex.accent = state.theme;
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
let syncedFlashTimer = null;
async function loadSnapshot(force = false) {
  const reqId = ++snapshotReqSeq;
  const refreshBtn = $('btnRefresh');
  clearTimeout(syncedFlashTimer);
  refreshBtn.classList.remove('btn-synced');
  refreshBtn.disabled = true;
  refreshBtn.textContent = force ? 'SYNCING...' : 'LOADING...';
  const startedMs = performance.now();
  let okRefresh = false;
  let elapsedMs = 0;
  try {
    const snap = await apiJson(force ? '/api/snapshot?refresh=1' : '/api/snapshot');
    elapsedMs = Math.max(1, Math.round(performance.now() - startedMs));
    if (reqId !== snapshotReqSeq) return;
    if (snap.ok) {
      okRefresh = true;
      renderAll(snap);
    } else {
      showToast(snap.error || 'Failed to fetch snapshot.', true);
    }
  } finally {
    if (reqId === snapshotReqSeq) {
      refreshBtn.disabled = false;
      if (force && okRefresh) {
        refreshBtn.textContent = `SYNCED ${elapsedMs}ms`;
        refreshBtn.classList.add('btn-synced');
        syncedFlashTimer = setTimeout(() => {
          refreshBtn.textContent = 'Refresh Live';
          refreshBtn.classList.remove('btn-synced');
        }, 1800);
      } else {
        refreshBtn.textContent = 'Refresh Live';
      }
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

async function loadTechWire(force = false) {
  const btn = $('btnTechWireRefresh');
  if (btn) {
    btn.disabled = true;
    btn.textContent = force ? 'Syncing...' : 'Loading...';
  }
  try {
    const qs = new URLSearchParams({ limit: '35' });
    if (force) qs.set('refresh', '1');
    const res = await apiJson(`/api/tech-wire?${qs.toString()}`);
    if (res.ok) {
      state.techWire = res;
      renderTechWire();
    } else {
      showToast(res.error || 'Could not load BooByte AI Tech Wire.', true);
    }
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = 'Refresh Wire';
    }
  }
}

function renderTechWire() {
  const wire = state.techWire;
  const meta = $('techWireMeta');
  const filtersEl = $('techWireFilters');
  const body = $('techWireBody');
  if (!meta || !filtersEl || !body) return;
  meta.textContent = '';
  filtersEl.textContent = '';
  body.textContent = '';

  const activeCat = state.techWireCategory || 'all';
  const curlBtn = $('btnCopyTechWireCurl');
  if (curlBtn) {
    curlBtn.setAttribute(
      'data-copy-curl',
      activeCat === 'all' ? '/api/tech-wire' : `/api/tech-wire?category=${encodeURIComponent(activeCat)}`
    );
  }

  if (!wire) {
    meta.appendChild(el('span', { class: 'pill mono', text: '[2X DAILY]' }));
    body.appendChild(
      el(
        'div',
        { class: 'empty-state' },
        'BooByte AI Tech Wire ready on demand (zero cold-start phone-home). ',
        el('button', {
          type: 'button',
          class: 'btn btn-sm btn-primary',
          text: 'Load AI Tech Wire',
          onClick: () => loadTechWire(false),
        })
      )
    );
    return;
  }

  const allItems = Array.isArray(wire.items) ? wire.items : [];
  const counts = wire.categoryCounts || {};
  const totalCount = Number.isFinite(Number(counts.all)) ? Number(counts.all) : allItems.length;

  meta.appendChild(el('span', { class: 'pill pill-accent mono', text: `[${fmtInt(totalCount)} SIGNALS]` }));
  meta.appendChild(el('span', { class: 'pill mono', text: '[2X DAILY 06:00/18:00 CST]' }));
  if (wire.cacheStatus) {
    const cacheLabel = wire.offlineFallback
      ? wire.cacheStatus === 'demo_fixture'
        ? 'CACHE:DEMO_FIXTURE'
        : 'CACHE:OFFLINE_FALLBACK'
      : `CACHE:${String(wire.cacheStatus).toUpperCase()}`;
    meta.appendChild(el('span', { class: 'pill mono', text: cacheLabel }));
  }
  if (wire.lastScrapeAt) {
    meta.appendChild(el('span', { class: 'pill mono', text: `SCRAPED ${fmtRelativeTime(wire.lastScrapeAt).toUpperCase()}` }));
  }

  for (const catKey of TECH_WIRE_CATEGORY_ORDER) {
    const catCount =
      catKey === 'all'
        ? totalCount
        : Number.isFinite(Number(counts[catKey]))
          ? Number(counts[catKey])
          : allItems.filter((it) => it.category === catKey).length;
    const isActive = activeCat === catKey;
    filtersEl.appendChild(
      el('button', {
        type: 'button',
        role: 'tab',
        'aria-selected': String(isActive),
        class: `filter-pill${isActive ? ' active' : ''}`,
        text: `${TECH_WIRE_CATEGORY_LABELS[catKey] || catKey} (${fmtInt(catCount)})`,
        onClick: () => {
          state.techWireCategory = catKey;
          renderTechWire();
        },
      })
    );
  }

  const filtered = activeCat === 'all' ? allItems : allItems.filter((it) => it.category === activeCat);
  if (filtered.length === 0) {
    body.appendChild(
      el('div', {
        class: 'empty-state',
        text: wire.offlineFallback
          ? 'Offline with no cached Tech Wire signals for this filter yet. Click Refresh Wire when back online.'
          : 'No Tech Wire signals matched this category filter.',
      })
    );
    return;
  }

  const sortKey = state.techWireSort?.key || 'score';
  const sortDir = state.techWireSort?.dir === 'asc' ? 'asc' : 'desc';
  const getVal = (row, key) => {
    if (key === 'score') return Number(row.score || 0);
    if (key === 'upvoteCount') return Number(row.upvoteCount || 0);
    if (key === 'category') return String(row.category || '').toLowerCase();
    if (key === 'source') return String(row.source || '').toLowerCase();
    return String(row.title || '').toLowerCase();
  };
  const sorted = [...filtered].sort((a, b) => {
    const va = getVal(a, sortKey);
    const vb = getVal(b, sortKey);
    if (typeof va === 'string' && typeof vb === 'string') {
      return sortDir === 'asc' ? va.localeCompare(vb) : vb.localeCompare(va);
    }
    if (va !== vb) {
      return sortDir === 'asc' ? va - vb : vb - va;
    }
    return Number(b.score || 0) - Number(a.score || 0);
  });

  const makeSortableTh = (label, key, extraCls = '') => {
    const isActive = sortKey === key;
    const arrow = isActive ? (sortDir === 'asc' ? '\u25B2' : '\u25BC') : '\u25BC';
    return el(
      'th',
      {
        class: `${extraCls} sortable${isActive ? ' sort-active' : ''}`.trim(),
        title: `Sort by ${label}`,
        onClick: () => {
          if (state.techWireSort.key === key) {
            state.techWireSort.dir = state.techWireSort.dir === 'desc' ? 'asc' : 'desc';
          } else {
            const defaultAsc = key === 'category' || key === 'title' || key === 'source';
            state.techWireSort = { key, dir: defaultAsc ? 'asc' : 'desc' };
          }
          renderTechWire();
        },
      },
      label,
      el('span', { class: 'sort-arrow', text: arrow })
    );
  };

  const thead = el(
    'thead',
    {},
    el(
      'tr',
      {},
      makeSortableTh('Score', 'score', 'num-col'),
      makeSortableTh('\u25B2 Upvotes', 'upvoteCount', 'num-col'),
      makeSortableTh('Category', 'category'),
      makeSortableTh('Headline & Why It Matters', 'title'),
      makeSortableTh('Source', 'source'),
      el('th', { text: 'Actions' })
    )
  );

  const tbody = el('tbody');
  for (const item of sorted) {
    const discussHref = safeHref(item.discussUrl) || 'https://boobyte.com/news';
    const sourceHref = safeHref(item.externalUrl) || discussHref;
    const catPillCls = item.isFeatured || item.category === 'benchmarks' ? 'pill pill-accent mono' : 'pill mono';
    const subParts = [];
    if (item.engagementLabel) subParts.push(item.engagementLabel);
    if (item.publishedAt) subParts.push(fmtRelativeTime(item.publishedAt));

    const tr = el(
      'tr',
      {},
      el('td', { class: 'num-col tech-wire-score', text: fmtInt(item.score) }),
      el(
        'td',
        { class: 'num-col' },
        el('span', { class: 'tech-wire-upvotes', text: `\u25B2 ${fmtInt(item.upvoteCount)}` }),
        item.commentCount > 0
          ? el('span', { class: 'tech-wire-comments-sub', text: `${fmtInt(item.commentCount)} ${item.commentCount === 1 ? 'comment' : 'comments'}` })
          : null
      ),
      el(
        'td',
        {},
        el('span', { class: catPillCls, text: `[${String(item.category || 'devtools').toUpperCase()}]` })
      ),
      el(
        'td',
        {},
        el(
          'div',
          { class: 'tech-wire-headline-row' },
          el('a', {
            class: 'tech-wire-headline',
            href: sourceHref,
            target: '_blank',
            rel: 'noopener noreferrer',
            text: item.title,
          }),
          item.isFeatured ? el('span', { class: 'pill pill-accent mono', text: 'FEATURED' }) : null
        ),
        item.whyItMatters ? el('div', { class: 'tech-wire-why', text: item.whyItMatters }) : null,
        subParts.length > 0 ? el('div', { class: 'showdown-sub', text: subParts.join(' | ') }) : null
      ),
      el(
        'td',
        {},
        el('span', { class: 'tech-wire-source', text: item.source || 'BooByte Tech Wire' })
      ),
      el(
        'td',
        {},
        el(
          'div',
          { class: 'tech-wire-actions' },
          el('a', {
            class: 'micro-btn tech-wire-discuss',
            href: discussHref,
            target: '_blank',
            rel: 'noopener noreferrer',
            title: `Open discussion and upvote on boobyte.com/news (${fmtInt(item.upvoteCount)} upvotes, ${fmtInt(item.commentCount)} comments)`,
            text: '[Discuss / Upvote on boobyte.com/news]',
          }),
          el('a', {
            class: 'micro-btn',
            href: sourceHref,
            target: '_blank',
            rel: 'noopener noreferrer',
            title: sourceHref,
            text: '[Source ->]',
          })
        )
      )
    );
    tbody.appendChild(tr);
  }

  body.appendChild(
    el('div', { class: 'table-wrap' }, el('table', { class: 'data-table tech-wire-table' }, thead, tbody))
  );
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
    await Promise.all([loadDrafts(), loadGrowthTracker(false), loadTechWire(false)]);
    showToast(enabled ? 'Demo Mode active.' : 'Switched back to your live dashboard.');
  }
}

function wireEvents() {
  $('btnCmdPalette')?.addEventListener('click', () => openCommandPalette());
  $('btnTechWire')?.addEventListener('click', () => openTechWireView());
  $('btnTechWireRefresh')?.addEventListener('click', () => loadTechWire(true));
  $('btnClosePalette')?.addEventListener('click', () => closeCommandPalette());
  $('btnShortcuts')?.addEventListener('click', () => openShortcutsModal());
  $('btnCloseShortcuts')?.addEventListener('click', () => closeShortcutsModal());
  $('btnThemeToggle')?.addEventListener('click', () => cycleTheme());
  $('btnDenseToggle')?.addEventListener('click', () => applyDenseMode(!state.denseMode));
  $('btnRefresh').addEventListener('click', () => loadSnapshot(true));
  $('btnFlexCard').addEventListener('click', () => openFlexModal());
  $('btnSettings').addEventListener('click', () => openSettingsModal());
  $('btnDemoToggle').addEventListener('click', () => setDemoMode(!state.demoMode));
  $('btnConnectFromDemo').addEventListener('click', () => openOnboardingModal());

  $('btnCopyMcpConfig')?.addEventListener('click', () => {
    copyClipboardPayload(MCP_CLIENT_CONFIG_SNIPPET, $('btnCopyMcpConfig'), 'Read-only MCP config copied.');
    showPostAhaStarToast('Read-only MCP config copied.');
  });
  $('btnCopyDigestMd')?.addEventListener('click', () => {
    copyMarkdownDigest($('btnCopyDigestMd'));
  });
  for (const btn of document.querySelectorAll('[data-copy-digest]')) {
    btn.addEventListener('click', () => copyMarkdownDigest(btn));
  }
  $('btnSettingsCopyMcpStd')?.addEventListener('click', () => {
    copyClipboardPayload(MCP_CLIENT_CONFIG_SNIPPET, $('btnSettingsCopyMcpStd'), 'Copied standard mcpServers JSON config.');
    if ($('mcpQuickConnectHint')) $('mcpQuickConnectHint').textContent = 'Copied standard mcpServers JSON (Claude Code, Cursor, Antigravity, LM Studio).';
    showPostAhaStarToast('Standard mcpServers JSON copied.');
  });
  $('btnSettingsCopyMcpOpenCode')?.addEventListener('click', () => {
    copyClipboardPayload(OPENCODE_MCP_CONFIG_SNIPPET, $('btnSettingsCopyMcpOpenCode'), 'Copied OpenCode MCP JSON config.');
    if ($('mcpQuickConnectHint')) $('mcpQuickConnectHint').textContent = 'Copied OpenCode ("mcp") JSON snippet for opencode.json.';
    showPostAhaStarToast('OpenCode MCP JSON copied.');
  });
  $('btnSettingsCopyCurl')?.addEventListener('click', () => {
    const cmd = buildCurlCommand('/api/snapshot');
    copyClipboardPayload(cmd, $('btnSettingsCopyCurl'), 'Copied loopback snapshot curl command.');
    if ($('mcpQuickConnectHint')) $('mcpQuickConnectHint').textContent = `Copied: ${cmd}`;
  });

  // 1-Click [Copy curl] & [Copy JSON] micro-actions across panels
  for (const btn of document.querySelectorAll('[data-copy-curl]')) {
    btn.addEventListener('click', () => {
      const ep = btn.getAttribute('data-copy-curl') || '/api/snapshot';
      copyClipboardPayload(buildCurlCommand(ep), btn, `Copied curl command for ${ep}.`);
    });
  }
  for (const btn of document.querySelectorAll('[data-copy-json]')) {
    btn.addEventListener('click', () => {
      const target = btn.getAttribute('data-copy-json') || 'snapshot';
      copyClipboardPayload(buildJsonPayload(target), btn, `Copied ${target} JSON to clipboard.`);
    });
  }

  // Command Palette input filter + arrow/Enter keyboard control
  $('cmdPaletteInput')?.addEventListener('input', (ev) => {
    state.paletteSelectedIdx = 0;
    renderPaletteList(ev.target.value);
  });
  $('cmdPaletteInput')?.addEventListener('keydown', (ev) => {
    const items = state.paletteFiltered || [];
    if (ev.key === 'ArrowDown') {
      ev.preventDefault();
      if (items.length > 0) {
        state.paletteSelectedIdx = (state.paletteSelectedIdx + 1) % items.length;
        renderPaletteList($('cmdPaletteInput').value);
      }
    } else if (ev.key === 'ArrowUp') {
      ev.preventDefault();
      if (items.length > 0) {
        state.paletteSelectedIdx = (state.paletteSelectedIdx - 1 + items.length) % items.length;
        renderPaletteList($('cmdPaletteInput').value);
      }
    } else if (ev.key === 'Enter') {
      ev.preventDefault();
      const chosen = items[state.paletteSelectedIdx];
      if (chosen) {
        closeCommandPalette();
        chosen.run();
      }
    }
  });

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
        await Promise.all([loadSnapshot(true), loadTechWire(false)]);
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
    ['btnSnippetSvg', 'svg'],
  ]) {
    $(btnId)?.addEventListener('click', () => {
      state.flex.snippetMode = mode;
      $('btnSnippetSocial').classList.toggle('active', mode === 'social');
      $('btnSnippetBadge').classList.toggle('active', mode === 'badge');
      $('btnSnippetSvg')?.classList.toggle('active', mode === 'svg');
      renderFlexCanvas();
    });
  }

  $('btnCopySnippet').addEventListener('click', async () => {
    const text = $('flexSnippet').value;
    try {
      await navigator.clipboard.writeText(text);
      const label = state.flex.snippetMode === 'svg'
        ? 'Live README SVG Markdown'
        : state.flex.snippetMode === 'badge'
          ? 'README badge Markdown'
          : 'social share caption';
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

  for (const [btnId, themeId] of [
    ['btnAccentSignalOled', 'signal-oled'],
    ['btnAccentDaylightPaper', 'daylight-paper'],
    ['btnAccentLabIce', 'lab-ice'],
    ['btnAccentSwissMono', 'swiss-mono'],
  ]) {
    $(btnId)?.addEventListener('click', () => {
      state.flex.accent = themeId;
      syncFlexControlInputs();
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
    showPostAhaStarToast('Flex Card PNG exported.');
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
      showPostAhaStarToast('Flex Card PNG copied.');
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
  for (const modalId of ['flexModal', 'settingsModal', 'onboardingModal', 'cmdPaletteModal', 'shortcutsModal']) {
    const modalEl = $(modalId);
    if (!modalEl) continue;
    modalEl.addEventListener('click', (ev) => {
      if (ev.target !== modalEl) return;
      if (modalId === 'onboardingModal') state.onboardingDismissed = true;
      modalEl.classList.add('hidden');
    });
  }

  // Global keyboard shortcuts (Ctrl+K works anywhere; single-key hotkeys pause inside inputs/modals)
  document.addEventListener('keydown', (ev) => {
    if ((ev.ctrlKey || ev.metaKey) && String(ev.key || '').toLowerCase() === 'k') {
      ev.preventDefault();
      if ($('cmdPaletteModal')?.classList.contains('hidden')) {
        openCommandPalette();
      } else {
        closeCommandPalette();
      }
      return;
    }

    if (ev.key === 'Escape') {
      closeCommandPalette();
      closeShortcutsModal();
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

    if (ev.key === '?' || (ev.shiftKey && ev.key === '/')) {
      ev.preventDefault();
      if ($('shortcutsModal')?.classList.contains('hidden')) openShortcutsModal();
      else closeShortcutsModal();
      return;
    }

    const anyModalOpen =
      !$('flexModal').classList.contains('hidden') ||
      !$('settingsModal').classList.contains('hidden') ||
      !$('onboardingModal').classList.contains('hidden') ||
      !$('cmdPaletteModal')?.classList.contains('hidden') ||
      !$('shortcutsModal')?.classList.contains('hidden');
    if (anyModalOpen) return;

    if (ev.key === '/') {
      ev.preventDefault();
      openCommandPalette();
      return;
    }

    const k = String(ev.key || '').toLowerCase();
    if (k === 'r') {
      ev.preventDefault();
      loadSnapshot(true);
    } else if (k === '1') {
      ev.preventDefault();
      jumpToSection('kpiSection');
    } else if (k === '2') {
      ev.preventDefault();
      jumpToSection('showdownPanel');
    } else if (k === '3') {
      ev.preventDefault();
      jumpToSection('releasesPanel');
    } else if (k === '4' || k === 'g') {
      ev.preventDefault();
      jumpToSection('growthPanel');
    } else if (k === '5') {
      ev.preventDefault();
      jumpToSection('inboxPanel');
    } else if (k === 'w') {
      ev.preventDefault();
      openTechWireView();
    } else if (k === 't') {
      ev.preventDefault();
      cycleTheme();
    } else if (k === 'd') {
      ev.preventDefault();
      applyDenseMode(!state.denseMode);
    } else if (k === 'm') {
      ev.preventDefault();
      copyMarkdownDigest($('btnCopyDigestMd'));
    } else if (k === 'c') {
      ev.preventDefault();
      copyClipboardPayload(buildCurlCommand('/api/snapshot'), $('btnCopySnapCurl'), 'Copied snapshot curl command.');
    } else if (k === 'e') {
      ev.preventDefault();
      copyClipboardPayload(buildJsonPayload('snapshot'), $('btnCopySnapJson'), 'Copied snapshot JSON.');
    } else if (k === 'f') {
      ev.preventDefault();
      openFlexModal();
    } else if (k === 'q') {
      ev.preventDefault();
      state.inboxTab = 'drafts';
      if (state.snapshot) updateInboxTabUi(state.snapshot);
      renderDraftQueue();
      jumpToSection('inboxPanel');
    } else if (k === 's') {
      ev.preventDefault();
      openSettingsModal();
    }
  });
}

async function init() {
  try {
    const savedTheme = window.localStorage.getItem(THEME_STORAGE_KEY);
    const prefersLight =
      typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: light)').matches;
    applyTheme(savedTheme || (prefersLight ? 'daylight-paper' : 'signal-oled'), false, false);
    applyDenseMode(window.localStorage.getItem(DENSITY_STORAGE_KEY) === 'dense', false);
  } catch {
    applyTheme('signal-oled', false, false);
    applyDenseMode(false, false);
  }
  wireEvents();
  const cfgRes = await apiJson('/api/config');
  if (cfgRes.ok) {
    state.config = cfgRes.config;
    state.credentials = cfgRes.credentials || {};
    state.dataDir = cfgRes.dataDir || '';
  }
  await Promise.all([loadSnapshot(false), loadDrafts(), loadGrowthTracker(false)]);
  if (state.demoMode || !state.snapshot?.needsOnboarding) {
    await loadTechWire(false);
  } else {
    renderTechWire();
  }
}

init();
