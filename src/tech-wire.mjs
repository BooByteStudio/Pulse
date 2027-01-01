// Zero-dependency BooByte AI Tech Wire client with 15-minute memory + disk fallback cache,
// X-BooByte-QA header isolation, dash/PII/OTP sanitization, and offline --demo benchmark fixture.
import fs from 'node:fs';
import path from 'node:path';
import { httpRequest, safeNum, safeUrl } from './http-client.mjs';
import { decodeCommonHtmlEntities, redactOtpCodes, stripInvisibleChars } from './providers/gmail.mjs';

export const TECH_WIRE_VERSION = '1.1.1';
export const TECH_WIRE_API_URL = 'https://boobyte.com/api/v1/news?limit=35';
export const TECH_WIRE_USER_AGENT = `BooByte-Pulse/${TECH_WIRE_VERSION} (+https://boobyte.com/pulse)`;
export const TECH_WIRE_TIMEOUT_MS = 8000;
export const TECH_WIRE_CACHE_TTL_MS = 15 * 60 * 1000;

export const TECH_WIRE_CATEGORIES = Object.freeze([
  'benchmarks',
  'coding-agents',
  'local-ai',
  'models',
  'hardware',
  'devtools',
]);

const CATEGORY_SET = new Set(TECH_WIRE_CATEGORIES);
const EMAIL_PII_RE = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const INLINE_SECRET_PATTERNS = [
  /\bgh[pousr]_[A-Za-z0-9_]{16,}\b/g,
  /\bgithub_pat_[A-Za-z0-9_]{16,}\b/g,
  /\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}\b/g,
  /\bsk-(?:proj-|ant-)?[A-Za-z0-9_-]{20,}\b/g,
  /\bAIza[A-Za-z0-9_-]{24,}\b/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\bnpm_[A-Za-z0-9]{20,}\b/g,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g,
];

