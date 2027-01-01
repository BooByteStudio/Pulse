// Cross-platform config store and local credential vault (AES-256-GCM + Windows DPAPI key wrapping).
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';

export const CREDENTIAL_KEYS = [
  'GITHUB_TOKEN',
  'YOUTUBE_DATA_API_KEY',
  'GOOGLE_OAUTH_CLIENT_ID',
  'GOOGLE_OAUTH_CLIENT_SECRET',
  'YOUTUBE_OAUTH_REFRESH_TOKEN',
  'YOUTUBE_OAUTH_ACCESS_TOKEN',
  'GMAIL_OAUTH_CLIENT_ID',
  'GMAIL_OAUTH_CLIENT_SECRET',
  'GMAIL_OAUTH_REFRESH_TOKEN',
  'GMAIL_OAUTH_ACCESS_TOKEN',
  'META_PAGE_ACCESS_TOKEN',
  'TIKTOK_CLIENT_KEY',
  'TIKTOK_CLIENT_SECRET',
  'TIKTOK_REFRESH_TOKEN',
  'TIKTOK_ACCESS_TOKEN',
  'X_CLIENT_ID',
  'X_CLIENT_SECRET',
  'X_OAUTH2_ACCESS_TOKEN',
  'X_OAUTH2_REFRESH_TOKEN',
];

const CREDENTIAL_KEY_SET = new Set(CREDENTIAL_KEYS);

export function resolveDefaultDataDir() {
  if (process.env.BOOBYTE_PULSE_DATA_DIR && process.env.BOOBYTE_PULSE_DATA_DIR.trim()) {
    return path.resolve(process.env.BOOBYTE_PULSE_DATA_DIR.trim());
  }
  if (process.platform === 'win32') {
    const base = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    return path.join(base, 'BooBytePulse');
  }
  if (process.platform === 'darwin') {
    return path.join(os.homedir(), 'Library', 'Application Support', 'BooBytePulse');
  }
  const xdg = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config');
  return path.join(xdg, 'boobyte-pulse');
}

export function createDefaultConfig() {
  return {
    schemaVersion: 1,
    brandName: 'My Studio',
    brandTagline: 'Local-first release & channel stats',
    github: {
      owner: '',
      repos: [],
      prRepos: [],
      crawlerHitsPerAsset: 3,
    },
    packages: {
      npm: [],
      pypi: [],
      docker: [],
    },
    youtube: {
      channelInput: '',
      channelId: '',
      handle: '',
    },
    meta: {
      fbPageId: '',
      igUserId: '',
      igHandle: '',
      fbPageUrl: '',
    },
    tiktok: {
      handle: '',
    },
    x: {
      handle: '',
    },
    funnel: {
      url: '',
      label: 'Store & Funnel',
    },
    oauth: {
      brokerUrl: '',
    },
    publish: {
      dir: '',
    },
    showdown: {
      pinnedGroups: [],
    },
    ui: {
      flexWatermark: true,
      onboardingCompleted: false,
    },
  };
}

function cleanStr(val, maxLen = 200) {
  return String(val ?? '').trim().slice(0, maxLen);
}

export function parseGitHubOwnerInput(rawOwner, existingRepos = []) {
  const s = cleanStr(rawOwner, 200).replace(/^@+/, '');
  if (!s) return { owner: '', impliedRepo: '' };
  const urlMatch = s.match(/(?:https?:\/\/)?(?:www\.)?github\.com\/([A-Za-z0-9_.-]+)(?:\/([A-Za-z0-9_.-]+))?/i);
  if (urlMatch) {
    const owner = urlMatch[1];
    const repoCandidate = (urlMatch[2] || '').replace(/\.git$/i, '');
    const reserved = new Set(['orgs', 'users', 'settings', 'sponsors', 'repositories', 'tab']);
    const impliedRepo = repoCandidate && !reserved.has(repoCandidate.toLowerCase()) ? repoCandidate : '';
    return { owner: owner.slice(0, 60), impliedRepo: existingRepos.length === 0 ? impliedRepo : '' };
  }
  const slashMatch = s.match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/);
  if (slashMatch) {
    return {
      owner: slashMatch[1].slice(0, 60),
      impliedRepo: existingRepos.length === 0 ? slashMatch[2].replace(/\.git$/i, '') : '',
    };
  }
  return { owner: s.split('/')[0].slice(0, 60), impliedRepo: '' };
}

