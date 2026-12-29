// Local-first Draft Queue & Cross-Platform Post Scheduler (zero cloud storage, atomic disk writes).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const DRAFT_STATUSES = ['idea', 'scripted', 'filmed', 'rendered', 'scheduled', 'published'];
export const DRAFT_PLATFORMS = ['youtube', 'youtube_shorts', 'tiktok', 'instagram_reels', 'facebook_page', 'x'];
export const DRAFT_HOOK_VARIANTS = ['A', 'B', 'C'];
export const OFFICIAL_BRAND_SLOGAN = "BooByte: programming, apps, tech news, and reviews that's scary good!";
export const DRAFT_LIMITS = {
  xMax: 280,
  ytShortsTitleMax: 100,
  ytTitleMax: 100,
};

const STATUS_SET = new Set(DRAFT_STATUSES);
const PLATFORM_SET = new Set(DRAFT_PLATFORMS);
const HOOK_SET = new Set(DRAFT_HOOK_VARIANTS);
const STATUS_ORDER = {
  scheduled: 0,
  rendered: 1,
  filmed: 2,
  scripted: 3,
  idea: 4,
  published: 5,
};

function cleanStr(val, maxLen = 4000) {
  return String(val ?? '').trim().slice(0, maxLen);
}

function toSlug(str) {
  const s = String(str || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return s || 'boobyte-pack-draft';
}

function writeFileAtomic(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, content, { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmpPath, filePath);
}

export function sanitizeDraftInput(input = {}, existing = null) {
  const src = input && typeof input === 'object' ? input : {};
  const title = cleanStr(src.title !== undefined ? src.title : existing?.title, 160);
  const shortTitle = cleanStr(src.shortTitle !== undefined ? src.shortTitle : existing?.shortTitle, 140);
  const productTag = cleanStr(src.productTag !== undefined ? src.productTag : existing?.productTag, 40) || 'General';
  const rawHook = String(src.hookVariant !== undefined ? src.hookVariant : existing?.hookVariant || 'A').trim().toUpperCase();
  const hookVariant = HOOK_SET.has(rawHook) ? rawHook : 'A';
  const rawStatus = String(src.status !== undefined ? src.status : existing?.status || 'idea').trim().toLowerCase();
  const status = STATUS_SET.has(rawStatus) ? rawStatus : 'idea';

  const rawPlatforms = src.platforms !== undefined ? src.platforms : existing?.platforms;
  const platforms = Array.isArray(rawPlatforms)
    ? [...new Set(rawPlatforms.map((p) => String(p || '').trim().toLowerCase()).filter((p) => PLATFORM_SET.has(p)))]
    : ['youtube', 'youtube_shorts', 'tiktok', 'instagram_reels', 'facebook_page', 'x'];

  const caption = cleanStr(src.caption !== undefined ? src.caption : existing?.caption, 5000);
  const xText = cleanStr(src.xText !== undefined ? src.xText : existing?.xText, 600);
  const rawTags = src.tags !== undefined ? src.tags : existing?.tags;
  const tags = Array.isArray(rawTags)
    ? [...new Set(rawTags.map((t) => cleanStr(t, 40)).filter(Boolean))].slice(0, 20)
    : typeof rawTags === 'string'
      ? [...new Set(rawTags.split(',').map((t) => cleanStr(t, 40)).filter(Boolean))].slice(0, 20)
      : [];

  const rawScheduled = cleanStr(src.scheduledFor !== undefined ? src.scheduledFor : existing?.scheduledFor, 40);
  let scheduledFor = '';
  if (rawScheduled && Number.isFinite(Date.parse(rawScheduled))) {
    scheduledFor = rawScheduled;
  }

  const packPath = cleanStr(src.packPath !== undefined ? src.packPath : existing?.packPath, 260);
  const slug = cleanStr(src.slug !== undefined ? src.slug : existing?.slug, 80) || toSlug(title);

  return {
    title,
    shortTitle,
    slug,
    productTag,
    platforms: platforms.length > 0 ? platforms : ['youtube'],
    hookVariant,
    caption,
    xText,
    tags,
    scheduledFor,
    status,
    packPath,
  };
}

export function lintDraft(draft = {}) {
  const title = String(draft.title || '');
  const shortTitle = String(draft.shortTitle || title);
  const caption = String(draft.caption || '');
  const xEffective = String(draft.xText || caption || title);
  const platforms = Array.isArray(draft.platforms) ? draft.platforms : [];
  const combined = [title, shortTitle, caption, String(draft.xText || '')].join('\n');

  const errors = [];
  const warnings = [];

  if (!title.trim()) {
    errors.push('Title is required.');
  }
  if (/[\u2013\u2014]/.test(combined)) {
    errors.push('Em dash or en dash detected. Replace with a hyphen (-), comma, or colon.');
  }
  if (platforms.includes('x') && xEffective.length > DRAFT_LIMITS.xMax) {
    errors.push(`X post text is ${xEffective.length}/${DRAFT_LIMITS.xMax} characters.`);
  }
  if (platforms.includes('youtube_shorts') && shortTitle.length > DRAFT_LIMITS.ytShortsTitleMax) {
    errors.push(`YouTube Shorts title is ${shortTitle.length}/${DRAFT_LIMITS.ytShortsTitleMax} characters.`);
  }
  if (platforms.includes('youtube') && title.length > DRAFT_LIMITS.ytTitleMax) {
    warnings.push(`YouTube title is ${title.length}/${DRAFT_LIMITS.ytTitleMax} characters.`);
  }
  if ((platforms.includes('youtube') || platforms.includes('youtube_shorts')) && /[<>]/.test(`${title}\n${shortTitle}\n${caption}`)) {
    errors.push('Raw < or > angle brackets fail YouTube Data API v3 validation.');
  }

  const mentionsSlogan = /scary\s+good|boobyte:\s*programming/i.test(combined);
  const hasExactSlogan = combined.includes(OFFICIAL_BRAND_SLOGAN);
  if (mentionsSlogan && !hasExactSlogan) {
    warnings.push(`Brand slogan mismatch. Exact verbatim slogan: "${OFFICIAL_BRAND_SLOGAN}"`);
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    hasExactSlogan,
    counts: {
      titleLen: title.length,
      shortTitleLen: shortTitle.length,
      xLen: xEffective.length,
      captionLen: caption.length,
      xRemaining: DRAFT_LIMITS.xMax - xEffective.length,
      shortsRemaining: DRAFT_LIMITS.ytShortsTitleMax - shortTitle.length,
    },
  };
}

function fitCompactText(text, maxLen) {
  const s = String(text || '').replace(/\s+/g, ' ').trim();
  if (s.length <= maxLen) return s;
  return `${s.slice(0, Math.max(1, maxLen - 3)).trim()}...`;
}

export function exportDraftAsReadyPack(draft = {}) {
  const title = String(draft.title || 'Untitled Launch Video').trim();
  const shortTitle = fitCompactText(String(draft.shortTitle || title).trim(), DRAFT_LIMITS.ytShortsTitleMax);
  const caption = String(draft.caption || title).trim();
  const xSource = String(draft.xText || caption || title).trim();
  const xSafe = fitCompactText(xSource, DRAFT_LIMITS.xMax);
  const rawTags = Array.isArray(draft.tags) && draft.tags.length > 0
    ? draft.tags
    : ['BooByte', draft.productTag || 'IndieDev', 'OpenSource', 'LocalFirst'].filter(Boolean);
  const hashtags = rawTags.slice(0, 8).map((t) => {
    const clean = String(t).replace(/[^a-zA-Z0-9]/g, '');
    return clean ? `#${clean}` : '';
  }).filter(Boolean);

  return {
    slug: toSlug(draft.slug || title),
    title,
    short_title: shortTitle,
    description: caption,
    short_description: fitCompactText(caption, 480),
    tags: rawTags,
    youtube: {
      title,
      description: caption,
      tags: rawTags,
      categoryId: '28',
    },
    youtube_shorts: {
      title: shortTitle,
      description: fitCompactText(caption, 480),
    },
    tiktok: {
      caption: fitCompactText(caption, 2000),
      hashtags,
    },
    instagram_reels: {
      caption: fitCompactText(caption, 2000),
      hashtags,
    },
    facebook_page: {
      title,
      message: fitCompactText(caption, 2000),
    },
    x: {
      text: xSafe,
    },
  };
}

export function sortDrafts(drafts = []) {
  return [...drafts].sort((a, b) => {
    const sa = STATUS_ORDER[a.status] ?? 9;
    const sb = STATUS_ORDER[b.status] ?? 9;
    if (sa !== sb) return sa - sb;
    const ta = a.scheduledFor ? Date.parse(a.scheduledFor) : Number.MAX_SAFE_INTEGER;
    const tb = b.scheduledFor ? Date.parse(b.scheduledFor) : Number.MAX_SAFE_INTEGER;
    if (ta !== tb) return ta - tb;
    return Date.parse(b.updatedAt || 0) - Date.parse(a.updatedAt || 0);
  });
}

export function summarizeDraftCounts(drafts = []) {
  const byStatus = {};
  for (const st of DRAFT_STATUSES) byStatus[st] = 0;
  let scheduledUpcoming = 0;
  const nowMs = Date.now();
  for (const d of drafts) {
    if (byStatus[d.status] !== undefined) byStatus[d.status] += 1;
    if (d.status === 'scheduled' && d.scheduledFor && Date.parse(d.scheduledFor) >= nowMs) {
      scheduledUpcoming += 1;
    }
  }
  return {
    total: drafts.length,
    scheduledUpcoming,
    byStatus,
  };
}

export function buildDemoDrafts() {
  const inHours = (h) => new Date(Date.now() + h * 3600 * 1000).toISOString().slice(0, 16);
  const raw = [
    {
      id: 'demo-draft-1',
      title: 'Diffing 4GB SQLite Databases in 180ms (No Temp Tables)',
      shortTitle: 'Diffing 4GB SQLite Files in 180ms #Shorts',
      slug: 'sqlite-diff-4gb-benchmark',
      productTag: 'sqlite-diff',
      platforms: ['youtube', 'youtube_shorts', 'tiktok', 'instagram_reels', 'facebook_page', 'x'],
      hookVariant: 'A',
      caption: 'Comparing two 4GB production SQLite files in 180ms using page-level hashing with zero temp tables.\n\nTry the CLI locally: npx sqlite-diff --demo\nZero cloud accounts, open source, runs strictly on localhost.',
      xText: 'Comparing two 4GB SQLite files in 180ms with zero temp tables. Page-level hashing, 0 dependencies, runs locally: https://github.com/northwind-tools #OpenSource #SQLite',
      tags: ['SQLite', 'OpenSource', 'DeveloperTools', 'LocalFirst', 'CLI'],
      scheduledFor: inHours(18),
      status: 'scheduled',
      packPath: 'Publish\\demo-01-sqlite-diff',
      createdAt: new Date(Date.now() - 24 * 3600 * 1000).toISOString(),
      updatedAt: new Date(Date.now() - 2 * 3600 * 1000).toISOString(),
    },
    {
      id: 'demo-draft-2',
      title: 'Zero-Config LAN File Drop Over TLS Without Cloud Limits',
      shortTitle: 'Send 10GB Over LAN Without Cloud Limits #Shorts',
      slug: 'lan-drop-tls-demo',
      productTag: 'lan-drop',
      platforms: ['youtube_shorts', 'tiktok', 'instagram_reels', 'x'],
      hookVariant: 'B',
      caption: 'Stop uploading 10GB test videos to cloud drives just to move them from your phone to your PC. QR-paired LAN transfer over SHA-256 pinned TLS at full Wi-Fi 6E speed.',
      xText: 'Moved a 10GB capture from phone to PC in 14 seconds over pinned LAN TLS. Zero cloud storage, zero file limits. #IndieDev #LocalFirst',
      tags: ['LAN', 'SelfHosted', 'IndieDev', 'Productivity'],
      scheduledFor: inHours(42),
      status: 'rendered',
      packPath: 'Publish\\demo-02-lan-drop',
      createdAt: new Date(Date.now() - 48 * 3600 * 1000).toISOString(),
      updatedAt: new Date(Date.now() - 6 * 3600 * 1000).toISOString(),
    },
    {
      id: 'demo-draft-3',
      title: 'How We Filtered Bot Scanners Out of GitHub Release Stats',
      shortTitle: 'Why Raw GitHub Download Counts Lie #Shorts',
      slug: 'github-human-installs-breakdown',
      productTag: 'BooByte Pulse',
      platforms: ['youtube', 'x'],
      hookVariant: 'C',
      caption: 'Raw GitHub release download counts include checksums, manifests, and automated mirror crawlers. Here is how installer-only Est. Human Installs gives indie devs honest launch numbers.\n\nBooByte: programming, apps, tech news, and reviews that\'s scary good!',
      xText: 'Raw GitHub download counts include SHA256SUMS.txt and mirror scanners. Separating installer binaries gives indie devs real numbers: https://boobyte.com/pulse',
      tags: ['BooByte', 'BooBytePulse', 'GitHub', 'Analytics'],
      scheduledFor: '',
      status: 'scripted',
      packPath: '',
      createdAt: new Date(Date.now() - 72 * 3600 * 1000).toISOString(),
      updatedAt: new Date(Date.now() - 12 * 3600 * 1000).toISOString(),
    },
  ];
  const enriched = sortDrafts(raw).map((d) => ({ ...d, lint: lintDraft(d) }));
  return {
    drafts: enriched,
    counts: summarizeDraftCounts(enriched),
  };
}

export function createDraftStore(draftsPath) {
  function readAllRaw() {
    try {
      if (!draftsPath || !fs.existsSync(draftsPath)) return [];
      const parsed = JSON.parse(fs.readFileSync(draftsPath, 'utf8').replace(/^\uFEFF/, ''));
      const list = Array.isArray(parsed?.drafts) ? parsed.drafts : Array.isArray(parsed) ? parsed : [];
      return list.filter((d) => d && typeof d === 'object' && typeof d.id === 'string' && d.id.trim());
    } catch {
      return [];
    }
  }

  function writeAllRaw(list) {
    const payload = {
      schemaVersion: 1,
      updatedAt: new Date().toISOString(),
      drafts: list.slice(0, 200),
    };
    writeFileAtomic(draftsPath, JSON.stringify(payload, null, 2) + '\n');
  }

  function listDrafts() {
    const sorted = sortDrafts(readAllRaw()).map((d) => ({ ...d, lint: lintDraft(d) }));
    return {
      drafts: sorted,
      counts: summarizeDraftCounts(sorted),
    };
  }

  function getDraftById(id) {
    const target = String(id || '').trim();
    if (!target) return null;
    const found = readAllRaw().find((d) => d.id === target);
    return found ? { ...found, lint: lintDraft(found) } : null;
  }

  function createDraft(input = {}) {
    const clean = sanitizeDraftInput(input);
    if (!clean.title) {
      const err = new Error('Draft title is required.');
      err.statusCode = 400;
      throw err;
    }
    const nowIso = new Date().toISOString();
    const record = {
      id: `draft-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      ...clean,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    const all = readAllRaw();
    all.unshift(record);
    writeAllRaw(all);
    const lint = lintDraft(record);
    return { draft: { ...record, lint }, lint };
  }

  function updateDraft(id, patch = {}) {
    const target = String(id || '').trim();
    const all = readAllRaw();
    const idx = all.findIndex((d) => d.id === target);
    if (idx === -1) {
      const err = new Error('Draft not found.');
      err.statusCode = 404;
      throw err;
    }
    const existing = all[idx];
    const clean = sanitizeDraftInput(patch, existing);
    if (!clean.title) {
      const err = new Error('Draft title is required.');
      err.statusCode = 400;
      throw err;
    }
    const updated = {
      ...existing,
      ...clean,
      id: existing.id,
      createdAt: existing.createdAt,
      updatedAt: new Date().toISOString(),
    };
    all[idx] = updated;
    writeAllRaw(all);
    const lint = lintDraft(updated);
    return { draft: { ...updated, lint }, lint };
  }

  function deleteDraft(id) {
    const target = String(id || '').trim();
    const all = readAllRaw();
    const next = all.filter((d) => d.id !== target);
    if (next.length === all.length) {
      const err = new Error('Draft not found.');
      err.statusCode = 404;
      throw err;
    }
    writeAllRaw(next);
    return { deleted: true, id: target };
  }

  return {
    draftsPath,
    listDrafts,
    getDraftById,
    createDraft,
    updateDraft,
    deleteDraft,
  };
}