export function sanitizeTechWireDashes(raw) {
  let out = String(raw ?? '');
  if (!out) return '';
  out = out
    .replace(/&(?:mdash|ndash|#8212|#8211|#x2014|#x2013);/gi, '-')
    .replace(/(?<=\d)[\u2012\u2013\u2014\u2015](?=\d)/g, '-')
    .replace(/\s*[\u2012\u2013\u2014\u2015]+\s*/g, ' - ')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
  return out;
}

export function sanitizeTechWireText(raw, maxLen = 420) {
  if (raw === null || raw === undefined) return '';
  let out = stripInvisibleChars(decodeCommonHtmlEntities(String(raw), 2));
  out = sanitizeTechWireDashes(out);
  out = out.replace(EMAIL_PII_RE, '[redacted]');
  out = redactOtpCodes(out);
  for (const re of INLINE_SECRET_PATTERNS) {
    out = out.replace(re, '[REDACTED-SECRET]');
  }
  return out.trim().slice(0, maxLen);
}

export function normalizeTechWireCategory(raw) {
  const s = String(raw ?? '').trim().toLowerCase();
  if (!s || s === 'all') return 'all';
  return CATEGORY_SET.has(s) ? s : null;
}

export function clampTechWireLimit(raw, fallback = 35) {
  if (raw === undefined || raw === null || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(1, Math.min(45, Math.floor(n)));
}

function cleanSlug(raw) {
  return String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120);
}

function resolveDiscussUrl(raw, slug) {
  const candidate = String(raw?.discussUrl || raw?.discussionUrl || '').trim();
  if (candidate) {
    if ( candidate.startsWith('/') && !candidate.startsWith('//') ) {
      return `https://boobyte.com${candidate}`;
    }
    const cleanAbs = safeUrl(candidate);
    if (cleanAbs) return cleanAbs;
  }
  const internal = String(raw?.internalUrl || '').trim();
  if (internal && internal.startsWith('/') && !internal.startsWith('//')) {
    return `https://boobyte.com${internal}`;
  }
  if (slug) {
    return `https://boobyte.com/news#${encodeURIComponent(slug)}`;
  }
  return 'https://boobyte.com/news';
}

export function normalizeTechWireItem(raw, idx = 0) {
  if (!raw || typeof raw !== 'object') return null;
  const title = sanitizeTechWireText(raw.title, 280);
  if (!title) return null;

  const slug = cleanSlug(raw.slug) || cleanSlug(title).slice(0, 64) || `signal-${idx + 1}`;
  const rawCat = String(raw.category || '').trim().toLowerCase();
  const category = CATEGORY_SET.has(rawCat) ? rawCat : 'devtools';
  const discussUrl = resolveDiscussUrl(raw, slug);
  const externalUrl = safeUrl(raw.externalUrl) || discussUrl;
  const summary = sanitizeTechWireText(raw.summary, 460);
  const whyItMatters = sanitizeTechWireText(raw.whyItMatters || raw.summary, 360);
  const source = sanitizeTechWireText(raw.source || 'BooByte Tech Wire', 120) || 'BooByte Tech Wire';
  const sourceType = cleanSlug(raw.sourceType || 'dispatch');
  const score = Math.max(0, Math.round(safeNum(raw.score)));
  const upvoteCount = Math.max(0, Math.round(safeNum(raw.upvoteCount ?? raw.upvotes ?? 0)));
  const commentCount = Math.max(
    0,
    Math.round(
      safeNum(
        raw.commentCount ??
          raw.commentsCount ??
          (typeof raw.comments === 'number' ? raw.comments : 0)
      )
    )
  );
  const engagementLabel = sanitizeTechWireText(raw.engagementLabel, 160);
  const tags = Array.isArray(raw.tags)
    ? raw.tags
        .map((t) => cleanSlug(t))
        .filter(Boolean)
        .slice(0, 8)
    : [];
  const publishedAt = String(raw.publishedAt || raw.firstSeenAt || '').trim().slice(0, 40);

  return {
    slug,
    title,
    category,
    source,
    sourceType,
    score,
    upvoteCount,
    commentCount,
    discussUrl,
    externalUrl,
    whyItMatters,
    summary,
    engagementLabel,
    tags,
    isFeatured: Boolean(raw.isFeatured),
    publishedAt,
  };
}

export function buildDemoTechWireFixture() {
  const rawItems = [
    {
      slug: 'coding-harness-leaderboard-148k-trials',
      title: "29 Coding Harnesses, 148,003 Trials & 1.57T Tokens: Open Harness Leaderboard (v0.1.27)",
      category: 'benchmarks',
      source: 'BooByte Deep Teardown | HF harness-hub',
      sourceType: 'boobyte_dispatch',
      score: 165,
      upvoteCount: 42,
      commentCount: 11,
      discussUrl: 'https://boobyte.com/news/coding-harness-leaderboard-148k-trials',
      externalUrl: 'https://huggingface.co/spaces/harness-hub/harness-leaderboard',
      whyItMatters:
        'Proves your coding harness matters as much as model weights: hidden temperature=0.2 overrides, 272k context clamps, and 10 KB stdout truncation silently tank open models.',
      summary:
        'Across 148,003 isolated sandbox trials (Terminal-Bench 2.1 + DeepSWE v1.1), identical model weights swing 39.8 accuracy points and 11.7x cost depending on harness defaults.',
      engagementLabel: '148,003 trials | 1.57T tok | 29 harnesses',
      tags: ['benchmark', 'coding-agents', 'opencode', 'claude-code'],
      isFeatured: true,
      publishedAt: '2027-01-01T12:00:00.000Z',
    },
    {
      slug: 'nvidia-gpu-p2-state-local-ai-fix',
      title: 'NVIDIA CUDA Force P2 / P3 Clamping Cuts GDDR7 Clocks by 50.0% During Ollama & llama.cpp',
      category: 'hardware',
      source: 'BooByte Hardware Lab',
      sourceType: 'boobyte_dispatch',
      score: 148,
      upvoteCount: 37,
      commentCount: 9,
      discussUrl: 'https://boobyte.com/guides/nvidia-gpu-p2-state-local-ai-fix',
      externalUrl: 'https://boobyte.com/guides/nvidia-gpu-p2-state-local-ai-fix',
      whyItMatters:
        'Single-user LLM token generation is strictly memory-bandwidth bound: disabling CUDA Force P2 State unlocks full P0 GDDR7 clocks while preserving P8 desktop idle.',
      summary:
        'Dual-GPU nvidia-smi telemetry caught RTX 5060 Ti 16 GB clamped at 7,001 / 14,001 MHz (50.0% bandwidth) during CUDA compute until Force P2 State was disabled.',
      engagementLabel: 'RTX 5090 + 5060 Ti | 48 GB GDDR7 | 30s Fix',
      tags: ['gpu-hardware', 'local-ai', 'nvidia', 'ollama'],
      isFeatured: true,
      publishedAt: '2027-01-01T08:00:00.000Z',
    },
    {
      slug: 'audit-local-mcp-servers-secret-leaks',
      title: '64 Live Red-Team Probes for Local MCP Servers: Catching Zero-Width OTPs, CLI --token= Leaks & DNS Rebinding',
      category: 'coding-agents',
      source: 'BooByte Security Lab',
      sourceType: 'boobyte_dispatch',
      score: 141,
      upvoteCount: 31,
      commentCount: 7,
      discussUrl: 'https://boobyte.com/guides/audit-local-mcp-servers-secret-leaks',
      externalUrl: 'https://boobyte.com/guides/audit-local-mcp-servers-secret-leaks',
      whyItMatters:
        'Prevents local coding agents and stdio MCP servers from leaking API keys, 2FA codes, or private repo state via stdout pollution or localhost DNS rebinding.',
      summary:
        'Open-source boobyte-mcp-audit runs 64 deterministic red-team probes against local MCP servers with zero bytes uploaded.',
      engagementLabel: '64 probes | A+ to F | 0 bytes uploaded',
      tags: ['coding-agents', 'mcp', 'security'],
      isFeatured: true,
      publishedAt: '2027-01-01T06:00:00.000Z',
    },
    {
      slug: 'hfs-openevals-local-llm-leaderboard',
      title: 'Local LLM Leaderboard (OpenEvals/local-llm-leaderboard): Quantized GGUF & EXL2 Agentic Eval Matrix',
      category: 'local-ai',
      source: 'Hugging Face Spaces',
      sourceType: 'huggingface_space',
      score: 136,
      upvoteCount: 24,
      commentCount: 5,
      discussUrl: 'https://boobyte.com/news#hfs-openevals-local-llm-leaderboard',
      externalUrl: 'https://huggingface.co/spaces/OpenEvals/local-llm-leaderboard',
      whyItMatters:
        'Compares 4-bit to 8-bit quantization perplexity and tool-call pass rates so workstation builders pick the right VRAM-to-accuracy sweet spot.',
      summary: 'Reproducible local quantization benchmarks across agentic coding and tool-use suites.',
      engagementLabel: '1,754 likes | GGUF + EXL2 matrix',
      tags: ['local-ai', 'benchmark', 'quantization'],
      isFeatured: false,
      publishedAt: '2027-01-01T05:30:00.000Z',
    },
    {
      slug: 'moe-vs-dense-128k-kv-cache-scaling',
      title: 'Dense vs MoE Long-Context KV-Cache Scaling at 128k Tokens on Single-Workstation GPUs',
      category: 'models',
      source: 'BooByte Benchmarks',
      sourceType: 'boobyte_dispatch',
      score: 129,
      upvoteCount: 19,
      commentCount: 4,
      discussUrl: 'https://boobyte.com/news#moe-vs-dense-128k-kv-cache-scaling',
      externalUrl: 'https://boobyte.com/news',
      whyItMatters:
        'Tracks active parameter memory bandwidth vs Q8_0 KV-cache growth across 32k to 128k context windows for multi-file repo refactoring.',
      summary: 'Measured prompt-eval and token-generation curves across 32k, 64k, and 128k context windows.',
      engagementLabel: '32k-128k ctx | Q8_0 KV-cache',
      tags: ['models', 'kv-cache', 'long-context'],
      isFeatured: false,
      publishedAt: '2026-12-31T18:00:00.000Z',
    },
    {
      slug: 'zero-dep-stdio-mcp-sub-5ms-cold-boot',
      title: 'Zero-Dependency Stdio JSON-RPC 2.0 MCP Pattern: Sub-5ms Cold Boot Without Supply-Chain Bloat',
      category: 'devtools',
      source: 'BooByte Engineering',
      sourceType: 'boobyte_dispatch',
      score: 122,
      upvoteCount: 16,
      commentCount: 3,
      discussUrl: 'https://boobyte.com/mcp',
      externalUrl: 'https://github.com/BooByteStudio/Pulse',
      whyItMatters:
        'Eliminates transitive npm supply-chain exposure and cuts stdio MCP server startup latency below 5ms on Node.js 20+.',
      summary: 'Reference zero-dependency Node.js stdio JSON-RPC 2.0 framing with default-deny URL and OTP scrubbing.',
      engagementLabel: '0 runtime deps | <5ms cold start',
      tags: ['devtools', 'mcp', 'nodejs'],
      isFeatured: false,
      publishedAt: '2026-12-31T12:00:00.000Z',
    },
  ];
  return rawItems.map((it, idx) => normalizeTechWireItem(it, idx)).filter(Boolean);
}

function buildCategoryCounts(items) {
  const counts = { all: items.length };
  for (const cat of TECH_WIRE_CATEGORIES) {
    counts[cat] = 0;
  }
  for (const it of items) {
    if (it && counts[it.category] !== undefined) {
      counts[it.category] += 1;
    }
  }
  return counts;
}

function readDiskCache(cacheFilePath) {
  try {
    if (!cacheFilePath || !fs.existsSync(cacheFilePath)) return null;
    const raw = JSON.parse(fs.readFileSync(cacheFilePath, 'utf8').replace(/^\uFEFF/, ''));
    if (!raw || !Array.isArray(raw.items) || raw.items.length === 0) return null;
    const items = raw.items.map((it, idx) => normalizeTechWireItem(it, idx)).filter(Boolean);
    if (items.length === 0) return null;
    return {
      savedAtMs: safeNum(raw.savedAtMs),
      cadence: sanitizeTechWireText(raw.cadence || 'twice_daily_0600_1800_cst', 80),
      lastScrapeAt: String(raw.lastScrapeAt || '').slice(0, 40),
      checkedAt: String(raw.checkedAt || '').slice(0, 40),
      items,
    };
  } catch {
    return null;
  }
}

function writeDiskCache(cacheFilePath, entry) {
  if (!cacheFilePath || !entry || !Array.isArray(entry.items)) return;
  try {
    fs.mkdirSync(path.dirname(cacheFilePath), { recursive: true });
    const tmpPath = `${cacheFilePath}.${process.pid}.tmp`;
    fs.writeFileSync(
      tmpPath,
      JSON.stringify(
        {
          schemaVersion: 1,
          savedAtMs: entry.savedAtMs,
          cadence: entry.cadence,
          lastScrapeAt: entry.lastScrapeAt,
          checkedAt: entry.checkedAt,
          items: entry.items,
        },
        null,
        2
      ) + '\n',
      'utf8'
    );
    fs.renameSync(tmpPath, cacheFilePath);
  } catch {
    // Non-fatal offline/read-only disk fallback
  }
}

function formatResponse(entry, { category = 'all', limit = 35, demoMode = false, cacheStatus = 'live', stale = false, offlineFallback = false, error = '' } = {}) {
  const allItems = Array.isArray(entry?.items) ? entry.items : [];
  const categoryCounts = buildCategoryCounts(allItems);
  const filtered = category === 'all' ? allItems : allItems.filter((it) => it.category === category);
  const sliced = filtered.slice(0, limit);

  return {
    ok: true,
    piiFree: true,
    demoMode: Boolean(demoMode),
    sourceUrl: 'https://boobyte.com/news',
    cadence: entry?.cadence || 'twice_daily_0600_1800_cst',
    lastScrapeAt: entry?.lastScrapeAt || entry?.checkedAt || '',
    checkedAt: entry?.checkedAt || new Date().toISOString(),
    cacheStatus,
    cacheTtlMs: TECH_WIRE_CACHE_TTL_MS,
    stale: Boolean(stale),
    offlineFallback: Boolean(offlineFallback),
    ...(error ? { warning: sanitizeTechWireText(error, 200) } : {}),
    category,
    categories: TECH_WIRE_CATEGORIES,
    limit,
    totalAvailable: allItems.length,
    matchedCount: filtered.length,
    count: sliced.length,
    categoryCounts,
    items: sliced,
  };
}

export function createTechWireStore(cacheFilePath = null, { ttlMs = TECH_WIRE_CACHE_TTL_MS } = {}) {
  let memoryEntry = readDiskCache(cacheFilePath);
  let inflightPromise = null;

  async function fetchUpstream(http) {
    if (inflightPromise) return inflightPromise;
    inflightPromise = (async () => {
      const res = await http(TECH_WIRE_API_URL, {
        method: 'GET',
        headers: {
          'User-Agent': TECH_WIRE_USER_AGENT,
          'X-BooByte-QA': '1',
          Accept: 'application/json',
        },
        timeoutMs: TECH_WIRE_TIMEOUT_MS,
      });
      if (!res?.ok || !res.json || res.json.ok === false) {
        throw new Error(`Tech Wire upstream HTTP ${res?.status || 0}`);
      }
      const rawList = [
        ...(Array.isArray(res.json.items) ? res.json.items : []),
        ...(Array.isArray(res.json.featured) ? res.json.featured : []),
      ];
      const seenSlugs = new Set();
      const normalized = [];
      for (let i = 0; i < rawList.length; i += 1) {
        const item = normalizeTechWireItem(rawList[i], i);
        if (!item || seenSlugs.has(item.slug)) continue;
        seenSlugs.add(item.slug);
        normalized.push(item);
      }
      normalized.sort((a, b) => b.score - a.score || b.upvoteCount - a.upvoteCount);

      const nextEntry = {
        savedAtMs: Date.now(),
        cadence: sanitizeTechWireText(res.json.cadence || 'twice_daily_0600_1800_cst', 80),
        lastScrapeAt: String(res.json.lastScrapeAt || new Date().toISOString()).slice(0, 40),
        checkedAt: new Date().toISOString(),
        items: normalized,
      };
      memoryEntry = nextEntry;
      writeDiskCache(cacheFilePath, nextEntry);
      return nextEntry;
    })().finally(() => {
      inflightPromise = null;
    });
    return inflightPromise;
  }

  async function collect({
    category: rawCategory = 'all',
    limit: rawLimit = 35,
    force = false,
    demoMode = false,
    http = httpRequest,
  } = {}) {
    const category = normalizeTechWireCategory(rawCategory);
    if (!category) {
      const err = new Error(
        `Invalid category. Expected one of: all, ${TECH_WIRE_CATEGORIES.join(', ')}.`
      );
      err.statusCode = 400;
      throw err;
    }
    const limit = clampTechWireLimit(rawLimit, 35);

    if (!memoryEntry) {
      memoryEntry = readDiskCache(cacheFilePath);
    }

    const now = Date.now();
    if (!force && memoryEntry && memoryEntry.items.length > 0 && now - memoryEntry.savedAtMs < ttlMs) {
      return formatResponse(memoryEntry, {
        category,
        limit,
        demoMode,
        cacheStatus: 'hit',
        stale: false,
        offlineFallback: false,
      });
    }

    try {
      const fresh = await fetchUpstream(http);
      return formatResponse(fresh, {
        category,
        limit,
        demoMode,
        cacheStatus: 'live',
        stale: false,
        offlineFallback: false,
      });
    } catch (err) {
      const fallbackEntry = memoryEntry || readDiskCache(cacheFilePath);
      if (fallbackEntry && fallbackEntry.items.length > 0) {
        memoryEntry = fallbackEntry;
        return formatResponse(fallbackEntry, {
          category,
          limit,
          demoMode,
          cacheStatus: 'stale_fallback',
          stale: true,
          offlineFallback: true,
          error: err?.message || 'Serving cached Tech Wire snapshot while offline.',
        });
      }

      if (demoMode) {
        const fixtureItems = buildDemoTechWireFixture();
        const demoEntry = {
          savedAtMs: now,
          cadence: 'twice_daily_0600_1800_cst',
          lastScrapeAt: '2027-01-01T12:00:00.000Z',
          checkedAt: new Date().toISOString(),
          items: fixtureItems,
        };
        return formatResponse(demoEntry, {
          category,
          limit,
          demoMode: true,
          cacheStatus: 'demo_fixture',
          stale: false,
          offlineFallback: true,
        });
      }

      return formatResponse(
        {
          savedAtMs: 0,
          cadence: 'twice_daily_0600_1800_cst',
          lastScrapeAt: '',
          checkedAt: new Date().toISOString(),
          items: [],
        },
        {
          category,
          limit,
          demoMode: false,
          cacheStatus: 'offline_empty',
          stale: false,
          offlineFallback: true,
          error: err?.message || 'Tech Wire temporarily unreachable while offline.',
        }
      );
    }
  }

  return { collect };
}
