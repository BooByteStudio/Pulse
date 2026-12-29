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

export function inferProductTagFromText(slugOrTitle = '') {
  const s = String(slugOrTitle || '').toLowerCase();
  if (/\bpulse\b/.test(s)) return 'BooByte Pulse';
  if (/\bbeam\b|airpad|mlkit|taxpack|grab-pc-screen/.test(s)) return 'BooByte Beam';
  if (/\bvox\b|whisper/.test(s)) return 'BooByte Vox';
  if (/\bjoat\b|specbench/.test(s)) return 'JOAT';
  if (/\bfirefly\b|govee|mobile-wand/.test(s)) return 'BooByte FireFly';
  if (/\bvibehub\b/.test(s)) return 'VibeHub';
  if (/savings-lab|stop-paying-rent/.test(s)) return 'Savings Lab';
  return 'BooByte';
}

function normalizePackKey(packPath, hookVariant) {
  return `${String(packPath || '').trim().replace(/[\\/]+$/, '').toLowerCase()}::${String(hookVariant || 'A').trim().toUpperCase()}`;
}

function readJsonSafe(filePath) {
  try {
    if (!fs.existsSync(filePath)) return null;
    return JSON.parse(fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    return null;
  }
}

function extractVariantDraftsFromPack(packDir, { includeRendered = false } = {}) {
  const dirName = path.basename(packDir);
  const variantsPath = path.join(packDir, 'captions-variants.json');
  const captionsPath = path.join(packDir, 'captions.json');
  const has16x9 = fs.existsSync(path.join(packDir, 'video-16x9.mp4'));
  const has9x16 = fs.existsSync(path.join(packDir, 'video-9x16.mp4'));
  const hasRenderedVideo = has16x9 || has9x16;

  const variantsJson = readJsonSafe(variantsPath);
  const captionsJson = readJsonSafe(captionsPath);
  if (!variantsJson && !captionsJson) return [];
  if (!includeRendered && !variantsJson && has16x9 && has9x16) {
    // Already-rendered legacy single-caption packs are skipped by default unless includeRendered is set
    return [];
  }

  const defaultStatus = hasRenderedVideo ? 'rendered' : 'scripted';
  const baseSlug = String(variantsJson?.slug || captionsJson?.slug || dirName).trim();
  const baseTags = Array.isArray(captionsJson?.tags) ? captionsJson.tags : [];
  const productTag = inferProductTagFromText(`${baseSlug} ${captionsJson?.title || ''}`);

  if (variantsJson && variantsJson.variants && typeof variantsJson.variants === 'object') {
    const mapKeys = [
      ['hook_a', 'A'],
      ['hook_b', 'B'],
      ['hook_c', 'C'],
    ];
    const out = [];
    for (const [vKey, hookLetter] of mapKeys) {
      const v = variantsJson.variants[vKey];
      if (!v || typeof v !== 'object') continue;
      const ytShortTitle = String(v.youtube_shorts?.title || captionsJson?.short_title || captionsJson?.title || dirName).trim();
      const ytTitle = String(captionsJson?.youtube?.title || captionsJson?.title || ytShortTitle).trim();
      const caption = String(
        v.youtube_shorts?.description ||
        v.instagram_reels?.caption ||
        v.tiktok?.caption ||
        captionsJson?.description ||
        variantsJson.shared_body_script ||
        ''
      ).trim();
      const xText = String(v.x?.text || captionsJson?.x?.text || '').trim();
      const platforms = [];
      if (captionsJson?.youtube || has16x9) platforms.push('youtube');
      if (v.youtube_shorts) platforms.push('youtube_shorts');
      if (v.tiktok) platforms.push('tiktok');
      if (v.instagram_reels) platforms.push('instagram_reels');
      if (v.facebook_page) platforms.push('facebook_page');
      if (v.x) platforms.push('x');

      const hashTags = Array.isArray(v.tiktok?.hashtags)
        ? v.tiktok.hashtags.map((h) => String(h || '').replace(/^#/, '').trim()).filter(Boolean)
        : [];
      const mergedTags = [...new Set([...baseTags, ...hashTags])].slice(0, 16);

      out.push({
        title: ytTitle || ytShortTitle,
        shortTitle: ytShortTitle,
        slug: `${toSlug(baseSlug)}-hook-${hookLetter.toLowerCase()}`,
        productTag,
        platforms: platforms.length > 0 ? platforms : ['youtube_shorts', 'tiktok', 'instagram_reels', 'facebook_page', 'x'],
        hookVariant: hookLetter,
        caption,
        xText,
        tags: mergedTags,
        scheduledFor: '',
        status: defaultStatus,
        packPath: packDir,
      });
    }
    if (out.length > 0) return out;
  }

  if (captionsJson) {
    const title = String(captionsJson.youtube?.title || captionsJson.title || captionsJson.short_title || dirName).trim();
    const shortTitle = String(captionsJson.youtube_shorts?.title || captionsJson.short_title || title).trim();
    const caption = String(
      captionsJson.youtube?.description ||
      captionsJson.description ||
      captionsJson.short_description ||
      captionsJson.tiktok?.caption ||
      ''
    ).trim();
    const xText = String(captionsJson.x?.text || '').trim();
    const platforms = [];
    if (captionsJson.youtube) platforms.push('youtube');
    if (captionsJson.youtube_shorts) platforms.push('youtube_shorts');
    if (captionsJson.tiktok) platforms.push('tiktok');
    if (captionsJson.instagram_reels) platforms.push('instagram_reels');
    if (captionsJson.facebook_page) platforms.push('facebook_page');
    if (captionsJson.x) platforms.push('x');

    return [{
      title,
      shortTitle,
      slug: toSlug(baseSlug),
      productTag,
      platforms: platforms.length > 0 ? platforms : ['youtube', 'youtube_shorts', 'tiktok', 'instagram_reels', 'facebook_page', 'x'],
      hookVariant: 'A',
      caption,
      xText,
      tags: baseTags,
      scheduledFor: '',
      status: defaultStatus,
      packPath: packDir,
    }];
  }

  return [];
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

  function importPublishPacks({ publishDir, includeRendered = false } = {}) {
    const cleanDir = String(publishDir || '').trim();
    if (!cleanDir) {
      const err = new Error('Set a Local Publish Packs Directory in Settings or pass publishDir.');
      err.statusCode = 400;
      throw err;
    }
    const resolvedDir = path.resolve(cleanDir);
    if (!fs.existsSync(resolvedDir) || !fs.statSync(resolvedDir).isDirectory()) {
      const err = new Error(`Publish directory not found: ${resolvedDir}`);
      err.statusCode = 400;
      throw err;
    }

    const all = readAllRaw();
    const existingKeys = new Set(all.map((d) => normalizePackKey(d.packPath, d.hookVariant)));
    const entries = fs.readdirSync(resolvedDir, { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .sort((a, b) => a.name.localeCompare(b.name));

    let packsMatched = 0;
    let skippedCount = 0;
    const importedIds = [];
    const nowIso = new Date().toISOString();

    for (const entry of entries) {
      const packDir = path.join(resolvedDir, entry.name);
      const candidates = extractVariantDraftsFromPack(packDir, { includeRendered: Boolean(includeRendered) });
      if (candidates.length === 0) continue;
      packsMatched += 1;

      for (const cand of candidates) {
        const clean = sanitizeDraftInput(cand);
        const key = normalizePackKey(clean.packPath, clean.hookVariant);
        if (existingKeys.has(key)) {
          skippedCount += 1;
          continue;
        }
        existingKeys.add(key);
        const record = {
          id: `draft-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
          ...clean,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        all.unshift(record);
        importedIds.push(record.id);
      }
    }

    if (importedIds.length > 0) {
      writeAllRaw(all);
    }

    const listed = listDrafts();
    return {
      publishDir: resolvedDir,
      scannedDirs: entries.length,
      packsMatched,
      importedCount: importedIds.length,
      skippedCount,
      totalDrafts: listed.counts.total,
      importedIds,
      counts: listed.counts,
      drafts: listed.drafts,
    };
  }

  return {
    draftsPath,
    listDrafts,
    getDraftById,
    createDraft,
    updateDraft,
    deleteDraft,
    importPublishPacks,
  };
}