export function normalizeNpmInput(raw) {
  let s = cleanStr(raw, 200)
    .replace(/^(?:npm\s+(?:i|install|add)\s+(?:-[gDSE]+\s+)*|npx\s+)/i, '')
    .trim();
  const m = s.match(/(?:https?:\/\/)?(?:www\.)?npmjs\.com\/package\/((?:@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*)/i);
  if (m) return m[1];
  // Strip trailing version specifier like pkg@1.2.3 (preserving leading @scope/pkg)
  if (s.startsWith('@')) {
    const secondAt = s.indexOf('@', 1);
    if (secondAt > 1) s = s.slice(0, secondAt);
  } else if (s.includes('@')) {
    s = s.split('@')[0];
  }
  return s.replace(/\/+$/, '').slice(0, 120);
}

export function normalizePypiInput(raw) {
  const s = cleanStr(raw, 200)
    .replace(/^(?:pip3?\s+install\s+(?:-[Uqe]+\s+)*|uv\s+(?:pip\s+install|add)\s+)/i, '')
    .trim();
  const m = s.match(/(?:https?:\/\/)?pypi\.org\/project\/([A-Za-z0-9_.-]+)/i);
  if (m) return m[1];
  return s.split(/[=<>~!\s/]/)[0].slice(0, 120);
}

export function normalizeDockerInput(raw) {
  const s = cleanStr(raw, 200).replace(/^docker\s+pull\s+/i, '').trim();
  const rMatch = s.match(/(?:https?:\/\/)?hub\.docker\.com\/r\/([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)/i);
  if (rMatch) return rMatch[1];
  const offMatch = s.match(/(?:https?:\/\/)?hub\.docker\.com\/_\/([A-Za-z0-9_.-]+)/i);
  if (offMatch) return offMatch[1];
  return s.split(':')[0].replace(/\/+$/, '').slice(0, 120);
}

function cleanStrArray(val, maxItems = 20, maxLen = 100, transformFn = null) {
  if (!Array.isArray(val)) return [];
  const seen = new Set();
  const out = [];
  for (const raw of val) {
    const mapped = transformFn ? transformFn(raw) : raw;
    const s = cleanStr(mapped, maxLen);
    if (!s) continue;
    const key = s.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(s);
    if (out.length >= maxItems) break;
  }
  return out;
}

export function sanitizeConfig(input = {}) {
  const def = createDefaultConfig();
  const src = input && typeof input === 'object' ? input : {};
  const gh = src.github && typeof src.github === 'object' ? src.github : {};
  const pkg = src.packages && typeof src.packages === 'object' ? src.packages : {};
  const yt = src.youtube && typeof src.youtube === 'object' ? src.youtube : {};
  const meta = src.meta && typeof src.meta === 'object' ? src.meta : {};
  const tt = src.tiktok && typeof src.tiktok === 'object' ? src.tiktok : {};
  const x = src.x && typeof src.x === 'object' ? src.x : {};
  const fn = src.funnel && typeof src.funnel === 'object' ? src.funnel : {};
  const oa = src.oauth && typeof src.oauth === 'object' ? src.oauth : {};
  const pub = src.publish && typeof src.publish === 'object' ? src.publish : {};
  const sd = src.showdown && typeof src.showdown === 'object' ? src.showdown : {};
  const ui = src.ui && typeof src.ui === 'object' ? src.ui : {};

  const crawlerHits = Number(gh.crawlerHitsPerAsset);
  const pinnedGroups = Array.isArray(sd.pinnedGroups)
    ? sd.pinnedGroups
        .filter((g) => g && typeof g === 'object' && Array.isArray(g.itemUids) && g.itemUids.length >= 2)
        .slice(0, 50)
        .map((g, idx) => ({
          id: cleanStr(g.id || `pin-${idx + 1}`, 64),
          title: cleanStr(g.title || 'Pinned Video Group', 100),
          itemUids: cleanStrArray(g.itemUids, 10, 120),
        }))
    : [];

  const rawFunnelUrl = cleanStr(fn.url, 300);
  const safeFunnelUrl = /^https?:\/\//i.test(rawFunnelUrl) ? rawFunnelUrl : '';
  const rawBrokerUrl = cleanStr(oa.brokerUrl, 300);
  const safeBrokerUrl = /^https:\/\//i.test(rawBrokerUrl) ? rawBrokerUrl.replace(/\/+$/, '') : '';
  const rawFbUrl = cleanStr(meta.fbPageUrl, 300);
  const safeFbUrl = /^https?:\/\//i.test(rawFbUrl) ? rawFbUrl : '';

  const explicitRepos = cleanStrArray(gh.repos, 20, 100, (r) => {
    const s = cleanStr(r, 160);
    const m = s.match(/(?:github\.com\/[A-Za-z0-9_.-]+\/)?([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/);
    return m ? m[1] : s;
  });
  const parsedOwner = parseGitHubOwnerInput(gh.owner, explicitRepos);
  const finalRepos = parsedOwner.impliedRepo ? [parsedOwner.impliedRepo] : explicitRepos;

  return {
    schemaVersion: 1,
    brandName: cleanStr(src.brandName, 60) || def.brandName,
    brandTagline: cleanStr(src.brandTagline, 120) || def.brandTagline,
    github: {
      owner: parsedOwner.owner,
      repos: finalRepos,
      prRepos: cleanStrArray(gh.prRepos, 10, 120, (r) =>
        cleanStr(r, 200).replace(/^(?:https?:\/\/)?(?:www\.)?github\.com\//i, '').replace(/\/+$/, '')
      ).filter((r) => /^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(r)),
      crawlerHitsPerAsset: Number.isFinite(crawlerHits) && crawlerHits >= 0 && crawlerHits <= 20
        ? Math.round(crawlerHits)
        : 3,
    },
    packages: {
      npm: cleanStrArray(pkg.npm, 15, 120, normalizeNpmInput),
      pypi: cleanStrArray(pkg.pypi, 15, 120, normalizePypiInput),
      docker: cleanStrArray(pkg.docker, 15, 120, normalizeDockerInput),
    },
    youtube: {
      channelInput: cleanStr(yt.channelInput, 160),
      channelId: cleanStr(yt.channelId, 48),
      handle: cleanStr(yt.handle, 80),
    },
    meta: {
      fbPageId: cleanStr(meta.fbPageId, 64),
      igUserId: cleanStr(meta.igUserId, 64),
      igHandle: cleanStr(meta.igHandle, 80),
      fbPageUrl: safeFbUrl,
    },
    tiktok: {
      handle: cleanStr(tt.handle, 80),
    },
    x: {
      handle: cleanStr(x.handle, 80),
    },
    funnel: {
      url: safeFunnelUrl,
      label: cleanStr(fn.label, 60) || def.funnel.label,
    },
    oauth: {
      brokerUrl: safeBrokerUrl,
    },
    publish: {
      dir: cleanStr(pub.dir, 260),
    },
    showdown: {
      pinnedGroups,
    },
    ui: {
      flexWatermark: ui.flexWatermark !== false,
      onboardingCompleted: Boolean(ui.onboardingCompleted),
    },
  };
}

function lockFilePermissions(filePath) {
  try {
    if (process.platform === 'win32') {
      const userId = `${process.env.USERDOMAIN || ''}\\${process.env.USERNAME || ''}`.replace(/^\\/, '');
      if (userId) {
        execFileSync(
          'icacls.exe',
          [filePath, '/inheritance:r', '/grant:r', 'NT AUTHORITY\\SYSTEM:F', `${userId}:F`],
          { stdio: 'ignore' }
        );
      }
    } else {
      fs.chmodSync(filePath, 0o600);
    }
  } catch {
    // Non-fatal in restricted sandboxes where icacls/chmod is unavailable
  }
}

function writeFileAtomic(filePath, content, { lockPerms = false } = {}) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, content, { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmpPath, filePath);
  if (lockPerms) lockFilePermissions(filePath);
}

// Passes key material strictly over stdin/stdout so process command lines never contain secrets.
function dpapiProtectWin32(rawKeyBuf) {
  if (process.platform !== 'win32' || process.env.BOOBYTE_PULSE_DISABLE_DPAPI === '1') return null;
  try {
    const psScript = [
      'Add-Type -AssemblyName System.Security',
      '$b64 = [Console]::In.ReadLine().Trim()',
      '$raw = [Convert]::FromBase64String($b64)',
      '$enc = [System.Security.Cryptography.ProtectedData]::Protect($raw, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser)',
      '[Console]::Out.Write([Convert]::ToBase64String($enc))',
    ].join('; ');
    const out = execFileSync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', psScript],
      { input: `${rawKeyBuf.toString('base64')}\n`, encoding: 'utf8', timeout: 20000, windowsHide: true }
    ).trim();
    return out ? `dpapi:${out}` : null;
  } catch {
    return null;
  }
}

function dpapiUnprotectWin32(dpapiPayload) {
  if (process.platform !== 'win32') return null;
  const b64 = String(dpapiPayload || '').replace(/^dpapi:/, '').trim();
  if (!b64) return null;
  try {
    const psScript = [
      'Add-Type -AssemblyName System.Security',
      '$b64 = [Console]::In.ReadLine().Trim()',
      '$enc = [Convert]::FromBase64String($b64)',
      '$raw = [System.Security.Cryptography.ProtectedData]::Unprotect($enc, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser)',
      '[Console]::Out.Write([Convert]::ToBase64String($raw))',
    ].join('; ');
    const out = execFileSync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', psScript],
      { input: `${b64}\n`, encoding: 'utf8', timeout: 20000, windowsHide: true }
    ).trim();
    const buf = Buffer.from(out, 'base64');
    return buf.length === 32 ? buf : null;
  } catch {
    return null;
  }
}

const sharedVaultKeyCache = new Map();

function loadOrCreateMasterKeyForDir(dirPath = resolveDefaultDataDir(), { bypassSharedCache = false } = {}) {
  const resolvedDir = path.resolve(dirPath);
  const keyPath = path.join(resolvedDir, '.vault.key');
  fs.mkdirSync(resolvedDir, { recursive: true });

  if (fs.existsSync(keyPath)) {
    const stored = fs.readFileSync(keyPath, 'utf8').trim();
    if (!bypassSharedCache) {
      const hit = sharedVaultKeyCache.get(keyPath);
      if (hit && hit.stored === stored) {
        return hit.keyBuf;
      }
    }
    if (stored.startsWith('dpapi:')) {
      const unwrapped = dpapiUnprotectWin32(stored);
      if (unwrapped) {
        sharedVaultKeyCache.set(keyPath, { stored, keyBuf: unwrapped });
        return unwrapped;
      }
    } else if (/^[0-9a-f]{64}$/i.test(stored)) {
      const rawBuf = Buffer.from(stored, 'hex');
      let finalStored = stored;
      if (process.platform === 'win32' && process.env.BOOBYTE_PULSE_DISABLE_DPAPI !== '1') {
        const wrapped = dpapiProtectWin32(rawBuf);
        if (wrapped) {
          writeFileAtomic(keyPath, `${wrapped}\n`, { lockPerms: true });
          finalStored = wrapped;
        }
      }
      sharedVaultKeyCache.set(keyPath, { stored: finalStored, keyBuf: rawBuf });
      return rawBuf;
    }
  }

  const freshKey = crypto.randomBytes(32);
  const wrapped = dpapiProtectWin32(freshKey);
  const storedPayload = wrapped || freshKey.toString('hex');
  writeFileAtomic(keyPath, `${storedPayload}\n`, { lockPerms: true });
  sharedVaultKeyCache.set(keyPath, { stored: storedPayload, keyBuf: freshKey });
  return freshKey;
}

export function isEncryptedJsonEnvelope(value) {
  return Boolean(
    value &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      value.alg === 'aes-256-gcm' &&
      typeof value.iv === 'string' &&
      typeof value.tag === 'string' &&
      typeof value.ciphertext === 'string'
  );
}

export function writeEncryptedJson(filePath, value, { keyDir } = {}) {
  if (!filePath) return false;
  const resolvedKeyDir = path.resolve(keyDir || path.dirname(filePath));
  const key = loadOrCreateMasterKeyForDir(resolvedKeyDir);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([
    cipher.update(JSON.stringify(value), 'utf8'),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  const envelope = {
    schemaVersion: 1,
    alg: 'aes-256-gcm',
    updatedAt: new Date().toISOString(),
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    ciphertext: ciphertext.toString('base64'),
  };
  writeFileAtomic(filePath, JSON.stringify(envelope, null, 2) + '\n', { lockPerms: true });
  return true;
}

export function readEncryptedJson(filePath, fallback = null, { keyDir, migratePlaintext = true } = {}) {
  try {
    if (!filePath || !fs.existsSync(filePath)) return fallback;
    const rawText = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
    if (!rawText.trim()) return fallback;
    const parsed = JSON.parse(rawText);
    if (!parsed || typeof parsed !== 'object') return fallback;

    const resolvedKeyDir = path.resolve(keyDir || path.dirname(filePath));

    // Look for AES-256-GCM envelope (reject malformed/tampered envelopes cleanly)
    if (!Array.isArray(parsed) && parsed.alg !== undefined) {
      if (!isEncryptedJsonEnvelope(parsed)) return fallback;
      const key = loadOrCreateMasterKeyForDir(resolvedKeyDir);
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(parsed.iv, 'base64'));
      decipher.setAuthTag(Buffer.from(parsed.tag, 'base64'));
      const plain = Buffer.concat([
        decipher.update(Buffer.from(parsed.ciphertext, 'base64')),
        decipher.final(),
      ]).toString('utf8');
      return JSON.parse(plain);
    }

    // Backward-compatible auto-migration for legacy plaintext JSON files on disk
    if (migratePlaintext) {
      try {
        writeEncryptedJson(filePath, parsed, { keyDir: resolvedKeyDir });
      } catch {
        // Non-fatal on read-only filesystems
      }
    }
    return parsed;
  } catch {
    return fallback;
  }
}

export function createConfigStore(dataDir = resolveDefaultDataDir()) {
  const rootDir = path.resolve(dataDir);
  const configPath = path.join(rootDir, 'pulse.config.json');
  const vaultPath = path.join(rootDir, 'credentials.vault.json');
  const keyPath = path.join(rootDir, '.vault.key');
  const statePath = path.join(rootDir, 'state.json');
  const draftsPath = path.join(rootDir, 'drafts.json');
  const exportsDir = path.join(rootDir, 'exports');
  const growthTrackerPath = path.join(rootDir, 'growth-tracker.json');
  const growthCachePath = path.join(rootDir, 'growth-cache.json');
  const techWireCachePath = path.join(rootDir, 'tech-wire-cache.json');
  const githubCachePath = path.join(rootDir, 'github-cache.json');
  const snapshotCachePath = path.join(rootDir, 'snapshot-cache.json');

  let cachedMasterKey = null;

  function getOrCreateMasterKey() {
    if (cachedMasterKey) return cachedMasterKey;
    cachedMasterKey = loadOrCreateMasterKeyForDir(rootDir, { bypassSharedCache: true });
    return cachedMasterKey;
  }

  function loadConfig() {
    try {
      if (!fs.existsSync(configPath)) return createDefaultConfig();
      const raw = JSON.parse(fs.readFileSync(configPath, 'utf8').replace(/^\uFEFF/, ''));
      return sanitizeConfig(raw);
    } catch {
      return createDefaultConfig();
    }
  }

  function saveConfig(nextConfig) {
    const clean = sanitizeConfig(nextConfig);
    writeFileAtomic(configPath, JSON.stringify(clean, null, 2) + '\n');
    return clean;
  }

  function readSecrets() {
    try {
      if (!fs.existsSync(vaultPath)) return {};
      const envelope = JSON.parse(fs.readFileSync(vaultPath, 'utf8').replace(/^\uFEFF/, ''));
      if (envelope?.alg !== 'aes-256-gcm' || !envelope.iv || !envelope.tag || !envelope.ciphertext) {
        return {};
      }
      const key = getOrCreateMasterKey();
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(envelope.iv, 'base64'));
      decipher.setAuthTag(Buffer.from(envelope.tag, 'base64'));
      const plain = Buffer.concat([
        decipher.update(Buffer.from(envelope.ciphertext, 'base64')),
        decipher.final(),
      ]).toString('utf8');
      const parsed = JSON.parse(plain);
      const out = {};
      for (const k of CREDENTIAL_KEYS) {
        if (typeof parsed[k] === 'string' && parsed[k].trim()) {
          out[k] = parsed[k].trim();
        }
      }
      return out;
    } catch {
      return {};
    }
  }

  function writeSecrets(updates = {}) {
    const current = readSecrets();
    for (const [k, v] of Object.entries(updates || {})) {
      if (!CREDENTIAL_KEY_SET.has(k)) continue;
      if (v === null || v === '') {
        delete current[k];
      } else if (typeof v === 'string') {
        const cleaned = v.replace(/[\r\n]/g, '').trim();
        if (cleaned) current[k] = cleaned;
      }
    }
    const key = getOrCreateMasterKey();
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const ciphertext = Buffer.concat([
      cipher.update(JSON.stringify(current), 'utf8'),
      cipher.final(),
    ]);
    const tag = cipher.getAuthTag();
    const envelope = {
      schemaVersion: 1,
      alg: 'aes-256-gcm',
      updatedAt: new Date().toISOString(),
      iv: iv.toString('base64'),
      tag: tag.toString('base64'),
      ciphertext: ciphertext.toString('base64'),
    };
    writeFileAtomic(vaultPath, JSON.stringify(envelope, null, 2) + '\n', { lockPerms: true });
    return getSecretStatus();
  }

  function getSecretStatus() {
    const secrets = readSecrets();
    const status = {};
    for (const k of CREDENTIAL_KEYS) {
      status[k] = Boolean(secrets[k]);
    }
    return status;
  }

  function hasAnySourceConfigured(cfg = loadConfig()) {
    const secrets = readSecrets();
    return Boolean(
      cfg.github.owner ||
      cfg.youtube.channelInput ||
      cfg.youtube.channelId ||
      cfg.packages.npm.length > 0 ||
      cfg.packages.pypi.length > 0 ||
      cfg.packages.docker.length > 0 ||
      cfg.meta.igUserId ||
      cfg.meta.fbPageId ||
      secrets.META_PAGE_ACCESS_TOKEN ||
      secrets.TIKTOK_REFRESH_TOKEN ||
      secrets.TIKTOK_ACCESS_TOKEN ||
      secrets.X_OAUTH2_REFRESH_TOKEN ||
      secrets.X_OAUTH2_ACCESS_TOKEN ||
      cfg.funnel.url
    );
  }

  return {
    rootDir,
    configPath,
    vaultPath,
    keyPath,
    statePath,
    draftsPath,
    exportsDir,
    growthTrackerPath,
    growthCachePath,
    techWireCachePath,
    githubCachePath,
    snapshotCachePath,
    loadConfig,
    saveConfig,
    readSecrets,
    writeSecrets,
    getSecretStatus,
    hasAnySourceConfigured,
  };
}
