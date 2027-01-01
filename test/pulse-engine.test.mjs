import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  createConfigStore,
  isEncryptedJsonEnvelope,
  readEncryptedJson,
  sanitizeConfig,
  writeEncryptedJson,
} from '../src/config-store.mjs';
import { buildDemoSnapshot } from '../src/demo-data.mjs';
import {
  OFFICIAL_BRAND_SLOGAN,
  buildDemoDrafts,
  createDraftStore,
  exportDraftAsReadyPack,
  lintDraft,
} from '../src/drafts.mjs';
import {
  buildDemoGrowthTracker,
  createGrowthTrackerStore,
  crossMatchItemsWithInbox,
  parsePackagePrLive,
} from '../src/growth-tracker.mjs';
import { httpRequest } from '../src/http-client.mjs';
import { buildMarkdownDigest } from '../src/digest.mjs';
import { MCP_TOOLS, createMcpDispatcher, sanitizeMcpPayload, scrubSensitiveText } from '../src/mcp-server.mjs';
import {
  DEFAULT_GITHUB_TIMEOUT_MS,
  collectSnapshot,
  createSnapshotCacheController,
  loadSnapshotCache,
  loadState,
  replyToOfficialComment,
  saveSnapshotCache,
  saveState,
} from '../src/pulse-engine.mjs';
import { analyzeFunnelIntegrity, fetchCustomFunnel } from '../src/providers/custom-funnel.mjs';
import {
  GMAIL_READONLY_SCOPE,
  PINNED_PRIORITY_GMAIL_QUERY,
  classifySupportEmail,
  fetchGmailSupportInbox,
  redactOtpCodes,
} from '../src/providers/gmail.mjs';
import {
  classifyAssetKind,
  estimateHumanInstalls,
  fetchGitHub,
  isInstallerAsset,
  parseTrackedPr,
} from '../src/providers/github.mjs';
import { extractDistinctCaptionLine, fetchFacebook, fetchInstagram } from '../src/providers/meta.mjs';
import { fetchPackages } from '../src/providers/packages.mjs';
import { fetchTikTok } from '../src/providers/tiktok.mjs';
import { fetchX } from '../src/providers/x.mjs';
import { fetchYouTube, parseYouTubeChannelInput, resolveYouTubeChannelId } from '../src/providers/youtube.mjs';
import {
  TECH_WIRE_API_URL,
  TECH_WIRE_CATEGORIES,
  TECH_WIRE_TIMEOUT_MS,
  TECH_WIRE_USER_AGENT,
  buildDemoTechWireFixture,
  createTechWireStore,
  sanitizeTechWireText,
} from '../src/tech-wire.mjs';
import { createPulseServer } from '../src/server.mjs';
import { buildVideoShowdown, computeTitleSimilarity, tokenizeTitle } from '../src/video-showdown.mjs';
import { MILESTONE_PRESETS, buildMilestoneSnippet, buildPresetPatch } from '../ui/milestone-presets.js';
import { buildOpenBrowserCommand } from '../scripts/oauth-gmail-readonly.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

function makeTempDir(prefix = 'boobyte-pulse-test-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function rawHttp({ port, method = 'GET', reqPath = '/', headers = {}, body = null }) {
  return new Promise((resolve, reject) => {
    const reqHeaders = { ...headers };
    if (body !== null && body !== undefined && reqHeaders['Content-Length'] === undefined && reqHeaders['content-length'] === undefined) {
      reqHeaders['Content-Length'] = Buffer.byteLength(body);
    }
    const req = http.request({ host: '127.0.0.1', port, method, path: reqPath, headers: reqHeaders }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try { json = JSON.parse(text); } catch { /* non-json */ }
        resolve({ status: res.statusCode, headers: res.headers, text, json });
      });
    });
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

test('config-store encrypts secrets with AES-256-GCM, wraps key via DPAPI on Win32, and upgrades legacy hex keys', () => {
  const dir = makeTempDir();
  try {
    const store = createConfigStore(dir);
    const secretVal = 'ghp_superSecretUnitTestToken999999';
    const statusAfterSave = store.writeSecrets({
      GITHUB_TOKEN: secretVal,
      META_PAGE_ACCESS_TOKEN: 'EAA_test_meta_token_12345',
      UNKNOWN_KEY: 'should-be-ignored',
    });

    assert.equal(statusAfterSave.GITHUB_TOKEN, true);
    assert.equal(statusAfterSave.META_PAGE_ACCESS_TOKEN, true);
    assert.equal(statusAfterSave.YOUTUBE_DATA_API_KEY, false);
    assert.equal('UNKNOWN_KEY' in statusAfterSave, false);

    // Raw encrypted vault file must NOT contain plaintext secret
    const rawVaultText = fs.readFileSync(store.vaultPath, 'utf8');
    assert.equal(rawVaultText.includes(secretVal), false);
    assert.equal(rawVaultText.includes('EAA_test_meta_token_12345'), false);
    assert.equal(rawVaultText.includes('aes-256-gcm'), true);

    // On Windows, .vault.key must be DPAPI-wrapped rather than raw 64-char hex
    const rawKeyFile = fs.readFileSync(store.keyPath, 'utf8').trim();
    if (process.platform === 'win32') {
      assert.equal(rawKeyFile.startsWith('dpapi:'), true);
    }

    // Fresh store instance unwraps DPAPI key from disk and decrypts cleanly
    const freshStore = createConfigStore(dir);
    const readBack = freshStore.readSecrets();
    assert.equal(readBack.GITHUB_TOKEN, secretVal);
    assert.equal(readBack.META_PAGE_ACCESS_TOKEN, 'EAA_test_meta_token_12345');

    // Clearing a secret wipes it cleanly
    const statusAfterClear = freshStore.writeSecrets({ GITHUB_TOKEN: '' });
    assert.equal(statusAfterClear.GITHUB_TOKEN, false);
    assert.equal(statusAfterClear.META_PAGE_ACCESS_TOKEN, true);

    // Verify transparent legacy 64-hex key migration on Windows
    if (process.platform === 'win32') {
      const legacyDir = makeTempDir('boobyte-pulse-legacy-');
      try {
        const legacyKey = crypto.randomBytes(32);
        fs.writeFileSync(path.join(legacyDir, '.vault.key'), `${legacyKey.toString('hex')}\n`, 'utf8');
        const iv = crypto.randomBytes(12);
        const cipher = crypto.createCipheriv('aes-256-gcm', legacyKey, iv);
        const ct = Buffer.concat([cipher.update(JSON.stringify({ GITHUB_TOKEN: 'legacy_tok_777' }), 'utf8'), cipher.final()]);
        fs.writeFileSync(
          path.join(legacyDir, 'credentials.vault.json'),
          JSON.stringify({ schemaVersion: 1, alg: 'aes-256-gcm', iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), ciphertext: ct.toString('base64') }),
          'utf8'
        );
        const migratedStore = createConfigStore(legacyDir);
        assert.equal(migratedStore.readSecrets().GITHUB_TOKEN, 'legacy_tok_777');
        assert.equal(fs.readFileSync(migratedStore.keyPath, 'utf8').trim().startsWith('dpapi:'), true);
      } finally {
        fs.rmSync(legacyDir, { recursive: true, force: true });
      }
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('httpRequest strips Authorization and Cookie headers on cross-origin redirects', async () => {
  let targetSawAuth = null;
  let targetSawCookie = null;
  const targetSrv = http.createServer((req, res) => {
    targetSawAuth = req.headers.authorization || null;
    targetSawCookie = req.headers.cookie || null;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true }));
  });
  await new Promise((r) => targetSrv.listen(0, '127.0.0.1', r));
  const targetPort = targetSrv.address().port;

  let originSawAuth = null;
  const originSrv = http.createServer((req, res) => {
    originSawAuth = req.headers.authorization || null;
    res.writeHead(302, { Location: `http://127.0.0.1:${targetPort}/landed` });
    res.end();
  });
  await new Promise((r) => originSrv.listen(0, '127.0.0.1', r));
  const originPort = originSrv.address().port;

  try {
    const res = await httpRequest(`http://127.0.0.1:${originPort}/start`, {
      headers: { Authorization: 'Bearer top-secret-token', Cookie: 'sid=123' },
    });
    assert.equal(res.ok, true);
    assert.equal(originSawAuth, 'Bearer top-secret-token');
    assert.equal(targetSawAuth, null);
    assert.equal(targetSawCookie, null);
  } finally {
    await new Promise((r) => originSrv.close(r));
    await new Promise((r) => targetSrv.close(r));
  }
});

test('sanitizeConfig validates URLs, clamps crawlerHitsPerAsset, and strips @ prefix', () => {
  const cfg = sanitizeConfig({
    brandName: '  Acme Dev  ',
    github: { owner: '@AcmeOrg', crawlerHitsPerAsset: 99, prRepos: ['microsoft/winget-pkgs', 'bad repo!'] },
    funnel: { url: 'javascript:alert(1)' },
    meta: { fbPageUrl: 'https://www.facebook.com/acme' },
  });
  assert.equal(cfg.brandName, 'Acme Dev');
  assert.equal(cfg.github.owner, 'AcmeOrg');
  assert.equal(cfg.github.crawlerHitsPerAsset, 3);
  assert.deepEqual(cfg.github.prRepos, ['microsoft/winget-pkgs']);
  assert.equal(cfg.funnel.url, '');
  assert.equal(cfg.meta.fbPageUrl, 'https://www.facebook.com/acme');
});

test('sanitizeConfig accepts pasted full GitHub, npm, PyPI, and Docker URLs or install commands', () => {
  const cfg = sanitizeConfig({
    github: {
      owner: 'https://github.com/sindresorhus/ky',
      prRepos: ['https://github.com/microsoft/winget-pkgs/'],
    },
    packages: {
      npm: ['https://www.npmjs.com/package/@types/node', 'npm install vite@5.2.0'],
      pypi: ['https://pypi.org/project/fastapi/', 'pip install httpx>=0.27.0'],
      docker: ['https://hub.docker.com/r/traefik/whoami', 'docker pull nginx:alpine'],
    },
  });
  assert.equal(cfg.github.owner, 'sindresorhus');
  assert.deepEqual(cfg.github.repos, ['ky']);
  assert.deepEqual(cfg.github.prRepos, ['microsoft/winget-pkgs']);
  assert.deepEqual(cfg.packages.npm, ['@types/node', 'vite']);
  assert.deepEqual(cfg.packages.pypi, ['fastapi', 'httpx']);
  assert.deepEqual(cfg.packages.docker, ['traefik/whoami', 'nginx']);
});

test('cold unconfigured startup makes zero outbound HTTP requests (zero phone-home)', async () => {
  const dir = makeTempDir('boobyte-pulse-zero-net-');
  try {
    const store = createConfigStore(dir);
    let outboundCount = 0;
    const forbiddenHttp = async (url) => {
      outboundCount += 1;
      throw new Error(`Unexpected outbound request on cold start: ${url}`);
    };
    const snap = await collectSnapshot({ store, http: forbiddenHttp });
    assert.equal(snap.ok, true);
    assert.equal(snap.needsOnboarding, true);
    assert.equal(outboundCount, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('github asset classification and Est. Human Installs filter checksums and baseline offset', () => {
  assert.equal(isInstallerAsset('App-Setup-1.0.0.exe'), true);
  assert.equal(isInstallerAsset('App-1.0.0.apk'), true);
  assert.equal(isInstallerAsset('App-1.0.0-arm64.dmg'), true);
  assert.equal(isInstallerAsset('App-1.0.0.AppImage'), true);
  assert.equal(isInstallerAsset('SHA256SUMS.txt'), false);
  assert.equal(isInstallerAsset('App-Setup.exe.blockmap'), false);
  assert.equal(isInstallerAsset('latest.yml'), false);

  assert.equal(classifyAssetKind('App-1.0.0.exe'), 'exe');
  assert.equal(classifyAssetKind('App-1.0.0.dmg'), 'mac');
  assert.equal(classifyAssetKind('App-1.0.0.AppImage'), 'linux');
  assert.equal(classifyAssetKind('SHA256SUMS.txt'), 'checksum');

  assert.equal(estimateHumanInstalls(25, true, 3), 22);
  assert.equal(estimateHumanInstalls(2, true, 3), 0);
  assert.equal(estimateHumanInstalls(500, false, 3), 0);
});

test('fetchGitHub auto-discovers non-fork repos, computes human installs, handles ETag 304 and 403 cache fallback', async () => {
  const dir = makeTempDir();
  const cacheFile = path.join(dir, 'gh-cache.json');
  try {
    let mode = 'live';
    const mockHttp = async (url, opts = {}) => {
      if (mode === '304' && opts.headers?.['If-None-Match']) {
        return { ok: false, status: 304, headers: { 'x-ratelimit-remaining': '54' }, text: '', json: null };
      }
      if (mode === '403') {
        return { ok: false, status: 403, headers: { 'x-ratelimit-remaining': '0' }, text: '', json: { message: 'API rate limit exceeded' } };
      }
      if (url.endsWith('/users/DemoOrg')) {
        return { ok: true, status: 200, headers: { etag: '"u1"', 'x-ratelimit-remaining': '58' }, json: { followers: 42 } };
      }
      if (url.includes('/users/DemoOrg/repos')) {
        return {
          ok: true,
          status: 200,
          headers: { etag: '"r1"', 'x-ratelimit-remaining': '57' },
          json: [
            { name: 'MyApp', fork: false, archived: false, stargazers_count: 120, forks_count: 10, open_issues_count: 2 },
            { name: 'ForkedLib', fork: true, archived: false, stargazers_count: 999, forks_count: 50, open_issues_count: 5 },
          ],
        };
      }
      if (url.includes('/repos/DemoOrg/MyApp/releases')) {
        return {
          ok: true,
          status: 200,
          headers: { etag: '"rel1"', 'x-ratelimit-remaining': '56' },
          json: [
            {
              tag_name: 'v1.2.0',
              draft: false,
              published_at: '2026-12-20T00:00:00Z',
              html_url: 'https://github.com/DemoOrg/MyApp/releases/tag/v1.2.0',
              assets: [
                { name: 'MyApp-Setup-1.2.0.exe', download_count: 53 },
                { name: 'MyApp-1.2.0.apk', download_count: 23 },
                { name: 'SHA256SUMS.txt', download_count: 14 },
              ],
            },
          ],
        };
      }
      if (url.includes('/search/issues')) {
        return {
          ok: true,
          status: 200,
          headers: { etag: '"pr1"' },
          json: {
            items: [
              {
                number: 777,
                title: 'New package: DemoOrg.MyApp 1.2.0',
                state: 'closed',
                pull_request: { merged_at: '2026-12-21T00:00:00Z' },
                labels: [{ name: 'Azure-Pipeline-Passed' }],
                html_url: 'https://github.com/microsoft/winget-pkgs/pull/777',
                updated_at: '2026-12-21T00:00:00Z',
              },
            ],
          },
        };
      }
      return { ok: false, status: 404, headers: {}, json: null };
    };

    const cfg = sanitizeConfig({ github: { owner: 'DemoOrg', prRepos: ['microsoft/winget-pkgs'], crawlerHitsPerAsset: 3 } });
    const live = await fetchGitHub(cfg, {}, { http: mockHttp, cacheFile, force: true });
    assert.equal(live.ok, true);
    assert.equal(live.repos.length, 1);
    assert.equal(live.stats.totalDownloads, 90);
    assert.equal(live.stats.installerDownloads, 76);
    assert.equal(live.stats.estHumanInstalls, 70);
    assert.equal(live.stats.totalStars, 120);
    assert.equal(live.rateLimitRemaining, 56);
    assert.equal(live.trackedPrs.length, 1);
    assert.equal(live.trackedPrs[0].status, 'Merged');
    assert.equal(live.trackedPrs[0].pipelinePassed, true);

    mode = '304';
    const revalidated = await fetchGitHub(cfg, {}, { http: mockHttp, cacheFile, force: true });
    assert.equal(revalidated.ok, true);
    assert.equal(revalidated.fromCache, true);
    assert.equal(revalidated.stats.estHumanInstalls, 70);

    mode = '403';
    const rateFallback = await fetchGitHub(cfg, {}, { http: mockHttp, cacheFile, force: true });
    assert.equal(rateFallback.ok, true);
    assert.equal(rateFallback.fromCache, true);
    assert.equal(rateFallback.rateLimited, true);
    assert.equal(rateFallback.stats.estHumanInstalls, 70);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('parseTrackedPr detects Open, Draft, Merged, Closed states', () => {
  assert.equal(parseTrackedPr({ number: 1, state: 'open', draft: true }, 'o/r').status, 'Draft');
  assert.equal(parseTrackedPr({ number: 2, state: 'closed', merged: true }, 'o/r').status, 'Merged');
  assert.equal(parseTrackedPr({ number: 3, state: 'closed', merged: false }, 'o/r').status, 'Closed');
});

test('fetchPackages aggregates npm, PyPI, and Docker Hub with partial error resilience', async () => {
  const mockHttp = async (url) => {
    if (url.includes('api.npmjs.org/downloads/point/last-month/')) return { ok: true, status: 200, json: { downloads: 1200 } };
    if (url.includes('api.npmjs.org/downloads/point/last-week/')) return { ok: true, status: 200, json: { downloads: 310 } };
    if (url.includes('pypistats.org')) return { ok: true, status: 200, json: { data: { last_month: 800, last_week: 200 } } };
    if (url.includes('hub.docker.com')) return { ok: true, status: 200, json: { pull_count: 5500, star_count: 18 } };
    return { ok: false, status: 404, json: null };
  };
  const res = await fetchPackages({ packages: { npm: ['my-cli'], pypi: ['my-py'], docker: ['myorg/app'] } }, { http: mockHttp });
  assert.equal(res.ok, true);
  assert.equal(res.configured, true);
  assert.equal(res.stats.totalMonthlyDownloads, 2000);
  assert.equal(res.stats.totalWeeklyDownloads, 510);
  assert.equal(res.stats.totalDockerPulls, 5500);
  assert.equal(res.items.length, 3);
});

test('fetchYouTube parses @handles, resolves channel IDs, supports Atom zero-key and Data API v3', async () => {
  assert.equal(parseYouTubeChannelInput('UC1234567890123456789012').channelId, 'UC1234567890123456789012');
  assert.equal(parseYouTubeChannelInput('https://www.youtube.com/@AcmeDev/videos').handle, '@AcmeDev');
  assert.equal(parseYouTubeChannelInput('https://www.youtube.com/c/LegacyDev').legacyPath, 'c/LegacyDev');

  let sawSocsCookie = false;
  const legacyResolved = await resolveYouTubeChannelId(
    'https://www.youtube.com/c/LegacyDev',
    '',
    async (_url, opts) => {
      if (String(opts?.headers?.Cookie || '').includes('SOCS=')) sawSocsCookie = true;
      return { ok: true, status: 200, text: '{"externalId":"UC9999999999999999999999"}' };
    }
  );
  assert.equal(sawSocsCookie, true);
  assert.equal(legacyResolved.channelId, 'UC9999999999999999999999');

  const mockAtomHttp = async (url) => {
    if (url.includes('youtube.com/%40AcmeDev')) {
      return { ok: true, status: 200, text: '<meta itemprop="identifier" content="UC1234567890123456789012">' };
    }
    if (url.includes('feeds/videos.xml')) {
      return {
        ok: true,
        status: 200,
        text: `<feed><author><name>Acme Dev</name></author><entry><yt:videoId>vid1</yt:videoId><title>Zero Cloud Demo</title><link href="https://www.youtube.com/shorts/vid1"/><published>2026-12-25T10:00:00Z</published><media:statistics views="420"/><media:starRating count="35"/></entry></feed>`,
      };
    }
    return { ok: false, status: 404, text: '' };
  };

  const atomRes = await fetchYouTube({ youtube: { channelInput: '@AcmeDev' } }, {}, { http: mockAtomHttp });
  assert.equal(atomRes.ok, true);
  assert.equal(atomRes.apiMode, 'atom_feed');
  assert.equal(atomRes.stats.views, 420);
  assert.equal(atomRes.stats.likes, 35);
  assert.equal(atomRes.items[0].extra, 'SHORT');
});

test('fetchInstagram extracts views/reach insights, skips slogan line 1, and short-circuits on #10 missing scope', async () => {
  const sloganCfg = { brandName: 'Acme Studio', brandTagline: 'Tools built right!', meta: { igUserId: '17841400000' } };
  assert.equal(
    extractDistinctCaptionLine('Tools built right!\nDiffing 4GB SQLite Databases in 180ms\n#sqlite #rust', sloganCfg),
    'Diffing 4GB SQLite Databases in 180ms'
  );

  let insightCalls = 0;
  const mockMissingScopeHttp = async (url) => {
    if (url.includes('/insights?')) {
      insightCalls += 1;
      return { ok: false, status: 400, json: { error: { code: 10, message: 'Missing permission instagram_manage_insights' } } };
    }
    if (url.includes('/media?')) {
      return {
        ok: true,
        status: 200,
        json: {
          data: [
            { id: 'm1', caption: 'Clip 1', like_count: 5, comments_count: 1, permalink: 'https://instagram.com/p/1' },
            { id: 'm2', caption: 'Clip 2', like_count: 7, comments_count: 0, permalink: 'https://instagram.com/p/2' },
          ],
        },
      };
    }
    return { ok: true, status: 200, json: { username: 'acmedev', followers_count: 99, media_count: 2 } };
  };

  const res = await fetchInstagram(sloganCfg, { META_PAGE_ACCESS_TOKEN: 'tok' }, { http: mockMissingScopeHttp });
  assert.equal(res.ok, true);
  assert.equal(res.insightsMissingScope, true);
  assert.equal(insightCalls, 1);
  assert.equal(res.stats.likes, 12);

  const mockLiveInsightsHttp = async (url) => {
    if (url.includes('/insights?')) {
      return {
        ok: true,
        status: 200,
        json: { data: [{ name: 'views', values: [{ value: 119 }] }, { name: 'reach', values: [{ value: 98 }] }] },
      };
    }
    if (url.includes('/media?')) {
      return { ok: true, status: 200, json: { data: [{ id: 'm1', caption: 'Clip 1', like_count: 5, comments_count: 0 }] } };
    }
    return { ok: true, status: 200, json: { username: 'acmedev', followers_count: 99, media_count: 1 } };
  };
  const live = await fetchInstagram(sloganCfg, { META_PAGE_ACCESS_TOKEN: 'tok' }, { http: mockLiveInsightsHttp });
  assert.equal(live.stats.views, 119);
  assert.equal(live.stats.reach, 98);
  assert.equal(live.insightsMissingScope, false);
});

test('fetchInstagram and fetchFacebook auto-discover IG Business ID and Page ID from Meta token alone', async () => {
  const mockAutoHttp = async (url) => {
    if (url.includes('/v22.0/me?')) {
      return {
        ok: true,
        status: 200,
        json: {
          id: '555000111',
          name: 'Auto Page',
          category: 'Software',
          link: 'https://www.facebook.com/autopage',
          instagram_business_account: { id: '17841400999', username: 'auto_ig' },
        },
      };
    }
    if (url.includes('/17841400999?')) {
      return { ok: true, status: 200, json: { username: 'auto_ig', followers_count: 150, media_count: 1 } };
    }
    if (url.includes('/17841400999/media')) {
      return { ok: true, status: 200, json: { data: [] } };
    }
    if (url.includes('/555000111?')) {
      return { ok: true, status: 200, json: { name: 'Auto Page', followers_count: 80 } };
    }
    if (url.includes('/555000111/video_reels')) {
      return { ok: true, status: 200, json: { data: [] } };
    }
    return { ok: false, status: 404, json: null };
  };

  const blankIdCfg = { meta: { igUserId: '', fbPageId: '' } };
  const [ig, fb] = await Promise.all([
    fetchInstagram(blankIdCfg, { META_PAGE_ACCESS_TOKEN: 'tok_auto' }, { http: mockAutoHttp }),
    fetchFacebook(blankIdCfg, { META_PAGE_ACCESS_TOKEN: 'tok_auto' }, { http: mockAutoHttp }),
  ]);
  assert.equal(ig.ok, true);
  assert.equal(ig.discoveredIgUserId, '17841400999');
  assert.equal(ig.stats.followers, 150);
  assert.equal(fb.ok, true);
  assert.equal(fb.discoveredFbPageId, '555000111');
  assert.equal(fb.stats.followers, 80);
});

test('fetchFacebook collects Page Reels and outside comments', async () => {
  const mockHttp = async (url) => {
    if (url.includes('/video_reels?')) {
      return {
        ok: true,
        status: 200,
        json: {
          data: [
            {
              id: 'r1',
              description: 'Launch Reel',
              views: 310,
              likes: { summary: { total_count: 14 } },
              comments: {
                summary: { total_count: 1 },
                data: [{ id: 'c1', from: { id: '999', name: 'Alex' }, message: 'Nice!', created_time: '2026-12-26T00:00:00Z' }],
              },
            },
          ],
        },
      };
    }
    return { ok: true, status: 200, json: { name: 'Acme Page', followers_count: 50 } };
  };
  const res = await fetchFacebook({ meta: { fbPageId: '12345' } }, { META_PAGE_ACCESS_TOKEN: 'tok' }, { http: mockHttp });
  assert.equal(res.ok, true);
  assert.equal(res.stats.views, 310);
  assert.equal(res.comments.length, 1);
  assert.equal(res.comments[0].canReplyDirect, true);
});

test('fetchTikTok rotates refresh token, omits profile_deep_link, and aggregates video stats', async () => {
  const persisted = {};
  const requestedUrls = [];
  const mockHttp = async (url) => {
    requestedUrls.push(url);
    if (url.includes('/oauth/token/')) {
      return {
        ok: true,
        status: 200,
        json: {
          access_token: 'tt_access_new',
          refresh_token: 'tt_refresh_rotated',
          expires_in: 86400,
          scope: 'user.info.basic,user.info.stats,video.list',
        },
      };
    }
    if (url.includes('/v2/user/info/')) {
      return {
        ok: true,
        status: 200,
        json: { data: { user: { open_id: 'u1', display_name: 'AcmeStudio', follower_count: 75, likes_count: 120, video_count: 2 } } },
      };
    }
    if (url.includes('/v2/video/list/')) {
      return {
        ok: true,
        status: 200,
        json: {
          data: {
            videos: [
              { id: 'v1', title: 'Local-First Rust Audio Demo', create_time: 1798400000, view_count: 250, like_count: 18, comment_count: 3, share_count: 4 },
            ],
          },
        },
      };
    }
    return { ok: false, status: 404, json: null };
  };

  const res = await fetchTikTok(
    { tiktok: { handle: '@acmestudio' } },
    { TIKTOK_CLIENT_KEY: 'ck', TIKTOK_CLIENT_SECRET: 'cs', TIKTOK_REFRESH_TOKEN: 'tt_refresh_old' },
    { http: mockHttp, persistSecret: (u) => Object.assign(persisted, u) }
  );
  assert.equal(res.ok, true);
  assert.equal(res.stats.views, 250);
  assert.equal(res.stats.followers, 75);
  assert.equal(persisted.TIKTOK_REFRESH_TOKEN, 'tt_refresh_rotated');
  assert.equal(requestedUrls.some((u) => u.includes('profile_deep_link')), false);
});

test('fetchX refreshes expired OAuth2 token, decodes HTML entities, and persists rotated token', async () => {
  const persisted = {};
  let meAttempts = 0;
  const mockHttp = async (url) => {
    if (url.includes('/2/oauth2/token')) {
      return { ok: true, status: 200, json: { access_token: 'x_new_access', refresh_token: 'x_new_refresh', expires_in: 7200 } };
    }
    if (url.includes('/2/users/me')) {
      meAttempts += 1;
      if (meAttempts === 1) return { ok: false, status: 401, json: { title: 'Unauthorized' } };
      return { ok: true, status: 200, json: { data: { id: '501', username: 'acmedev', public_metrics: { followers_count: 333 } } } };
    }
    if (url.includes('/tweets?')) {
      return { ok: true, status: 200, json: { data: [{ id: '9001', text: 'Shipping v1 &amp; OLED cards', public_metrics: { impression_count: 880, like_count: 22, reply_count: 2 } }] } };
    }
    if (url.includes('/mentions?')) {
      return { ok: true, status: 200, json: { data: [], includes: { users: [] } } };
    }
    return { ok: false, status: 404, json: null };
  };

  const res = await fetchX(
    { x: { handle: '@acmedev' } },
    { X_CLIENT_ID: 'cid', X_CLIENT_SECRET: 'csec', X_OAUTH2_ACCESS_TOKEN: 'x_expired', X_OAUTH2_REFRESH_TOKEN: 'x_old_refresh' },
    { http: mockHttp, persistSecret: (u) => Object.assign(persisted, u) }
  );
  assert.equal(res.ok, true);
  assert.equal(res.stats.views, 880);
  assert.equal(res.items[0].title, 'Shipping v1 & OLED cards');
  assert.equal(persisted.X_OAUTH2_ACCESS_TOKEN, 'x_new_access');
  assert.equal(persisted.X_OAUTH2_REFRESH_TOKEN, 'x_new_refresh');
});

test('fetchCustomFunnel parses aggregate metrics and strips all PII fields', async () => {
  const mockHttp = async () => ({
    ok: true,
    status: 200,
    json: {
      ok: true,
      windowDays: 30,
      customerEmail: 'buyer@private.example',
      licenseKey: 'SECRET-KEY-9999',
      totals: { completedOrders: 5, totalGrossCents: 7495, checkoutClicks: 25 },
      productFunnel: [
        { product: 'pro', label: 'Pro Pack', downloads: 200, checkoutClicks: 25, completedOrders: 5, grossCents: 7495, buyerName: 'Private Person' },
      ],
    },
  });
  const res = await fetchCustomFunnel(
    { funnel: { url: 'https://example.com/api/v1/pulse-metrics', label: 'Store Funnel' } },
    { stats: { installerDownloads: 200 } },
    { http: mockHttp }
  );
  assert.equal(res.ok, true);
  assert.equal(res.ordersCount, 5);
  assert.equal(res.grossRevenueFormatted, '$74.95');
  assert.equal(res.overallConversionPct, 2.5);
  const serialized = JSON.stringify(res);
  assert.equal(serialized.includes('buyer@private.example'), false);
  assert.equal(serialized.includes('SECRET-KEY-9999'), false);
  assert.equal(serialized.includes('Private Person'), false);
});

test('buildVideoShowdown clusters matching clips, picks Platform Winner, and disambiguates same-day duplicate titles', () => {
  const tokA = tokenizeTitle('Diffing Two 4GB SQLite Files in 180ms #shorts');
  const tokB = tokenizeTitle('Diffing Two 4GB SQLite Files in 180ms Without Temp Tables');
  assert.ok(computeTitleSimilarity(tokA, tokB).shared >= 4);

  const sd = buildVideoShowdown(
    {
      youtube: { items: [{ uid: 'youtube:y1', id: 'y1', title: 'Diffing Two 4GB SQLite Files in 180ms', views: 1200, likes: 80, comments: 5, publishedAt: '2026-12-27T10:00:00Z' }] },
      instagram: {
        items: [
          { uid: 'instagram:i1', id: 'i1', title: 'Diffing Two 4GB SQLite Files in 180ms', views: 3400, likes: 210, comments: 11, publishedAt: '2026-12-27T12:00:00Z' },
          { uid: 'instagram:i2', id: 'i2', title: 'Generic Tagline', views: 100, publishedAt: '2026-12-22T10:00:00Z' },
          { uid: 'instagram:i3', id: 'i3', title: 'Generic Tagline', views: 90, publishedAt: '2026-12-22T15:00:00Z' },
        ],
      },
      facebook: {
        items: [
          { uid: 'facebook:f2', id: 'f2', title: 'Generic Tagline', views: 20, publishedAt: '2026-12-22T10:00:00Z' },
          { uid: 'facebook:f3', id: 'f3', title: 'Generic Tagline', views: 15, publishedAt: '2026-12-22T15:00:00Z' },
        ],
      },
      tiktok: { items: [{ uid: 'tiktok:t1', id: 't1', title: 'Diffing Two 4GB SQLite Files in 180ms', views: 9400, likes: 620, comments: 30, publishedAt: '2026-12-27T13:00:00Z' }] },
    },
    [
      { id: 'p1', title: 'Generic Tagline', itemUids: ['instagram:i2', 'facebook:f2'] },
      { id: 'p2', title: 'Generic Tagline', itemUids: ['instagram:i3', 'facebook:f3'] },
    ]
  );
  assert.equal(sd.totalMatchedClips, 3);
  assert.equal(sd.rows[0].totalViews, 14000);
  assert.equal(sd.rows[0].winner, 'tiktok');
  assert.equal(sd.rows[0].winnerSharePct, 67);
  assert.notEqual(sd.rows[1].title, sd.rows[2].title);
  assert.match(sd.rows[1].title, /#1\)$/);
  assert.match(sd.rows[2].title, /#2\)$/);
});

test('saveState preserves seenCommentIds for failing platforms and builds demo snapshot cleanly', () => {
  const dir = makeTempDir();
  try {
    const statePath = path.join(dir, 'state.json');
    fs.writeFileSync(
      statePath,
      JSON.stringify({ seenCommentIds: ['instagram:old1', 'youtube:old2'], github: { history: [] } }),
      'utf8'
    );
    const saved = saveState(
      {
        totals: { views: 100 },
        platforms: { instagram: { ok: false }, youtube: { ok: true }, github: { stats: { totalDownloads: 10, installerDownloads: 8, estHumanInstalls: 5 }, repos: [] } },
        comments: [{ uid: 'youtube:new3' }],
      },
      statePath
    );
    assert.equal(saved.seenCommentIds.includes('instagram:old1'), true);
    assert.equal(saved.seenCommentIds.includes('youtube:new3'), true);
    assert.equal(saved.github.history.length, 1);

    const demo = buildDemoSnapshot('1.0.0');
    assert.equal(demo.demoMode, true);
    assert.ok(demo.showdown.totalMatchedClips >= 2);
    assert.ok(demo.totals.githubHumanInstalls > 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('server enforces Host guard, Origin + X-Pulse-Request CSRF guards, 413 cap, strict CSP, and single-instance check', async () => {
  const dir = makeTempDir();
  const store = createConfigStore(dir);
  store.writeSecrets({ GITHUB_TOKEN: 'ghp_secretMustNeverAppearInApiResponse123' });

  const app = createPulseServer({
    port: 0,
    store,
    demoMode: true,
    collectFn: async () => buildDemoSnapshot('1.0.0'),
  });
  const info = await app.listen();
  const mutHeaders = {
    Host: `127.0.0.1:${info.port}`,
    'Content-Type': 'application/json',
    'X-Pulse-Request': '1',
  };

  try {
    // 1. Host DNS-rebinding blocked
    const badHost = await rawHttp({ port: info.port, reqPath: '/api/health', headers: { Host: 'evil.attacker.com' } });
    assert.equal(badHost.status, 403);

    // 2. Cross-origin POST blocked
    const badOrigin = await rawHttp({
      port: info.port,
      method: 'POST',
      reqPath: '/api/mark-seen',
      headers: { ...mutHeaders, Origin: 'https://evil.example' },
      body: '{}',
    });
    assert.equal(badOrigin.status, 403);

    // 3. POST without X-Pulse-Request custom CSRF header blocked (stops HTML form simple-POST)
    const missingCsrfHeader = await rawHttp({
      port: info.port,
      method: 'POST',
      reqPath: '/api/mark-seen',
      headers: { Host: `127.0.0.1:${info.port}`, 'Content-Type': 'application/json' },
      body: '{}',
    });
    assert.equal(missingCsrfHeader.status, 403);

    // 4. Oversized body -> 413
    const huge = await rawHttp({
      port: info.port,
      method: 'POST',
      reqPath: '/api/config',
      headers: mutHeaders,
      body: JSON.stringify({ pad: 'A'.repeat(40000) }),
    });
    assert.equal(huge.status, 413);

    // 5. Strict CSP & UI assets
    const indexRes = await rawHttp({ port: info.port, reqPath: '/', headers: { Host: `127.0.0.1:${info.port}` } });
    assert.equal(indexRes.status, 200);
    assert.match(String(indexRes.headers['content-security-policy']), /script-src 'self'/);
    assert.match(String(indexRes.headers['content-security-policy']), /style-src 'self'/);
    assert.equal(/on(click|submit|change|input|load)=/i.test(indexRes.text), false);
    assert.equal(/<style[\s>]/i.test(indexRes.text), false);
    assert.equal(/style="/i.test(indexRes.text), false);

    const cssRes = await rawHttp({ port: info.port, reqPath: '/styles.css', headers: { Host: `127.0.0.1:${info.port}` } });
    const jsRes = await rawHttp({ port: info.port, reqPath: '/app.js', headers: { Host: `127.0.0.1:${info.port}` } });
    const presetRes = await rawHttp({ port: info.port, reqPath: '/milestone-presets.js', headers: { Host: `127.0.0.1:${info.port}` } });
    const svgRes = await rawHttp({ port: info.port, reqPath: '/favicon.svg', headers: { Host: `127.0.0.1:${info.port}` } });
    assert.equal(cssRes.status, 200);
    assert.equal(jsRes.status, 200);
    assert.equal(presetRes.status, 200);
    assert.equal(svgRes.status, 200);

    // 6. Credentials API returns booleans ONLY
    const credRes = await rawHttp({ port: info.port, reqPath: '/api/credentials', headers: { Host: `127.0.0.1:${info.port}` } });
    assert.equal(credRes.status, 200);
    assert.equal(credRes.json.status.GITHUB_TOKEN, true);
    assert.equal(credRes.text.includes('ghp_secretMustNeverAppearInApiResponse123'), false);

    // 7. Demo snapshot & reply guard
    const snapRes = await rawHttp({ port: info.port, reqPath: '/api/snapshot', headers: { Host: `127.0.0.1:${info.port}` } });
    assert.equal(snapRes.status, 200);
    assert.equal(snapRes.json.demoMode, true);

    const demoReply = await rawHttp({
      port: info.port,
      method: 'POST',
      reqPath: '/api/reply',
      headers: mutHeaders,
      body: JSON.stringify({ platform: 'instagram', commentId: '123', message: 'Hi' }),
    });
    assert.equal(demoReply.status, 400);

    // 8. Direct reply validation
    await assert.rejects(
      () => replyToOfficialComment({ secrets: {}, platform: 'instagram', commentId: '../bad', message: 'Hi' }),
      /Invalid comment ID/
    );

    // 9. SWR cache controller serves cached snapshot immediately
    const swr = createSnapshotCacheController({ store, collectFn: async () => buildDemoSnapshot('1.0.0'), defaultDemoMode: false });
    const first = await swr.getSnapshot();
    assert.equal(first.cache.status, 'miss');
    const second = await swr.getSnapshot();
    assert.equal(second.cache.status, 'hit');

    // 10. Double-launch single-instance guard detects running Pulse and exits 0
    const dupOut = await new Promise((resolve, reject) => {
      execFile(
        process.execPath,
        [path.join(REPO_ROOT, 'bin', 'boobyte-pulse.mjs'), '--port', String(info.port), '--no-open', '--data-dir', dir],
        { encoding: 'utf8', timeout: 8000 },
        (err, stdout) => (err ? reject(err) : resolve(stdout))
      );
    });
    assert.match(dupOut, /BOOBYTE_PULSE_ALREADY_RUNNING/);
  } finally {
    await app.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('POST /api/mark-seen immediately zeroes deltas and clears NEW comment flags', async () => {
  const dir = makeTempDir();
  const store = createConfigStore(dir);
  const liveSnap = {
    ...buildDemoSnapshot('1.0.0'),
    demoMode: false,
    hasNewActivity: true,
    deltas: { views: 15, likes: 3, comments: 2, followers: 1, githubDownloads: 4, githubInstallerDownloads: 4, githubHumanInstalls: 4, githubStars: 1, revenueOrders: 0, revenueCents: 0 },
  };
  const app = createPulseServer({
    port: 0,
    store,
    demoMode: false,
    collectFn: async () => liveSnap,
  });
  const info = await app.listen();
  try {
    const res = await rawHttp({
      port: info.port,
      method: 'POST',
      reqPath: '/api/mark-seen',
      headers: {
        Host: `127.0.0.1:${info.port}`,
        'Content-Type': 'application/json',
        'X-Pulse-Request': '1',
      },
      body: '{}',
    });
    assert.equal(res.status, 200);
    assert.equal(res.json.ok, true);
    assert.equal(res.json.snapshot.hasNewActivity, false);
    assert.equal(res.json.snapshot.deltas.views, 0);
    assert.equal(res.json.snapshot.comments.every((c) => c.isNew === false), true);
  } finally {
    await app.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('fetchPackages gracefully handles <24h npm downloads 404 via registry latest lookup', async () => {
  const mockHttp = async (url) => {
    if (url.includes('api.npmjs.org/downloads/point/')) {
      return { ok: false, status: 404, json: { error: 'package boobyte-pulse not found' } };
    }
    if (url.includes('registry.npmjs.org/boobyte-pulse/latest')) {
      return { ok: true, status: 200, json: { name: 'boobyte-pulse', version: '1.0.0' } };
    }
    if (url.includes('registry.npmjs.org/does-not-exist-pkg/latest')) {
      return { ok: false, status: 404, json: { error: 'Not found' } };
    }
    return { ok: false, status: 404, json: null };
  };

  const res = await fetchPackages(
    { packages: { npm: ['boobyte-pulse', 'does-not-exist-pkg'], pypi: [], docker: [] } },
    { http: mockHttp }
  );
  assert.equal(res.ok, true);
  assert.equal(res.items.length, 2);
  const livePkg = res.items.find((i) => i.name === 'boobyte-pulse');
  assert.equal(livePkg.ok, true);
  assert.equal(livePkg.indexing, true);
  assert.equal(livePkg.version, '1.0.0');
  const missingPkg = res.items.find((i) => i.name === 'does-not-exist-pkg');
  assert.equal(missingPkg.ok, false);
});

test('fetchTikTok paginates across cursors, deduplicates, and sorts newest first', async () => {
  const bodies = [];
  const mockHttp = async (url, opts) => {
    if (url.includes('/oauth/token/')) {
      return { ok: true, status: 200, json: { access_token: 'tt_tok', refresh_token: 'tt_ref', expires_in: 86400, scope: 'user.info.stats,video.list' } };
    }
    if (url.includes('/v2/user/info/')) {
      return { ok: true, status: 200, json: { data: { user: { open_id: 'u1', display_name: 'BooByte', video_count: 3 } } } };
    }
    if (url.includes('/v2/video/list/')) {
      const parsed = JSON.parse(opts.body);
      bodies.push(parsed);
      if (!parsed.cursor) {
        return {
          ok: true,
          status: 200,
          json: {
            data: {
              videos: [
                { id: 'v_old', title: 'Older Clip', create_time: 1798000000, view_count: 10 },
                { id: 'v_mid', title: 'Middle Clip', create_time: 1798200000, view_count: 20 },
              ],
              has_more: true,
              cursor: 1798000000000,
            },
          },
        };
      }
      return {
        ok: true,
        status: 200,
        json: {
          data: {
            videos: [
              { id: 'v_mid', title: 'Middle Clip Duplicate', create_time: 1798200000, view_count: 20 },
              { id: 'v_new', title: 'Newest Clip', create_time: 1798500000, view_count: 55 },
            ],
            has_more: false,
            cursor: 0,
          },
        },
      };
    }
    return { ok: false, status: 404, json: null };
  };

  const res = await fetchTikTok(
    { tiktok: { handle: '@boobytestudio' } },
    { TIKTOK_CLIENT_KEY: 'ck', TIKTOK_CLIENT_SECRET: 'cs', TIKTOK_REFRESH_TOKEN: 'tt_ref' },
    { http: mockHttp }
  );
  assert.equal(res.ok, true);
  assert.equal(bodies.length, 2);
  assert.equal(bodies[1].cursor, 1798000000000);
  assert.equal(res.items.length, 3);
  assert.equal(res.items[0].id, 'v_new');
  assert.equal(res.items[1].id, 'v_mid');
  assert.equal(res.items[2].id, 'v_old');
  assert.equal(res.stats.views, 85);
  assert.equal(res.apiVideoCount, 3);
  assert.equal(res.apiHasMore, false);
});

test('Milestone Flex Card presets and share/badge snippets generate live boobyte.com/pulse and vibehub.boobyte.com links without private revenue leakage', () => {
  const demo = buildDemoSnapshot('1.0.0');
  demo.packages = {
    configured: true,
    items: [{ ok: true, indexing: true, version: '1.0.0', registry: 'npm', name: 'boobyte-pulse', monthly: 0, weekly: 0, total: 0 }],
    stats: { totalMonthlyDownloads: 0, totalWeeklyDownloads: 0, totalDockerPulls: 0, packageCount: 1 },
  };
  demo.totals.packageMonthlyDownloads = 0;

  assert.deepEqual(Object.keys(MILESTONE_PRESETS).sort(), ['github', 'npm', 'overview', 'vibehub']);

  const ghPatch = buildPresetPatch('github', demo);
  assert.equal(ghPatch.accent, 'green');
  assert.equal(ghPatch.showInstalls, true);
  assert.equal(ghPatch.showRevenue, false);
  assert.match(ghPatch.headline, /GitHub Stars Milestone/);
  assert.equal(/Human Installs/i.test(ghPatch.headline), false);

  const ghTrafficOnlyDemo = structuredClone(demo);
  ghTrafficOnlyDemo.totals.githubStars = 0;
  assert.match(buildPresetPatch('github', ghTrafficOnlyDemo).headline, /Unique GitHub Visitors \(14d\)/);

  const ghHitsOnlyDemo = structuredClone(ghTrafficOnlyDemo);
  ghHitsOnlyDemo.totals.githubTrafficAvailable = false;
  assert.match(buildPresetPatch('github', ghHitsOnlyDemo).headline, /GitHub Asset Hits/);

  const npmPatch = buildPresetPatch('npm', demo);
  assert.equal(npmPatch.accent, 'cyan');
  assert.equal(npmPatch.showPackages, true);
  assert.match(npmPatch.headline, /boobyte-pulse v1\.0\.0 on npm/);

  const vhPatch = buildPresetPatch('vibehub', demo);
  assert.equal(vhPatch.accent, 'gold');
  assert.match(vhPatch.subtitle, /vibehub\.boobyte\.com/);

  const socialSnippet = buildMilestoneSnippet(demo, { ...vhPatch, showRevenue: false }, 'social');
  assert.match(socialSnippet, /GitHub asset hits/);
  assert.match(socialSnippet, /unique GH visitors \(14d\)/);
  assert.equal(/Human Installs/i.test(socialSnippet), false);
  assert.match(socialSnippet, /https:\/\/boobyte\.com\/pulse/);
  assert.match(socialSnippet, /https:\/\/vibehub\.boobyte\.com/);
  assert.equal(socialSnippet.includes('$'), false);
  assert.equal(/[\u2013\u2014]/.test(socialSnippet), false);

  const badgeSnippet = buildMilestoneSnippet(demo, npmPatch, 'badge');
  assert.match(badgeSnippet, /img\.shields\.io\/npm\/v\/boobyte-pulse/);
  assert.match(badgeSnippet, /https:\/\/boobyte\.com\/pulse/);
  assert.match(badgeSnippet, /https:\/\/vibehub\.boobyte\.com/);
  assert.equal(/[\u2013\u2014]/.test(badgeSnippet), false);
});

test('fetchGmailSupportInbox handles unconfigured state cleanly, enforces GET-only Gmail API, and classifies P0/P1/P2 across Inbox, Spam, and Promotions', async () => {
  let calledUnconfigured = false;
  const unconf = await fetchGmailSupportInbox({}, {}, { http: async () => { calledUnconfigured = true; return { ok: true, status: 200, json: {} }; } });
  assert.equal(unconf.ok, true);
  assert.equal(unconf.configured, false);
  assert.equal(unconf.readOnly, true);
  assert.equal(unconf.scope, GMAIL_READONLY_SCOPE);
  assert.equal(calledUnconfigured, false);
  assert.ok(unconf.setupHint.includes('oauth-gmail-readonly.mjs'));

  assert.equal(classifySupportEmail({ from: 'verify@iresearch.dnb.com', subject: 'TruePic D-U-N-S check', labelIds: ['SPAM'] }).priority, 'P0');
  assert.equal(classifySupportEmail({ from: 'noreply@microsoft.com', subject: 'Microsoft Store WDSI submission update', labelIds: ['INBOX'] }).priority, 'P0');
  assert.equal(classifySupportEmail({ from: 'editor@majorgeeks.com', subject: 'Listing review request', labelIds: ['INBOX'] }).priority, 'P1');
  assert.equal(classifySupportEmail({ from: 'builder@example.org', to: 'support@boobyte.com', subject: 'Founding Builder question', labelIds: ['INBOX'] }).priority, 'P1');
  assert.equal(classifySupportEmail({ from: 'user@example.org', subject: 'SmartScreen SHA256 verification question', labelIds: ['INBOX'] }).priority, 'P2');
  assert.equal(classifySupportEmail({ from: 'news@example.org', subject: 'Weekly tech roundup', labelIds: ['CATEGORY_PROMOTIONS'] }).priority, 'NOISE');

  const gmailMethods = [];
  const mockHttp = async (url, opts = {}) => {
    if (url.includes('oauth2.googleapis.com/token')) {
      return { ok: true, status: 200, json: { access_token: 'gm_ro_tok', expires_in: 3600 } };
    }
    if (url.includes('gmail.googleapis.com/gmail/v1/users/me/messages?')) {
      gmailMethods.push(opts.method || 'GET');
      assert.equal(url.includes('includeSpamTrash=true'), true);
      return { ok: true, status: 200, json: { messages: [{ id: 'm_noise' }, { id: 'm_p2' }, { id: 'm_p0' }, { id: 'm_p1' }] } };
    }
    if (url.includes('/messages/m_p0?')) {
      gmailMethods.push(opts.method || 'GET');
      return {
        ok: true,
        status: 200,
        json: {
          id: 'm_p0',
          threadId: 't0',
          labelIds: ['SPAM', 'UNREAD'],
          internalDate: '1798500000000',
          snippet: 'Complete your TruePic verification for D-U-N-S.',
          payload: { headers: [{ name: 'From', value: 'research@iresearch.dnb.com' }, { name: 'Subject', value: 'D&B TruePic Verification' }] },
        },
      };
    }
    if (url.includes('/messages/m_p1?')) {
      gmailMethods.push(opts.method || 'GET');
      return {
        ok: true,
        status: 200,
        json: {
          id: 'm_p1',
          threadId: 't1',
          labelIds: ['INBOX', 'UNREAD'],
          internalDate: '1798510000000',
          snippet: 'We would love to feature BooByte Pulse in Console.dev.',
          payload: { headers: [{ name: 'From', value: 'team@console.dev' }, { name: 'Subject', value: 'Console.dev Feature' }] },
        },
      };
    }
    if (url.includes('/messages/m_p2?')) {
      gmailMethods.push(opts.method || 'GET');
      return {
        ok: true,
        status: 200,
        json: {
          id: 'm_p2',
          threadId: 't2',
          labelIds: ['INBOX'],
          internalDate: '1798520000000',
          snippet: 'Where do I verify the SHA256 checksum for SmartScreen?',
          payload: { headers: [{ name: 'From', value: 'user@example.org' }, { name: 'Subject', value: 'SmartScreen SHA256 Check' }] },
        },
      };
    }
    if (url.includes('/messages/m_noise?')) {
      gmailMethods.push(opts.method || 'GET');
      return {
        ok: true,
        status: 200,
        json: {
          id: 'm_noise',
          threadId: 't3',
          labelIds: ['CATEGORY_PROMOTIONS'],
          internalDate: '1798530000000',
          snippet: '931019 is your X verification code for 2026.',
          payload: { headers: [{ name: 'From', value: 'info@x.com' }, { name: 'Subject', value: '931019 is your X verification code' }] },
        },
      };
    }
    return { ok: false, status: 404, json: null };
  };

  const live = await fetchGmailSupportInbox(
    {},
    { GOOGLE_OAUTH_CLIENT_ID: 'cid', GMAIL_OAUTH_REFRESH_TOKEN: 'rtok' },
    { http: mockHttp }
  );
  assert.equal(live.ok, true);
  assert.equal(live.configured, true);
  assert.equal(live.readOnly, true);
  assert.equal(gmailMethods.every((m) => m === 'GET'), true);
  assert.deepEqual(live.items.map((i) => i.priority), ['P0', 'P1', 'P2', 'NOISE']);
  assert.equal(live.items[0].folder, 'SPAM');
  assert.equal(live.counts.p0, 1);
  assert.equal(live.counts.p1, 1);
  assert.equal(live.counts.p2, 1);
  assert.equal(live.counts.noise, 1);
  assert.equal(live.counts.spam, 1);
  assert.equal(live.counts.promotions, 1);
  assert.equal(live.counts.unread, 2);
  // Confirm OTP digits are redacted in both subject & snippet while preserving calendar year 2026
  const otpItem = live.items.find((i) => i.id === 'm_noise');
  assert.equal(otpItem.subject.includes('931019'), false);
  assert.equal(otpItem.snippet.includes('931019'), false);
  assert.equal(otpItem.subject.includes('[REDACTED-OTP]'), true);
  assert.equal(otpItem.snippet.includes('2026'), true);
});

test('fetchYouTube fetches moderationStatus=heldForReview comments alongside published comments when OAuth authorized', async () => {
  const mockHttp = async (url, opts = {}) => {
    if (url.includes('/youtube/v3/channels?')) {
      return { ok: true, status: 200, json: { items: [{ id: 'UC_TEST_CHANNEL_1234567890', snippet: { customUrl: '@testch' }, statistics: { subscriberCount: '250', viewCount: '1200' }, contentDetails: { relatedPlaylists: { uploads: 'UU_TEST' } } }] } };
    }
    if (url.includes('/youtube/v3/playlistItems?')) {
      return { ok: true, status: 200, json: { items: [{ snippet: { title: 'Pulse Launch', publishedAt: '2026-12-28T00:00:00Z', resourceId: { videoId: 'vid1' } } }] } };
    }
    if (url.includes('/youtube/v3/videos?')) {
      return { ok: true, status: 200, json: { items: [{ id: 'vid1', statistics: { viewCount: '500', likeCount: '20', commentCount: '2' }, contentDetails: { duration: 'PT2M' } }] } };
    }
    if (url.includes('moderationStatus=heldForReview')) {
      assert.equal(opts.headers?.Authorization, 'Bearer yt_oauth_tok');
      return {
        ok: true,
        status: 200,
        json: {
          items: [{
            snippet: {
              videoId: 'vid1',
              topLevelComment: {
                id: 'c_held_1',
                snippet: { videoId: 'vid1', authorDisplayName: 'LinkPoster', textOriginal: 'Check my GitHub fork!', publishedAt: '2026-12-29T01:00:00Z' },
              },
            },
          }],
        },
      };
    }
    if (url.includes('/youtube/v3/commentThreads?')) {
      return {
        ok: true,
        status: 200,
        json: {
          items: [{
            snippet: {
              videoId: 'vid1',
              topLevelComment: {
                id: 'c_pub_1',
                snippet: { videoId: 'vid1', authorDisplayName: 'Viewer1', textOriginal: 'Super clean!', publishedAt: '2026-12-29T00:00:00Z' },
              },
            },
          }],
        },
      };
    }
    return { ok: false, status: 404, json: null };
  };

  const res = await fetchYouTube(
    { youtube: { channelId: 'UC_TEST_CHANNEL_1234567890' } },
    { YOUTUBE_DATA_API_KEY: 'yt_key', YOUTUBE_OAUTH_ACCESS_TOKEN: 'yt_oauth_tok' },
    { http: mockHttp }
  );
  assert.equal(res.ok, true);
  assert.equal(res.heldCommentsAuthorized, true);
  assert.equal(res.heldComments.length, 1);
  assert.equal(res.heldComments[0].heldForReview, true);
  assert.equal(res.heldComments[0].moderationStatus, 'heldForReview');
  assert.equal(res.comments.length, 2);
  assert.equal(res.stats.heldForReview, 1);
});

test('server supports GET /api/inbox, POST /api/refresh, and strict loopback OAuth PKCE start/callback with single-use state', async () => {
  const dir = makeTempDir();
  const store = createConfigStore(dir);
  store.writeSecrets({ GOOGLE_OAUTH_CLIENT_ID: 'google_cid_123', GOOGLE_OAUTH_CLIENT_SECRET: 'google_sec_456' });

  let collectCalls = 0;
  let tokenExchangeBody = '';
  const mockOAuthHttp = async (url, opts = {}) => {
    if (url === 'https://oauth2.googleapis.com/token') {
      tokenExchangeBody = String(opts.body || '');
      return {
        ok: true,
        status: 200,
        json: { access_token: 'gmail_live_access_secret', refresh_token: 'gmail_live_refresh_secret', expires_in: 3600 },
      };
    }
    return { ok: false, status: 404, json: null };
  };

  const app = createPulseServer({
    port: 0,
    store,
    demoMode: false,
    oauthHttp: mockOAuthHttp,
    collectFn: async () => {
      collectCalls += 1;
      return { ...buildDemoSnapshot('1.0.0'), demoMode: false };
    },
  });
  const info = await app.listen();
  const mutHeaders = {
    Host: `127.0.0.1:${info.port}`,
    'Content-Type': 'application/json',
    'X-Pulse-Request': '1',
  };

  try {
    // 1. GET /api/inbox returns 200 with supportInbox + comments
    const inboxRes = await rawHttp({ port: info.port, reqPath: '/api/inbox', headers: { Host: `127.0.0.1:${info.port}` } });
    assert.equal(inboxRes.status, 200);
    assert.equal(inboxRes.json.ok, true);
    assert.equal(inboxRes.json.supportInbox.readOnly, true);
    assert.ok(Array.isArray(inboxRes.json.supportInbox.items));

    // 2. POST /api/refresh enforces CSRF and forces a fresh snapshot
    const badRefresh = await rawHttp({
      port: info.port,
      method: 'POST',
      reqPath: '/api/refresh',
      headers: { Host: `127.0.0.1:${info.port}`, 'Content-Type': 'application/json' },
      body: '{}',
    });
    assert.equal(badRefresh.status, 403);

    const beforeCalls = collectCalls;
    const okRefresh = await rawHttp({
      port: info.port,
      method: 'POST',
      reqPath: '/api/refresh',
      headers: mutHeaders,
      body: '{}',
    });
    assert.equal(okRefresh.status, 200);
    assert.equal(okRefresh.json.ok, true);
    assert.equal(collectCalls, beforeCalls + 1);

    // 3. POST /api/oauth/start builds strictly read-only PKCE S256 URL for gmail_readonly
    const startRes = await rawHttp({
      port: info.port,
      method: 'POST',
      reqPath: '/api/oauth/start',
      headers: mutHeaders,
      body: JSON.stringify({ provider: 'gmail_readonly' }),
    });
    assert.equal(startRes.status, 200);
    assert.equal(startRes.json.mode, 'local_pkce');
    assert.equal(startRes.json.scope, GMAIL_READONLY_SCOPE);
    const authUrlObj = new URL(startRes.json.authUrl);
    assert.equal(authUrlObj.searchParams.get('code_challenge_method'), 'S256');
    assert.equal(authUrlObj.searchParams.get('scope'), GMAIL_READONLY_SCOPE);
    const state = authUrlObj.searchParams.get('state');
    assert.ok(state && state.length >= 20);

    // 4. Non-loopback Host on /oauth/callback rejected with 403
    const evilCb = await rawHttp({
      port: info.port,
      reqPath: `/oauth/callback?state=${encodeURIComponent(state)}&code=abc`,
      headers: { Host: 'evil.example' },
    });
    assert.equal(evilCb.status, 403);

    // 5. Invalid state rejected with 400
    const badStateCb = await rawHttp({
      port: info.port,
      reqPath: '/oauth/callback?state=forged_state&code=abc',
      headers: { Host: `127.0.0.1:${info.port}` },
    });
    assert.equal(badStateCb.status, 400);

    // 6. Valid callback exchanges PKCE code into vault without leaking tokens in HTML, strict CSP preserved
    const okCb = await rawHttp({
      port: info.port,
      reqPath: `/oauth/callback?state=${encodeURIComponent(state)}&code=auth_code_777`,
      headers: { Host: `127.0.0.1:${info.port}` },
    });
    assert.equal(okCb.status, 200);
    assert.match(String(okCb.headers['content-security-policy']), /script-src 'self'/);
    assert.equal(okCb.text.includes('gmail_live_refresh_secret'), false);
    assert.equal(okCb.text.includes('gmail_live_access_secret'), false);
    assert.equal(/<script|style="/i.test(okCb.text), false);
    assert.match(tokenExchangeBody, /code_verifier=/);
    assert.equal(store.readSecrets().GMAIL_OAUTH_REFRESH_TOKEN, 'gmail_live_refresh_secret');

    // 7. Single-use state replay rejected with 400
    const replayCb = await rawHttp({
      port: info.port,
      reqPath: `/oauth/callback?state=${encodeURIComponent(state)}&code=auth_code_777`,
      headers: { Host: `127.0.0.1:${info.port}` },
    });
    assert.equal(replayCb.status, 400);

    // 8. Without local client ID, /api/oauth/start falls back to stateless boobyte.com/pulse/oauth broker
    store.writeSecrets({ GOOGLE_OAUTH_CLIENT_ID: '', GOOGLE_OAUTH_CLIENT_SECRET: '' });
    const brokerStart = await rawHttp({
      port: info.port,
      method: 'POST',
      reqPath: '/api/oauth/start',
      headers: mutHeaders,
      body: JSON.stringify({ provider: 'youtube' }),
    });
    assert.equal(brokerStart.status, 200);
    assert.equal(brokerStart.json.mode, 'stateless_broker');
    assert.match(brokerStart.json.authUrl, /^https:\/\/boobyte\.com\/pulse\/oauth\/youtube\/start\?/);
  } finally {
    await app.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('classifySupportEmail matches BOOBYTE-SUPPORT-TEMPLATES.md 1:1 across P0, P1, P2, NOISE, and mandatory escalation overrides', () => {
  // P0 Red-Zone: Azure Artifact Signing, D&B/TruePic, Stripe Disputes, DMCA, Security CVE, Escalation Override
  assert.equal(classifySupportEmail({ from: 'noreply@microsoft.com', subject: 'Azure Artifact Signing Trusted Signing verification' }).priority, 'P0');
  assert.equal(classifySupportEmail({ from: 'research@iresearch.dnb.com', subject: 'Case #11477212 TruePic D-U-N-S', labelIds: ['SPAM'] }).priority, 'P0');
  assert.equal(classifySupportEmail({ from: 'notifications@stripe.com', subject: 'Dispute opened on charge' }).priority, 'P0');
  assert.equal(classifySupportEmail({ from: 'legal@example.org', subject: 'DMCA Takedown Notice for 1090840' }).priority, 'P0');
  assert.equal(classifySupportEmail({ from: 'researcher@sec.example', subject: 'Responsible disclosure CVE-2026-9999 SSRF' }).priority, 'P0');
  // Escalation override promotes P2 lost-key email immediately to P0 when refund or lawyer is mentioned
  assert.equal(classifySupportEmail({ from: 'buyer@example.org', to: 'support@boobyte.com', subject: 'Lost key and want a refund or I will call my lawyer' }).priority, 'P0');
  // Compromise claim without SmartScreen context -> P0, whereas SmartScreen false positive question -> P2
  assert.equal(classifySupportEmail({ from: 'user@example.org', subject: 'Your binary installed a trojan on my server' }).priority, 'P0');
  assert.equal(classifySupportEmail({ from: 'user@example.org', subject: 'Windows SmartScreen says unrecognized app, is this a trojan false positive? Where is SHA256?' }).priority, 'P2');

  // P1 High-Touch: MajorGeeks, Console.dev, AlternativeTo, Founding Builders, First Paying Customer, Human winget-pkgs
  assert.equal(classifySupportEmail({ from: 'jon@majorgeeks.com', subject: 'Checking BooByte Pulse build' }).priority, 'P1');
  assert.equal(classifySupportEmail({ from: 'hello@console.dev', subject: 'Quick question on BooByte Vox' }).priority, 'P1');
  assert.equal(classifySupportEmail({ from: 'team@alternativeto.net', subject: 'Listing approved' }).priority, 'P1');
  assert.equal(classifySupportEmail({ from: 'hello@agentseal.org', subject: 'VibeHub Founding Builder spotlight' }).priority, 'P1');
  assert.equal(classifySupportEmail({ from: 'customer@example.org', subject: 'My JOAT-PRO-XXXX key worked great!' }).priority, 'P1');
  assert.equal(classifySupportEmail({ from: 'reviewer@github.com', subject: 'Comment on microsoft/winget-pkgs #518987' }).priority, 'P1');

  // NOISE: automated msftbot policy reminders and cold SEO backlink pitches
  assert.equal(classifySupportEmail({ from: 'microsoft-github-policy-service[bot]@users.noreply.github.com', subject: 'winget-pkgs #518987 automated check' }).priority, 'NOISE');
  assert.equal(classifySupportEmail({ from: 'sales@agency.example', subject: 'Guest post and backlink exchange to rank #1 on Google' }).priority, 'NOISE');

  // P2 Green-Zone: LAN firewall, Govee LAN, Vox Whisper, Self-serve key lookup
  assert.equal(classifySupportEmail({ from: 'user@example.org', subject: 'Cannot connect phone on port 8490 firewall help' }).priority, 'P2');
  assert.equal(classifySupportEmail({ from: 'user@example.org', subject: 'Govee LAN Control UDP 4002 not showing in FireFly' }).priority, 'P2');
  assert.equal(classifySupportEmail({ from: 'user@example.org', subject: 'Vox ggml-base Whisper hotkey conflict' }).priority, 'P2');
  assert.equal(classifySupportEmail({ from: 'user@example.org', to: 'support@boobyte.com', subject: 'Lost key, how do I resend key from billing portal?' }).priority, 'P2');
});

test('Gmail hardening: OTP code redaction, NOISE default fallback, CI Failure P1, and Account Security P1', () => {
  // 1. OTP redaction strips 4-to-8-digit codes in OTP context while keeping years & non-OTP IDs intact
  assert.equal(redactOtpCodes('931019 is your X verification code'), '[REDACTED-OTP] is your X verification code');
  assert.equal(redactOtpCodes('Your npm one-time passcode is 482910 (valid in 2026)'), 'Your npm one-time passcode is [REDACTED-OTP] (valid in 2026)');
  assert.equal(redactOtpCodes('Enter login code 123-456 now'), 'Enter login code [REDACTED-OTP] now');
  assert.equal(redactOtpCodes('84729104', 'Your security code'), '[REDACTED-OTP]');
  assert.equal(redactOtpCodes('Case #11477212 D-U-N-S update'), 'Case #11477212 D-U-N-S update');

  // 2. GitHub CI failure -> P1 Engineering / CI Alert
  const ciFail = classifySupportEmail({
    from: 'notifications@github.com',
    subject: '[BooByteStudio/Pulse] Run failed: CI - main (c0e9f80)',
    snippet: 'All jobs have failed on Node 20.',
    labelIds: ['INBOX'],
  });
  assert.equal(ciFail.priority, 'P1');
  assert.equal(ciFail.category, 'Engineering / CI Alert');

  // 3. Account security changes -> P1 Account Security
  const secNotice = classifySupportEmail({
    from: 'support@npmjs.com',
    subject: 'Two-factor authentication enabled on your npm account',
    snippet: 'You enabled 2FA and generated recovery codes.',
    labelIds: ['INBOX'],
  });
  assert.equal(secNotice.priority, 'P1');
  assert.equal(secNotice.category, 'Account Security');

  // 3b. Outbound creator bounce notices (mailer-daemon / Mail Delivery Subsystem / Delivery Status Notification) -> P1 Outreach Bounce
  const bounce1 = classifySupportEmail({
    from: 'Mail Delivery Subsystem <mailer-daemon@googlemail.com>',
    subject: 'Delivery Status Notification (Failure)',
    snippet: 'Address not found. Your message was not delivered to creator@example.org.',
    labelIds: ['INBOX'],
  });
  assert.equal(bounce1.priority, 'P1');
  assert.equal(bounce1.category, 'Outreach Bounce');

  const bounce2 = classifySupportEmail({
    from: 'MAILER-DAEMON@mx.example.net',
    subject: 'Undeliverable: BooByte Pulse creator pitch',
    snippet: '550 5.1.1 User unknown',
    labelIds: ['INBOX'],
  });
  assert.equal(bounce2.priority, 'P1');
  assert.equal(bounce2.category, 'Outreach Bounce');

  const bounce3 = classifySupportEmail({
    from: 'postmaster@outbound.example.org',
    subject: 'Delivery Status Notification (Delay)',
    snippet: 'Delivery incomplete: temporary DNS error reaching newsletter@example.org.',
    labelIds: ['INBOX'],
  });
  assert.equal(bounce3.priority, 'P1');
  assert.equal(bounce3.category, 'Outreach Bounce');

  // 4. Routine "Successfully published", expired OTPs, Instagram FYI, and unmatched promotions -> NOISE
  assert.equal(classifySupportEmail({ from: 'support@npmjs.com', subject: 'Successfully published boobyte-pulse@1.0.0', labelIds: ['INBOX'] }).priority, 'NOISE');
  assert.equal(classifySupportEmail({ from: 'info@x.com', subject: '931019 is your X verification code', labelIds: ['INBOX'] }).priority, 'NOISE');
  assert.equal(classifySupportEmail({ from: 'noreply@mail.instagram.com', subject: 'Hi BooByte, reach more people with Instagram Business', labelIds: ['INBOX'] }).priority, 'NOISE');
  assert.equal(classifySupportEmail({ from: 'store-news@amazon.com', subject: 'Amazon Business deals this week', labelIds: ['CATEGORY_PROMOTIONS'] }).priority, 'NOISE');
});

test('Draft Queue store handles atomic CRUD, hygiene linting, Ready Pack captions.json export, and Demo Mode', () => {
  const dir = makeTempDir();
  try {
    const draftsPath = path.join(dir, 'drafts.json');
    const ds = createDraftStore(draftsPath);

    // 1. Hygiene linter catches em/en dashes, X > 280, YT Shorts > 100, raw < >, and misquoted slogan
    const badLint = lintDraft({
      title: 'Speed Test <10ms \u2014 Launch',
      shortTitle: 'A'.repeat(105),
      platforms: ['youtube', 'youtube_shorts', 'x'],
      caption: 'BooByte: programming, apps, tech news that is scary good!',
      xText: 'X'.repeat(285),
    });
    assert.equal(badLint.ok, false);
    assert.equal(badLint.errors.some((e) => /Em dash or en dash/i.test(e)), true);
    assert.equal(badLint.errors.some((e) => /285\/280/.test(e)), true);
    assert.equal(badLint.errors.some((e) => /105\/100/.test(e)), true);
    assert.equal(badLint.errors.some((e) => /angle brackets/i.test(e)), true);
    assert.equal(badLint.warnings.some((w) => /Brand slogan mismatch/i.test(w)), true);

    // 2. Clean draft passes linter and persists atomically to drafts.json
    const created = ds.createDraft({
      title: 'BooByte Pulse Local Draft Queue Launch',
      shortTitle: 'Local-First Post Scheduler in BooByte Pulse #Shorts',
      productTag: 'BooByte Pulse',
      platforms: ['youtube', 'youtube_shorts', 'tiktok', 'instagram_reels', 'facebook_page', 'x'],
      hookVariant: 'B',
      caption: `Plan cross-platform releases locally on 127.0.0.1.\n\n${OFFICIAL_BRAND_SLOGAN}`,
      xText: 'Plan cross-platform launches locally on 127.0.0.1 with 0 cloud fees: https://boobyte.com/pulse #OpenSource',
      tags: ['BooByte', 'BooBytePulse', 'OpenSource'],
      scheduledFor: '2026-12-30T14:00',
      status: 'scheduled',
      packPath: 'C:\\BooByte\\Publish\\16-pulse-v11',
    });
    assert.equal(created.lint.ok, true);
    assert.equal(created.lint.hasExactSlogan, true);
    assert.equal(fs.existsSync(draftsPath), true);

    const listed = ds.listDrafts();
    assert.equal(listed.counts.total, 1);
    assert.equal(listed.counts.byStatus.scheduled, 1);

    // 3. Update & Ready Pack captions.json export
    const updated = ds.updateDraft(created.draft.id, { status: 'published', hookVariant: 'C' });
    assert.equal(updated.draft.status, 'published');
    assert.equal(updated.draft.hookVariant, 'C');

    const pack = exportDraftAsReadyPack(updated.draft);
    assert.equal(pack.slug, 'boobyte-pulse-local-draft-queue-launch');
    assert.equal(pack.youtube.categoryId, '28');
    assert.ok(pack.youtube_shorts.title.length <= 100);
    assert.ok(pack.x.text.length <= 280);
    assert.ok(Array.isArray(pack.tiktok.hashtags));
    assert.ok(typeof pack.instagram_reels.caption === 'string');
    assert.ok(typeof pack.facebook_page.message === 'string');

    // 4. Delete & 404 on missing ID
    const del = ds.deleteDraft(created.draft.id);
    assert.equal(del.deleted, true);
    assert.equal(ds.listDrafts().counts.total, 0);
    assert.throws(() => ds.deleteDraft('draft-nonexistent'), /Draft not found/);

    // 5. Demo drafts are realistic and pass hygiene linter
    const demo = buildDemoDrafts();
    assert.ok(demo.drafts.length >= 3);
    assert.equal(demo.drafts.every((d) => d.lint.ok), true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('server supports /api/drafts REST CRUD, export, CSRF guard, and Demo Mode preview', async () => {
  const dir = makeTempDir();
  const store = createConfigStore(dir);
  const app = createPulseServer({
    port: 0,
    store,
    demoMode: false,
    collectFn: async () => ({ ...buildDemoSnapshot('1.0.0'), demoMode: false }),
  });
  const info = await app.listen();
  const mutHeaders = {
    Host: `127.0.0.1:${info.port}`,
    'Content-Type': 'application/json',
    'X-Pulse-Request': '1',
  };

  try {
    // Live GET /api/drafts starts empty
    const initList = await rawHttp({ port: info.port, reqPath: '/api/drafts', headers: { Host: `127.0.0.1:${info.port}` } });
    assert.equal(initList.status, 200);
    assert.equal(initList.json.drafts.length, 0);

    // POST without CSRF header blocked
    const noCsrf = await rawHttp({
      port: info.port,
      method: 'POST',
      reqPath: '/api/drafts',
      headers: { Host: `127.0.0.1:${info.port}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Blocked' }),
    });
    assert.equal(noCsrf.status, 403);

    // POST creates draft
    const created = await rawHttp({
      port: info.port,
      method: 'POST',
      reqPath: '/api/drafts',
      headers: mutHeaders,
      body: JSON.stringify({
        title: 'Wave 2 Launch Clip',
        productTag: 'Pulse',
        hookVariant: 'A',
        status: 'rendered',
        platforms: ['youtube', 'x'],
        caption: 'Local-first draft queue demo.',
        xText: 'Local-first draft queue demo on 127.0.0.1.',
      }),
    });
    assert.equal(created.status, 201);
    const id = created.json.draft.id;
    assert.ok(id);

    // PUT updates draft
    const patched = await rawHttp({
      port: info.port,
      method: 'PUT',
      reqPath: `/api/drafts/${id}`,
      headers: mutHeaders,
      body: JSON.stringify({ status: 'scheduled', scheduledFor: '2026-12-30T15:00' }),
    });
    assert.equal(patched.status, 200);
    assert.equal(patched.json.draft.status, 'scheduled');

    // GET export returns BooByte Publish captions.json structure
    const exp = await rawHttp({ port: info.port, reqPath: `/api/drafts/${id}/export`, headers: { Host: `127.0.0.1:${info.port}` } });
    assert.equal(exp.status, 200);
    assert.equal(exp.json.filename, 'captions.json');
    assert.equal(exp.json.pack.title, 'Wave 2 Launch Clip');

    // DELETE removes draft (RFC 9110 bodyless DELETE with X-Pulse-Request CSRF header)
    const deleted = await rawHttp({
      port: info.port,
      method: 'DELETE',
      reqPath: `/api/drafts/${id}`,
      headers: { Host: `127.0.0.1:${info.port}`, 'X-Pulse-Request': '1' },
    });
    assert.equal(deleted.status, 200);
    assert.equal(deleted.json.deleted, true);

    // Demo Mode returns sample drafts, allows export, and blocks mutating disk
    await rawHttp({
      port: info.port,
      method: 'POST',
      reqPath: '/api/demo',
      headers: mutHeaders,
      body: JSON.stringify({ enabled: true }),
    });
    const demoList = await rawHttp({ port: info.port, reqPath: '/api/drafts', headers: { Host: `127.0.0.1:${info.port}` } });
    assert.equal(demoList.status, 200);
    assert.equal(demoList.json.demoMode, true);
    assert.ok(demoList.json.drafts.length >= 3);

    const demoExport = await rawHttp({
      port: info.port,
      reqPath: `/api/drafts/${demoList.json.drafts[0].id}/export`,
      headers: { Host: `127.0.0.1:${info.port}` },
    });
    assert.equal(demoExport.status, 200);
    assert.ok(demoExport.json.pack.youtube.title);

    const demoWrite = await rawHttp({
      port: info.port,
      method: 'POST',
      reqPath: '/api/drafts',
      headers: mutHeaders,
      body: JSON.stringify({ title: 'Should not write in demo' }),
    });
    assert.equal(demoWrite.status, 400);
  } finally {
    await app.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('growth-tracker parses PR states, filters bot comments, and cross-matches Gmail replies with OTP redaction intact', () => {
  const parsedPr = parsePackagePrLive(
    { id: 'pr-1', repo: 'microsoft/winget-pkgs', number: 999001, app: 'SampleApp', label: 'Sample PR' },
    {
      state: 'open',
      merged: false,
      title: 'New package: Northwind.SampleApp version 1.0.0',
      html_url: 'https://github.com/microsoft/winget-pkgs/pull/999001',
      user: { login: 'author-dev' },
      assignee: { login: 'stephengillie' },
      labels: [{ name: 'Azure-Pipeline-Passed' }, { name: 'New-Package' }],
      updated_at: '2026-12-29T18:00:00Z',
    },
    [
      { user: { login: 'microsoft-github-policy-service[bot]' }, body: 'Automated policy check passed.' },
      { user: { login: 'msftbot' }, body: 'Bot reminder.' },
      { user: { login: 'author-dev' }, body: 'Self comment.' },
      { user: { login: 'stephengillie' }, body: 'Manifest looks great, approving now.', created_at: '2026-12-29T18:05:00Z', html_url: 'https://github.com/comment/1' },
    ]
  );
  assert.equal(parsedPr.state, 'OPEN');
  assert.equal(parsedPr.azurePipelinePassed, true);
  assert.equal(parsedPr.assignee, 'stephengillie');
  assert.equal(parsedPr.humanCommentsCount, 1);
  assert.equal(parsedPr.latestHumanComment.author, 'stephengillie');

  const inboxItems = [
    {
      id: 'gm-otp',
      source: 'gmail',
      category: 'OTP / Verification Code',
      from: 'noreply@selfh.st',
      subject: '931019 is your verification code',
      snippet: 'Use 931019',
      priority: 'NOISE',
      folder: 'INBOX',
    },
    {
      id: 'gm-reply',
      source: 'gmail',
      category: 'Console.dev',
      from: 'editor@console.dev',
      subject: 'Re: Local-First Launch Feature (code 445566 verification code)',
      snippet: 'Would love to cover this next week!',
      priority: 'P1',
      folder: 'INBOX',
      receivedAt: '2026-12-29T19:00:00Z',
      url: 'https://mail.google.com/mail/u/0/#all/gm-reply',
    },
  ];

  const matched = crossMatchItemsWithInbox(
    [
      { id: 'o1', name: 'Selfh.st', status: 'sent', matchDomains: ['selfh.st'], matchKeywords: [] },
      { id: 'o2', name: 'Console.dev', status: 'sent', matchDomains: ['console.dev'], matchKeywords: [] },
    ],
    inboxItems,
    { promoteToReplied: true }
  );

  // OTP noise email is ignored (does not falsely mark Selfh.st as replied)
  assert.equal(matched[0].repliedDetected, false);
  assert.equal(matched[0].effectiveStatus, 'sent');
  // Real editor reply lights up as REPLIED and keeps defense-in-depth OTP redaction intact
  assert.equal(matched[1].repliedDetected, true);
  assert.equal(matched[1].effectiveStatus, 'replied');
  assert.equal(matched[1].matchedReply.subject.includes('445566'), false);
  assert.equal(matched[1].matchedReply.subject.includes('[REDACTED-OTP]'), true);
});

test('server supports GET /api/growth-tracker (demo + live caching + funnel routes) and POST /api/growth-tracker/item', async () => {
  const dir = makeTempDir();
  const store = createConfigStore(dir);
  const gStore = createGrowthTrackerStore(store.growthTrackerPath, store.growthCachePath);
  gStore.saveTracker({
    packagePrs: [{ id: 'p1', repo: 'owner/pkg-repo', number: 42, app: 'SampleCLI', label: 'PR #42' }],
    directories: [{ id: 'd1', name: 'SaaSHub', status: 'queued', url: 'https://saashub.com' }],
    outreach: [{ id: 'o1', wave: 'Wave 1', name: 'Tech Weekly', status: 'sent', sentCount: 4, matchDomains: ['techweekly.example'] }],
    funnel: {
      statsUrl: 'https://example.org/api/stats',
      metricsUrl: 'https://example.org/api/v1/pulse-metrics',
      checkRoutes: [
        { label: '/savings-lab', url: 'https://example.org/savings-lab' },
        { label: '/alternatives/demo', url: 'https://example.org/alternatives/demo' },
      ],
    },
    waitWalls: [{ id: 'w1', name: 'Code Signing', status: 'in_progress', reference: 'Case #100' }],
  });

  let prFetchCount = 0;
  const mockGrowthHttp = async (url) => {
    if (url.includes('/repos/owner/pkg-repo/pulls/42')) {
      prFetchCount += 1;
      return {
        ok: true,
        status: 200,
        json: { state: 'open', merged: false, title: 'Add SampleCLI 1.0', labels: [{ name: 'Azure-Pipeline-Passed' }], assignee: { login: 'reviewer1' } },
      };
    }
    if (url.includes('/issues/42/comments')) {
      return { ok: true, status: 200, json: [] };
    }
    if (url === 'https://example.org/api/stats') {
      return { ok: true, status: 200, json: { ok: true, foundingClaimed: 3, foundingMax: 100, registeredUsers: 8, totalApps: 8 } };
    }
    if (url === 'https://example.org/api/v1/pulse-metrics') {
      return { ok: true, status: 200, json: { ok: true, windowDays: 30, totals: { downloads: 50, checkoutClicks: 52, completedOrders: 0, benchCardsPublished: 4 }, downloadsByApp: { cli: 50 }, productFunnel: [] } };
    }
    if (url.startsWith('https://example.org/')) {
      return { ok: true, status: 200, text: 'ok' };
    }
    return { ok: false, status: 404, json: null };
  };

  const app = createPulseServer({
    port: 0,
    store,
    demoMode: false,
    growthHttp: mockGrowthHttp,
    collectFn: async () => ({
      ...buildDemoSnapshot('1.0.0'),
      demoMode: false,
      supportInbox: {
        ok: true,
        items: [{ id: 'g1', source: 'gmail', category: 'Press', from: 'ed@techweekly.example', subject: 'Loved the demo!', snippet: 'Featured Friday', priority: 'P1', folder: 'INBOX', url: 'https://mail.google.com' }],
      },
    }),
  });
  const info = await app.listen();
  const mutHeaders = {
    Host: `127.0.0.1:${info.port}`,
    'Content-Type': 'application/json',
    'X-Pulse-Request': '1',
  };

  try {
    // 1. Live GET /api/growth-tracker fetches all 5 pillars & cross-matches Gmail reply
    const live1 = await rawHttp({ port: info.port, reqPath: '/api/growth-tracker', headers: { Host: `127.0.0.1:${info.port}` } });
    assert.equal(live1.status, 200);
    assert.equal(live1.json.ok, true);
    assert.equal(live1.json.configured, true);
    assert.equal(live1.json.packagePrs[0].azurePipelinePassed, true);
    assert.equal(live1.json.outreach[0].effectiveStatus, 'replied');
    assert.equal(live1.json.funnel.stats.foundingClaimed, 3);
    assert.equal(live1.json.funnel.metrics.benchCount, 4);
    assert.equal(live1.json.summary.routesOk, 2);
    assert.equal(prFetchCount, 1);

    // 2. Second GET hits disk TTL cache (zero extra GitHub API calls!)
    const live2 = await rawHttp({ port: info.port, reqPath: '/api/growth-tracker', headers: { Host: `127.0.0.1:${info.port}` } });
    assert.equal(live2.status, 200);
    assert.equal(live2.json.cacheStatus, 'hit');
    assert.equal(prFetchCount, 1);

    // 3. POST /api/growth-tracker/item enforces CSRF and persists status update atomically
    const noCsrf = await rawHttp({
      port: info.port,
      method: 'POST',
      reqPath: '/api/growth-tracker/item',
      headers: { Host: `127.0.0.1:${info.port}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ section: 'directories', item: { id: 'd1', status: 'live' } }),
    });
    assert.equal(noCsrf.status, 403);

    const upd = await rawHttp({
      port: info.port,
      method: 'POST',
      reqPath: '/api/growth-tracker/item',
      headers: mutHeaders,
      body: JSON.stringify({ section: 'directories', item: { id: 'd1', status: 'live' } }),
    });
    assert.equal(upd.status, 200);
    assert.equal(upd.json.tracker.directories[0].status, 'live');
    assert.equal(gStore.loadTracker().directories[0].status, 'live');

    // 4. Demo Mode returns clean sample 5-pillar dataset and blocks disk writes
    await rawHttp({ port: info.port, method: 'POST', reqPath: '/api/demo', headers: mutHeaders, body: JSON.stringify({ enabled: true }) });
    const demoRes = await rawHttp({ port: info.port, reqPath: '/api/growth-tracker', headers: { Host: `127.0.0.1:${info.port}` } });
    assert.equal(demoRes.status, 200);
    assert.equal(demoRes.json.demoMode, true);
    assert.ok(demoRes.json.packagePrs.length >= 2);
    assert.ok(buildDemoGrowthTracker().summary.outreachReplied >= 1);

    const demoWrite = await rawHttp({
      port: info.port,
      method: 'POST',
      reqPath: '/api/growth-tracker/item',
      headers: mutHeaders,
      body: JSON.stringify({ section: 'directories', item: { name: 'Blocked in Demo', status: 'live' } }),
    });
    assert.equal(demoWrite.status, 400);
  } finally {
    await app.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('oauth-gmail-readonly buildOpenBrowserCommand uses PowerShell Start-Process on win32 so &state= is never truncated', () => {
  const oauthUrl = 'https://accounts.google.com/o/oauth2/v2/auth?client_id=abc&redirect_uri=http%3A%2F%2F127.0.0.1%3A8791%2Foauth%2Fcallback&state=s123&code_challenge=ch456&code_challenge_method=S256';
  const winCmd = buildOpenBrowserCommand(oauthUrl, 'win32');
  assert.equal(winCmd.command, 'powershell.exe');
  assert.equal(winCmd.args.includes('cmd.exe'), false);
  assert.equal(winCmd.args.includes('Start-Process -FilePath $env:PULSE_OPEN_URL'), true);
  assert.equal(winCmd.env.PULSE_OPEN_URL, oauthUrl);
  assert.equal(winCmd.env.PULSE_OPEN_URL.includes('&state=s123&code_challenge=ch456'), true);

  const macCmd = buildOpenBrowserCommand(oauthUrl, 'darwin');
  assert.equal(macCmd.command, 'open');
  assert.deepEqual(macCmd.args, [oauthUrl]);

  const linCmd = buildOpenBrowserCommand(oauthUrl, 'linux');
  assert.equal(linCmd.command, 'xdg-open');
  assert.deepEqual(linCmd.args, [oauthUrl]);

  assert.throws(() => buildOpenBrowserCommand('javascript:alert(1)', 'win32'), /Only http/);
});

test('POST /api/flex/beam-to-phone saves validated PNG to exports and handles Beam online and offline cleanly', async () => {
  const dir = makeTempDir();
  const store = createConfigStore(dir);
  // Minimal valid 1x1 PNG bytes
  const tinyPngBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  let mode = 'online';
  let lastPayload = null;

  const mockTransport = async (url, payload) => {
    assert.equal(url, 'https://127.0.0.1:8590/api/local/ecosystem/beam-file');
    lastPayload = payload;
    if (mode === 'offline') {
      throw Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:8590'), { code: 'ECONNREFUSED' });
    }
    return { ok: true, status: 200, json: { ok: true, queued: true } };
  };

  const app = createPulseServer({
    port: 0,
    store,
    demoMode: false,
    beamTransport: mockTransport,
    collectFn: async () => ({ ...buildDemoSnapshot('1.0.0'), demoMode: false }),
  });
  const info = await app.listen();
  const mutHeaders = {
    Host: `127.0.0.1:${info.port}`,
    'Content-Type': 'application/json',
    'X-Pulse-Request': '1',
  };

  try {
    // 1. Online handoff succeeds and saves valid PNG under exports/
    const okRes = await rawHttp({
      port: info.port,
      method: 'POST',
      reqPath: '/api/flex/beam-to-phone',
      headers: mutHeaders,
      body: JSON.stringify({
        pngDataUrl: `data:image/png;base64,${tinyPngBase64}`,
        filename: '../evil/../../pulse-card.png',
        label: 'Milestone Flex Card',
      }),
    });
    assert.equal(okRes.status, 200);
    assert.equal(okRes.json.ok, true);
    assert.equal(okRes.json.beamed, true);
    assert.equal(fs.existsSync(okRes.json.savedPath), true);
    assert.equal(path.dirname(okRes.json.savedPath), store.exportsDir);
    assert.equal(lastPayload.filePath, okRes.json.savedPath);
    assert.equal(lastPayload.sourceApp, 'boobyte-pulse');

    // 2. Beam offline returns graceful 503 while still keeping the saved PNG locally
    mode = 'offline';
    const offRes = await rawHttp({
      port: info.port,
      method: 'POST',
      reqPath: '/api/flex/beam-to-phone',
      headers: mutHeaders,
      body: JSON.stringify({ pngDataUrl: `data:image/png;base64,${tinyPngBase64}`, filename: 'offline-test.png' }),
    });
    assert.equal(offRes.status, 503);
    assert.equal(offRes.json.ok, false);
    assert.equal(offRes.json.offline, true);
    assert.equal(fs.existsSync(offRes.json.savedPath), true);
    assert.match(offRes.json.error, /offline/i);

    // 3. Invalid non-PNG payload rejected with 400
    const badRes = await rawHttp({
      port: info.port,
      method: 'POST',
      reqPath: '/api/flex/beam-to-phone',
      headers: mutHeaders,
      body: JSON.stringify({ pngDataUrl: 'data:image/png;base64,bm90LWEtcG5nLWF0LWFsbA==' }),
    });
    assert.equal(badRes.status, 400);
  } finally {
    await app.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('POST /api/drafts/import-publish-packs imports multi-hook turnkey packs idempotently by packPath+hookVariant', async () => {
  const dir = makeTempDir();
  const pubDir = path.join(dir, 'Publish');
  fs.mkdirSync(path.join(pubDir, '16-joat-v26-specbench-short'), { recursive: true });
  fs.mkdirSync(path.join(pubDir, '12a-grab-pc-screen-short'), { recursive: true });
  fs.mkdirSync(path.join(pubDir, '01-already-published'), { recursive: true });

  fs.writeFileSync(
    path.join(pubDir, '16-joat-v26-specbench-short', 'captions-variants.json'),
    JSON.stringify({
      slug: '16-joat-v26-specbench-short',
      schema_version: 'multi-hook-v1',
      variants: {
        hook_a: {
          youtube_shorts: { title: 'SpecBench Hook A #Shorts', description: 'Body A' },
          tiktok: { caption: 'TT A', hashtags: ['#JOAT', '#SpecBench'] },
          instagram_reels: { caption: 'IG A' },
          facebook_page: { message: 'FB A' },
          x: { text: 'X Hook A' },
        },
        hook_b: {
          youtube_shorts: { title: 'SpecBench Hook B #Shorts', description: 'Body B' },
          x: { text: 'X Hook B' },
        },
        hook_c: {
          youtube_shorts: { title: 'SpecBench Hook C #Shorts', description: 'Body C' },
          x: { text: 'X Hook C' },
        },
      },
    }),
    'utf8'
  );
  fs.writeFileSync(
    path.join(pubDir, '12a-grab-pc-screen-short', 'captions.json'),
    JSON.stringify({
      slug: '12a-grab-pc-screen-short',
      title: 'Grab PC Screen in 150ms',
      short_title: 'Grab PC Screen in 150ms #Shorts',
      description: 'One tap phone capture over LAN.',
      youtube_shorts: { title: 'Grab PC Screen in 150ms #Shorts', description: 'One tap phone capture over LAN.' },
      x: { text: 'One tap phone capture over LAN.' },
    }),
    'utf8'
  );
  // Already-rendered legacy pack skipped by default unless includeRendered=true
  fs.writeFileSync(path.join(pubDir, '01-already-published', 'captions.json'), JSON.stringify({ title: 'Old Pack', x: { text: 'Old' } }), 'utf8');
  fs.writeFileSync(path.join(pubDir, '01-already-published', 'video-16x9.mp4'), 'stub', 'utf8');
  fs.writeFileSync(path.join(pubDir, '01-already-published', 'video-9x16.mp4'), 'stub', 'utf8');

  const store = createConfigStore(path.join(dir, 'data'));
  const app = createPulseServer({
    port: 0,
    store,
    demoMode: false,
    collectFn: async () => ({ ...buildDemoSnapshot('1.0.0'), demoMode: false }),
  });
  const info = await app.listen();
  const mutHeaders = {
    Host: `127.0.0.1:${info.port}`,
    'Content-Type': 'application/json',
    'X-Pulse-Request': '1',
  };

  try {
    // 1. First import brings in 3 multi-hook drafts + 1 unrendered pack = 4 drafts
    const first = await rawHttp({
      port: info.port,
      method: 'POST',
      reqPath: '/api/drafts/import-publish-packs',
      headers: mutHeaders,
      body: JSON.stringify({ publishDir: pubDir }),
    });
    assert.equal(first.status, 200);
    assert.equal(first.json.packsMatched, 2);
    assert.equal(first.json.importedCount, 4);
    assert.equal(first.json.skippedCount, 0);
    assert.equal(first.json.totalDrafts, 4);

    // 2. Second import is 100% idempotent (0 new, 4 skipped)
    const second = await rawHttp({
      port: info.port,
      method: 'POST',
      reqPath: '/api/drafts/import-publish-packs',
      headers: mutHeaders,
      body: JSON.stringify({ publishDir: pubDir }),
    });
    assert.equal(second.status, 200);
    assert.equal(second.json.importedCount, 0);
    assert.equal(second.json.skippedCount, 4);
    assert.equal(second.json.totalDrafts, 4);

    // 3. includeRendered=true imports the rendered pack without duplicating the first 4
    const third = await rawHttp({
      port: info.port,
      method: 'POST',
      reqPath: '/api/drafts/import-publish-packs',
      headers: mutHeaders,
      body: JSON.stringify({ publishDir: pubDir, includeRendered: true }),
    });
    assert.equal(third.status, 200);
    assert.equal(third.json.importedCount, 1);
    assert.equal(third.json.skippedCount, 4);
    assert.equal(third.json.totalDrafts, 5);
  } finally {
    await app.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('OAuth connect UI opens synchronous placeholder tab before await and renders safe DOM fallback link', () => {
  const appJs = fs.readFileSync(path.join(REPO_ROOT, 'ui', 'app.js'), 'utf8');
  const startIdx = appJs.indexOf('async function startOAuthConnect(');
  assert.ok(startIdx > 0, 'startOAuthConnect must exist in ui/app.js');
  const fnSlice = appJs.slice(startIdx, startIdx + 2200);
  const openIdx = fnSlice.indexOf("window.open('about:blank', '_blank')");
  const fetchIdx = fnSlice.indexOf("await apiJson('/api/oauth/start'");
  assert.ok(openIdx > 0 && fetchIdx > 0 && openIdx < fetchIdx, 'window.open placeholder must run synchronously BEFORE await fetch');
  assert.equal(fnSlice.includes('popup.location.href = safeAuthUrl'), true);
  assert.equal(fnSlice.includes('popup.close()'), true);
  assert.equal(appJs.includes('Open Google Consent ->'), true);
  assert.equal(/innerHTML/i.test(fnSlice), false, 'OAuth status fallback must never use innerHTML');
});

test('CLI entrypoint uses LF line endings for macOS/Linux npx compatibility', () => {
  const binBytes = fs.readFileSync(path.join(REPO_ROOT, 'bin', 'boobyte-pulse.mjs'));
  assert.equal(binBytes.includes(0x0d), false, 'bin/boobyte-pulse.mjs must use LF (no CRLF bytes)');
  assert.equal(binBytes.toString('utf8').startsWith('#!/usr/bin/env node\n'), true);
});

test('ui/boobyte-pulse.ico contains all 7 standard Windows scaling sizes and loads cleanly via GDI+', async () => {
  const icoPath = path.join(REPO_ROOT, 'ui', 'boobyte-pulse.ico');
  const buf = fs.readFileSync(icoPath);
  assert.ok(buf.length >= 6 + 7 * 16, 'ICO file must contain at least 7 directory entries');
  assert.equal(buf.readUInt16LE(0), 0, 'ICO reserved word must be 0');
  assert.equal(buf.readUInt16LE(2), 1, 'ICO type must be 1 (icon)');
  const count = buf.readUInt16LE(4);
  assert.ok(count >= 7, `Expected >= 7 ICO frames, found ${count}`);

  const foundSizes = new Set();
  for (let i = 0; i < count; i += 1) {
    const off = 6 + i * 16;
    const width = buf[off] === 0 ? 256 : buf[off];
    const height = buf[off + 1] === 0 ? 256 : buf[off + 1];
    const bytesInRes = buf.readUInt32LE(off + 8);
    const imageOffset = buf.readUInt32LE(off + 12);
    assert.equal(width, height, `ICO frame ${i} must be square (${width}x${height})`);
    assert.ok(bytesInRes > 0, `ICO frame ${i} must have non-zero payload`);
    assert.ok(imageOffset + bytesInRes <= buf.length, `ICO frame ${i} exceeds file length`);

    const sig = buf.subarray(imageOffset, imageOffset + 4);
    const isPng = sig[0] === 0x89 && sig[1] === 0x50 && sig[2] === 0x4e && sig[3] === 0x47;
    const isDib = buf.readUInt32LE(imageOffset) === 40;
    assert.ok(isPng || isDib, `ICO frame ${i} (${width}x${height}) must be valid PNG or BITMAPINFOHEADER DIB`);
    foundSizes.add(width);
  }

  const requiredSizes = [16, 24, 32, 48, 64, 128, 256];
  for (const sz of requiredSizes) {
    assert.equal(foundSizes.has(sz), true, `Missing required Windows ICO size ${sz}x${sz}`);
  }

  if (process.platform === 'win32') {
    const psScript = [
      'Add-Type -AssemblyName System.Drawing',
      '$p = $env:PULSE_TEST_ICO_PATH',
      'foreach ($s in @(16,24,32,48,64,128,256)) {',
      '  $ic = New-Object System.Drawing.Icon($p, (New-Object System.Drawing.Size($s, $s)))',
      '  $bmp = $ic.ToBitmap()',
      '  if ($bmp.Width -le 0 -or $bmp.Height -le 0) { throw "Invalid bitmap at $s" }',
      '  $bmp.Dispose(); $ic.Dispose()',
      '}',
      'Write-Output "GDI_OK_7_SIZES"',
    ].join('; ');
    const gdiOut = await new Promise((resolve, reject) => {
      execFile(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-Command', psScript],
        { env: { ...process.env, PULSE_TEST_ICO_PATH: icoPath }, encoding: 'utf8', timeout: 20000 },
        (err, stdout, stderr) => (err ? reject(new Error(`${err.message}\n${stderr}`)) : resolve(stdout))
      );
    });
    assert.match(gdiOut, /GDI_OK_7_SIZES/);
  }
});

test('fetchGitHub queries 14-day Repo Traffic API when token has access and degrades cleanly with trafficUnavailable when unauthenticated or 403', async () => {
  const baseRepos = [
    { name: 'Pulse', fork: false, archived: false, stargazers_count: 12, forks_count: 2, watchers_count: 5, open_issues_count: 1, pushed_at: '2026-12-29T00:00:00Z' },
    { name: 'JOAT', fork: false, archived: false, stargazers_count: 4, forks_count: 0, watchers_count: 2, open_issues_count: 0, pushed_at: '2026-12-28T00:00:00Z' },
  ];
  const makeBaseMock = (trafficHandler) => async (url) => {
    if (url.endsWith('/users/testorg')) {
      return { ok: true, status: 200, headers: {}, json: { followers: 10 } };
    }
    if (url.includes('/users/testorg/repos')) {
      return { ok: true, status: 200, headers: {}, json: baseRepos };
    }
    if (url.includes('/releases?')) {
      return {
        ok: true,
        status: 200,
        headers: {},
        json: [{ tag_name: 'v1.0.0', draft: false, html_url: 'https://github.com/testorg/Pulse/releases/v1.0.0', published_at: '2026-12-28T00:00:00Z', assets: [{ name: 'setup.exe', download_count: 50 }] }],
      };
    }
    if (url.includes('/traffic/')) {
      return trafficHandler(url);
    }
    return { ok: false, status: 404, headers: {}, json: null };
  };

  // 1. Unauthenticated: zero traffic calls, clean fallback
  let unauthTrafficCalls = 0;
  const unauthRes = await fetchGitHub(
    { github: { owner: 'testorg', repos: [], prRepos: [], crawlerHitsPerAsset: 3 } },
    {},
    { http: makeBaseMock(() => { unauthTrafficCalls += 1; return { ok: false, status: 401, headers: {}, json: {} }; }) }
  );
  assert.equal(unauthRes.ok, true);
  assert.equal(unauthTrafficCalls, 0);
  assert.equal(unauthRes.traffic.available, false);
  assert.equal(unauthRes.traffic.trafficUnavailable, true);
  assert.equal(unauthRes.traffic.reason, 'token_required');
  assert.equal(
    unauthRes.traffic.scopeHint,
    'Use a Fine-Grained PAT: Selected repos + Administration: Read-only + short expiry (zero write access)'
  );
  assert.equal(unauthRes.scopeHint, unauthRes.traffic.scopeHint);
  assert.match(unauthRes.assetHitsNote, /winget/i);

  // 2. Authenticated without push/traffic scope (403): short-circuits after first repo, zero fatal error
  let forbiddenTrafficCalls = 0;
  const forbiddenRes = await fetchGitHub(
    { github: { owner: 'testorg', repos: [], prRepos: [], crawlerHitsPerAsset: 3 } },
    { GITHUB_TOKEN: 'test_readonly_pat' },
    { http: makeBaseMock(() => { forbiddenTrafficCalls += 1; return { ok: false, status: 403, headers: {}, json: { message: 'Must have push access to view repository traffic.' } }; }) }
  );
  assert.equal(forbiddenRes.ok, true);
  assert.equal(forbiddenTrafficCalls, 1);
  assert.equal(forbiddenRes.traffic.available, false);
  assert.equal(forbiddenRes.traffic.trafficUnavailable, true);
  assert.equal(forbiddenRes.traffic.reason, 'push_scope_required');
  assert.equal(
    forbiddenRes.traffic.scopeHint,
    'Use a Fine-Grained PAT: Selected repos + Administration: Read-only + short expiry (zero write access)'
  );

  // 3. Authenticated with push/traffic access: aggregates views, uniques, clones, and merges top referrers
  const okRes = await fetchGitHub(
    { github: { owner: 'testorg', repos: [], prRepos: [], crawlerHitsPerAsset: 3 } },
    { GITHUB_TOKEN: 'test_push_pat' },
    {
      http: makeBaseMock((url) => {
        if (url.includes('/Pulse/traffic/views')) return { ok: true, status: 200, headers: {}, json: { count: 420, uniques: 180 } };
        if (url.includes('/Pulse/traffic/clones')) return { ok: true, status: 200, headers: {}, json: { count: 35, uniques: 21 } };
        if (url.includes('/Pulse/traffic/popular/referrers')) {
          return {
            ok: true,
            status: 200,
            headers: {},
            json: [
              { referrer: 'news.ycombinator.com', count: 200, uniques: 110 },
              { referrer: 'github.com', count: 90, uniques: 45 },
            ],
          };
        }
        if (url.includes('/JOAT/traffic/views')) return { ok: true, status: 200, headers: {}, json: { count: 80, uniques: 40 } };
        if (url.includes('/JOAT/traffic/clones')) return { ok: true, status: 200, headers: {}, json: { count: 10, uniques: 6 } };
        if (url.includes('/JOAT/traffic/popular/referrers')) {
          return {
            ok: true,
            status: 200,
            headers: {},
            json: [
              { referrer: 'news.ycombinator.com', count: 30, uniques: 15 },
              { referrer: 'youtube.com', count: 25, uniques: 20 },
            ],
          };
        }
        return { ok: false, status: 404, headers: {}, json: null };
      }),
    }
  );
  assert.equal(okRes.ok, true);
  assert.equal(okRes.traffic.available, true);
  assert.equal(okRes.traffic.trafficUnavailable, false);
  assert.equal(okRes.traffic.scopeHint, '');
  assert.equal(okRes.scopeHint, '');
  assert.equal(okRes.traffic.views14d, 500);
  assert.equal(okRes.traffic.uniqueVisitors14d, 220);
  assert.equal(okRes.traffic.clones14d, 45);
  assert.equal(okRes.traffic.uniqueCloners14d, 27);
  assert.equal(okRes.stats.trafficUniqueVisitors14d, 220);
  assert.equal(okRes.traffic.topReferrers[0].referrer, 'news.ycombinator.com');
  assert.equal(okRes.traffic.topReferrers[0].uniques, 125);
  assert.equal(okRes.repos.find((r) => r.repo === 'Pulse').traffic.uniqueVisitors14d, 180);
});

test('Honest GitHub Asset Hits labels and subtle Star on GitHub CTA (UI header/footer + CLI banner, strict CSP)', () => {
  const indexHtml = fs.readFileSync(path.join(REPO_ROOT, 'ui', 'index.html'), 'utf8');
  const appJs = fs.readFileSync(path.join(REPO_ROOT, 'ui', 'app.js'), 'utf8');
  const presetsJs = fs.readFileSync(path.join(REPO_ROOT, 'ui', 'milestone-presets.js'), 'utf8');
  const cliJs = fs.readFileSync(path.join(REPO_ROOT, 'bin', 'boobyte-pulse.mjs'), 'utf8');

  // Subtle pure-OLED Star on GitHub links in header, footer, and CLI startup banner
  assert.equal(indexHtml.includes('id="btnStarGithub"'), true);
  assert.equal(indexHtml.includes('id="footerStarGithub"'), true);
  assert.equal(indexHtml.includes('href="https://github.com/BooByteStudio/Pulse"'), true);
  assert.equal(cliJs.includes('Star on GitHub: https://github.com/BooByteStudio/Pulse'), true);

  // Zero misleading "Human Installs" vanity claims anywhere in user-facing UI or share presets
  assert.equal(/Human Installs/i.test(indexHtml), false, 'ui/index.html must not claim bot release hits as Human Installs');
  assert.equal(/Est\.\s*Human Installs|Human Installs on GitHub|'Human:\s*'/i.test(appJs), false, 'ui/app.js must not claim bot release hits as Human Installs');
  assert.equal(appJs.includes('not verified human installs'), true, 'ui/app.js must disclose that release asset counts are not verified human installs');
  assert.equal(indexHtml.includes('GitHub Asset Hits'), true, 'ui/index.html must use honest GitHub Asset Hits label');
  assert.equal(/Human Installs/i.test(presetsJs), false, 'ui/milestone-presets.js must not claim bot release hits as Human Installs');

  // Strict CSP hygiene in ui/index.html (zero inline style or event handlers)
  assert.equal(/<style\b|\bstyle=|\bon[a-z]+\s*=/i.test(indexHtml), false, 'ui/index.html must keep strict CSP without inline styles or handlers');

  // Least-privilege Fine-Grained GitHub PAT guidance in UI Settings and README
  const readmeMd = fs.readFileSync(path.join(REPO_ROOT, 'README.md'), 'utf8');
  for (const [name, content] of [['ui/index.html', indexHtml], ['ui/app.js', appJs], ['README.md', readmeMd]]) {
    assert.equal(content.includes('Fine-Grained'), true, `${name} must recommend a Fine-Grained GitHub PAT`);
    assert.equal(content.includes('Administration: Read-only'), true, `${name} must specify Administration: Read-only`);
    assert.equal(content.includes('Metadata: Read-only'), true, `${name} must specify Metadata: Read-only`);
    assert.equal(/zero.*write/i.test(content), true, `${name} must note zero write access`);
  }
});

test('GET /api/snapshot exposes lightweight zero-PII runtime telemetry for the instrument rail', async () => {
  const dir = makeTempDir();
  const store = createConfigStore(dir);
  const app = createPulseServer({
    port: 0,
    store,
    demoMode: true,
  });
  const info = await app.listen();
  try {
    const res = await rawHttp({
      port: info.port,
      reqPath: '/api/snapshot',
      headers: { Host: `127.0.0.1:${info.port}` },
    });
    assert.equal(res.status, 200);
    assert.equal(res.json.ok, true);
    const rt = res.json.runtime;
    assert.ok(rt && typeof rt === 'object', 'snapshot must include runtime telemetry object');
    assert.equal(rt.host, '127.0.0.1');
    assert.equal(rt.port, info.port);
    assert.equal(rt.zeroDeps, true);
    assert.equal(typeof rt.heapMb, 'number');
    assert.ok(rt.heapMb > 0, 'heapMb should be positive');
    assert.equal(typeof rt.uptimeSec, 'number');
    assert.ok(rt.uptimeSec >= 0);
    assert.equal(rt.nodeVersion, process.version);
    assert.equal(typeof rt.fetchMs, 'number');
    assert.ok(rt.fetchMs >= 1);
    assert.equal(typeof rt.dpapiLocked, 'boolean');
    const rtJson = JSON.stringify(rt);
    assert.equal(/@|Users|token|secret|key/i.test(rtJson), false, 'runtime telemetry must never leak secrets or PII');
  } finally {
    await app.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Precision Instrument UI (Signal Orange #FF4F17 on #000000 OLED), 7 craft touches, OS system fonts, and strict CSP', () => {
  const css = fs.readFileSync(path.join(REPO_ROOT, 'ui', 'styles.css'), 'utf8');
  const html = fs.readFileSync(path.join(REPO_ROOT, 'ui', 'index.html'), 'utf8');
  const js = fs.readFileSync(path.join(REPO_ROOT, 'ui', 'app.js'), 'utf8');

  // 1. Signal Orange on Pure #000000 OLED, zero dark-navy LLM bento surfaces, zero 4-color top stripes
  assert.equal(css.includes('#000000'), true);
  assert.equal(css.includes('#FF4F17'), true);
  assert.equal(css.includes('#FF6B3D'), true);
  assert.equal(css.includes('font-variant-numeric: tabular-nums'), true);
  assert.equal(css.includes('html[data-density="dense"]'), true);
  assert.equal(css.includes('box-shadow: inset 2px 0 0 var(--accent)'), true);
  assert.equal(/#080C14|#070A10|#0C111A|#0c1220|accent-cyan|accent-green|accent-gold/i.test(css), false, 'styles.css must not retain legacy dark-navy or rainbow stripe classes');
  assert.equal(/#080C14|#070B12|#0D1420|#0F1623/i.test(js), false, 'Canvas Flex Card must use pure #000000/#050505 OLED, never dark navy');

  // 2. Strict OS system font stacks ONLY (zero third-party font binaries, zero external font CDNs)
  assert.equal(css.includes("system-ui, -apple-system, 'Segoe UI', sans-serif"), true);
  assert.equal(css.includes("ui-monospace, 'Cascadia Mono', Consolas, monospace"), true);
  assert.equal(/@font-face|fonts\.googleapis|fonts\.gstatic|JetBrains Mono|\bInter\b|\.woff2?|\.ttf/i.test(css), false, 'styles.css must use OS system font stacks only');
  assert.equal(/fonts\.googleapis|fonts\.gstatic/i.test(html), false, 'index.html must not load external font CDNs');
  assert.equal(js.includes('system-ui, -apple-system, "Segoe UI", sans-serif'), true);
  assert.equal(js.includes('ui-monospace, "Cascadia Mono", Consolas, monospace'), true);

  // 3. All 7 custom-coder craft touches present with strict CSP & zero innerHTML
  assert.equal(html.includes('id="cmdPaletteModal"'), true);
  assert.equal(html.includes('id="shortcutsModal"'), true);
  assert.equal(html.includes('id="btnDenseToggle"'), true);
  assert.equal(html.includes('id="btnThemeToggle"'), true);
  assert.equal(html.includes('src="/theme-init.js"'), true);
  assert.equal(html.includes('id="telemetryRail"'), true);
  assert.equal(html.includes('data-copy-curl="/api/snapshot"'), true);
  assert.equal(html.includes('data-copy-json="snapshot"'), true);
  assert.equal(html.includes('id="sparkViews"'), true);
  assert.equal(js.includes('shape-rendering'), true);
  assert.equal(js.includes('crispEdges'), true);
  assert.equal(js.includes('SYNCED ${elapsedMs}ms'), true);
  assert.equal(js.includes('openCommandPalette'), true);
  assert.equal(js.includes('applyDenseMode'), true);
  assert.equal(js.includes('applyTheme'), true);
  assert.equal(js.includes('cycleTheme'), true);
  assert.equal(js.includes('renderTelemetryRail'), true);
  assert.equal(/innerHTML/i.test(js), false, 'ui/app.js must never use innerHTML');
  assert.equal(/<style\b|\bstyle=|\bon[a-z]+\s*=/i.test(html), false, 'ui/index.html must stay 100% strict CSP compliant');

  // 4. All 4 Curated Precision Instrument Theme Presets (Dark OLED + Light Daylight)
  for (const themeName of ['signal-oled', 'daylight-paper', 'lab-ice', 'swiss-mono']) {
    assert.equal(css.includes(`html[data-theme="${themeName}"]`), true, `styles.css must define html[data-theme="${themeName}"]`);
    assert.equal(js.includes(`'${themeName}'`), true, `app.js must support ${themeName}`);
  }
  assert.equal(css.includes('#F8F8F7'), true, 'daylight-paper surface missing');
  assert.equal(css.includes('#D93805'), true, 'daylight-paper high-contrast Signal Orange missing');
  assert.equal(css.includes('#38BDF8'), true, 'lab-ice Instrument Ice accent missing');
  assert.equal(css.includes('#09090B'), true, 'swiss-mono/daylight-paper stark ink missing');
  assert.equal(css.includes('color-scheme: light;'), true, 'light themes must set color-scheme: light');
  const themeInitJs = fs.readFileSync(path.join(REPO_ROOT, 'ui', 'theme-init.js'), 'utf8');
  assert.equal(themeInitJs.includes('boobyte_pulse_theme'), true);
  assert.equal(html.includes('id="btnAccentDaylightPaper"'), true);
  assert.equal(html.includes('id="btnAccentLabIce"'), true);
  assert.equal(html.includes('id="btnAccentSwissMono"'), true);
});

test('server serves zero-flash /theme-init.js with strict CSP and application/javascript', async () => {
  const dir = makeTempDir();
  const store = createConfigStore(dir);
  const app = createPulseServer({ port: 0, store, demoMode: true });
  const info = await app.listen();
  try {
    const res = await rawHttp({
      port: info.port,
      reqPath: '/theme-init.js',
      headers: { Host: `127.0.0.1:${info.port}` },
    });
    assert.equal(res.status, 200);
    assert.match(String(res.headers['content-type']), /application\/javascript/);
    assert.match(String(res.headers['content-security-policy']), /script-src 'self'/);
    assert.equal(res.text.includes('boobyte_pulse_theme'), true);
  } finally {
    await app.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('MCP server enforces strict read-only tools, scrubs OTPs/verify-links/secrets, and handles live loopback + in-process fallback', async () => {
  const dir = makeTempDir();
  const store = createConfigStore(dir);
  try {
    // 1. Verify exact 6 read-only tools and zero write/mutation tools
    assert.deepEqual(
      MCP_TOOLS.map((t) => t.name),
      [
        'pulse_get_snapshot',
        'pulse_get_inbox',
        'pulse_get_showdown',
        'pulse_get_growth',
        'pulse_get_drafts',
        'pulse_get_tech_wire',
      ]
    );
    for (const tool of MCP_TOOLS) {
      assert.equal(tool.annotations?.readOnlyHint, true, `${tool.name} must advertise readOnlyHint=true`);
      assert.equal(tool.annotations?.destructiveHint, false, `${tool.name} must advertise destructiveHint=false`);
      assert.equal(/(?:write|delete|post|reply|update|create|send|save|clear|mutate)/i.test(tool.name), false);
    }

    // 2. Unit-test recursive sanitizer on dirty secrets + OTP + verification link payload
    const dirty = {
      ok: true,
      access_token: 'super_secret_access',
      GMAIL_OAUTH_REFRESH_TOKEN: '1//0g_secret_refresh',
      subject: '849201 is your GitHub verification code',
      snippet: 'Click https://accounts.example.com/verify?token=abc123secret or use Bearer eyJhbGciOiJIUzI1NiJ9.payload.sig with ghp_FakeSecretToken1234567890123456',
      publicUrl: 'https://github.com/BooByteStudio/Pulse',
    };
    const cleaned = sanitizeMcpPayload(dirty);
    const cleanedText = JSON.stringify(cleaned);
    assert.equal('access_token' in cleaned, false);
    assert.equal('GMAIL_OAUTH_REFRESH_TOKEN' in cleaned, false);
    assert.equal(cleanedText.includes('849201'), false);
    assert.equal(cleanedText.includes('abc123secret'), false);
    assert.equal(cleanedText.includes('super_secret_access'), false);
    assert.equal(cleanedText.includes('ghp_FakeSecretToken1234567890123456'), false);
    assert.equal(cleanedText.includes('[REDACTED-OTP]'), true);
    assert.equal(cleanedText.includes('[REDACTED-VERIFY-LINK]'), true);
    assert.equal(cleanedText.includes('[REDACTED-SECRET]'), true);
    assert.equal(cleaned.publicUrl, 'https://github.com/BooByteStudio/Pulse');

    // 3. Dispatcher lifecycle + all 5 tools with simulated dirty loopback inbox payload
    const dispatcher = createMcpDispatcher({
      port: 8791,
      store,
      demoMode: false,
      loopbackFetch: async ({ reqPath }) => {
        if (reqPath.startsWith('/api/inbox')) {
          return {
            ok: true,
            status: 200,
            json: {
              ok: true,
              demoMode: false,
              checkedAt: '2026-12-29T12:00:00Z',
              supportInbox: {
                ok: true,
                readOnly: true,
                counts: { total: 2, p0: 1, p1: 1, p2: 0 },
                items: [
                  {
                    id: 'm1',
                    priority: 'P0',
                    subject: '774921 is your login code',
                    snippet: 'Verify at https://login.example.com/magic?otp=774921&token=xyz999',
                    refresh_token: 'never_expose_me',
                  },
                  {
                    id: 'm2',
                    priority: 'P1',
                    subject: 'Console.dev inquiry',
                    snippet: 'Love BooByte Pulse!',
                  },
                ],
              },
              comments: [{ id: 'c1', platform: 'youtube', text: 'Great release!' }],
            },
          };
        }
        return { ok: false, status: 0, json: null };
      },
      collectFn: async () => ({ ...buildDemoSnapshot('1.0.0'), demoMode: false }),
    });

    const initReply = await dispatcher.handleMessage({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2024-11-05', clientInfo: { name: 'test-client', version: '1.0' } },
    });
    assert.equal(initReply.result.protocolVersion, '2024-11-05');
    assert.equal(initReply.result.serverInfo.name, 'boobyte-pulse');
    assert.ok(initReply.result.capabilities.tools);

    // Notification returns null (never emits a response)
    const notifReply = await dispatcher.handleMessage({ jsonrpc: '2.0', method: 'notifications/initialized' });
    assert.equal(notifReply, null);

    const pingReply = await dispatcher.handleMessage({ jsonrpc: '2.0', id: 2, method: 'ping' });
    assert.deepEqual(pingReply.result, {});

    const listReply = await dispatcher.handleMessage({ jsonrpc: '2.0', id: 3, method: 'tools/list' });
    assert.equal(listReply.result.tools.length, 6);

    // pulse_get_inbox filters P0 and strictly redacts OTP + magic link + refresh_token
    const inboxReply = await dispatcher.handleMessage({
      jsonrpc: '2.0',
      id: 4,
      method: 'tools/call',
      params: { name: 'pulse_get_inbox', arguments: { priority: 'P0', limit: 5 } },
    });
    assert.equal(inboxReply.result.isError, false);
    const inboxText = inboxReply.result.content[0].text;
    assert.equal(inboxText.includes('774921'), false, 'MCP inbox must leak zero OTP digits');
    assert.equal(inboxText.includes('xyz999'), false, 'MCP inbox must leak zero verification link tokens');
    assert.equal(inboxText.includes('never_expose_me'), false, 'MCP inbox must strip secret fields');
    const inboxJson = JSON.parse(inboxText);
    assert.equal(inboxJson.supportInbox.items.length, 1);
    assert.equal(inboxJson.supportInbox.items[0].priority, 'P0');

    // pulse_get_showdown sorts cleanly by chosen platform column
    const sdReply = await dispatcher.handleMessage({
      jsonrpc: '2.0',
      id: 5,
      method: 'tools/call',
      params: { name: 'pulse_get_showdown', arguments: { sortBy: 'tt' } },
    });
    const sdJson = JSON.parse(sdReply.result.content[0].text);
    assert.equal(sdJson.sortBy, 'tt');
    assert.ok(sdJson.rows.length >= 2);
    assert.ok((sdJson.rows[0].byPlatform.tiktok?.views || 0) >= (sdJson.rows[1].byPlatform.tiktok?.views || 0));

    // Unknown tool & unknown method error codes
    const badTool = await dispatcher.handleMessage({
      jsonrpc: '2.0',
      id: 6,
      method: 'tools/call',
      params: { name: 'pulse_delete_everything', arguments: {} },
    });
    assert.equal(badTool.error.code, -32602);

    const badMethod = await dispatcher.handleMessage({ jsonrpc: '2.0', id: 7, method: 'resources/write' });
    assert.equal(badMethod.error.code, -32601);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('CLI --mcp --demo speaks pure JSON-RPC 2.0 over stdio across all 6 read-only tools with zero stdout pollution', async () => {
  const dir = makeTempDir();
  const binPath = path.join(REPO_ROOT, 'bin', 'boobyte-pulse.mjs');
  try {
    const child = spawn(process.execPath, [binPath, '--mcp', '--demo', '--data-dir', dir], {
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });

    let stdoutBuf = '';
    let stderrBuf = '';
    child.stdout.on('data', (d) => { stdoutBuf += d.toString('utf8'); });
    child.stderr.on('data', (d) => { stderrBuf += d.toString('utf8'); });

    const requests = [
      { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05' } },
      { jsonrpc: '2.0', method: 'notifications/initialized' },
      { jsonrpc: '2.0', id: 2, method: 'tools/list' },
      { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'pulse_get_snapshot', arguments: { demo: true } } },
      { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'pulse_get_inbox', arguments: { priority: 'all', limit: 10 } } },
      { jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'pulse_get_showdown', arguments: { sortBy: 'total' } } },
      { jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'pulse_get_growth', arguments: {} } },
      { jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'pulse_get_drafts', arguments: {} } },
      { jsonrpc: '2.0', id: 8, method: 'tools/call', params: { name: 'pulse_get_tech_wire', arguments: { limit: 6 } } },
    ];
    child.stdin.end(requests.map((r) => JSON.stringify(r)).join('\n') + '\n');

    const exitCode = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        child.kill();
        reject(new Error(`MCP stdio child timed out. stderr=${stderrBuf}`));
      }, 14000);
      child.on('error', (err) => { clearTimeout(timer); reject(err); });
      child.on('close', (code) => { clearTimeout(timer); resolve(code); });
    });

    assert.equal(exitCode, 0, `Expected exit 0, got ${exitCode}. stderr=${stderrBuf}`);
    assert.equal(stderrBuf.trim(), '', `Expected STDERR_CLEAN=true, got stderr=${stderrBuf}`);
    const lines = stdoutBuf.trim().split(/\r?\n/).filter(Boolean);
    assert.equal(lines.length, 8, `Expected 8 JSON-RPC responses (no banner, no notif reply), got ${lines.length}`);

    const parsed = lines.map((line) => JSON.parse(line));
    assert.deepEqual(parsed.map((p) => p.id), [1, 2, 3, 4, 5, 6, 7, 8]);
    assert.equal(parsed[0].result.serverInfo.name, 'boobyte-pulse');
    assert.equal(parsed[0].result.serverInfo.version, '1.1.1');
    assert.equal(parsed[1].result.tools.length, 6);
    for (let i = 2; i < 8; i += 1) {
      assert.equal(parsed[i].result.isError, false);
      const bodyObj = JSON.parse(parsed[i].result.content[0].text);
      assert.equal(bodyObj.ok, true);
    }

    // Verify UI & README expose MCP config copy and --mcp docs
    const html = fs.readFileSync(path.join(REPO_ROOT, 'ui', 'index.html'), 'utf8');
    const js = fs.readFileSync(path.join(REPO_ROOT, 'ui', 'app.js'), 'utf8');
    const readme = fs.readFileSync(path.join(REPO_ROOT, 'README.md'), 'utf8');
    assert.equal(html.includes('id="btnCopyMcpConfig"'), true);
    assert.equal(js.includes('MCP_CLIENT_CONFIG_SNIPPET'), true);
    assert.equal(js.includes('--mcp'), true);
    assert.equal(readme.includes('npx'), true);
    assert.equal(readme.includes('--mcp'), true);
    assert.equal(readme.includes('pulse_get_snapshot'), true);
    assert.equal(readme.includes('pulse_get_inbox'), true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('v1.1.1 release manifest (package.json, server.json, CHANGELOG.md) and Local AI / MCP Quick-Connect stay intact and CSP-safe', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));
  assert.equal(pkg.version, '1.1.1');
  assert.equal(pkg.mcpName, 'io.github.BooByteStudio/boobyte-pulse');
  assert.deepEqual(pkg.dependencies, {});
  assert.equal(pkg.files.includes('server.json'), true);
  assert.equal(pkg.files.includes('CHANGELOG.md'), true);

  const serverManifestPath = path.join(REPO_ROOT, 'server.json');
  assert.equal(fs.existsSync(serverManifestPath), true, 'server.json must exist at repo root');
  const srv = JSON.parse(fs.readFileSync(serverManifestPath, 'utf8'));
  assert.equal(srv.$schema, 'https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json');
  assert.equal(srv.name, pkg.mcpName);
  assert.equal(srv.title, 'BooByte Pulse');
  assert.ok(srv.description.length > 0 && srv.description.length <= 100, 'server.json description must be <= 100 chars');
  assert.equal(srv.version, pkg.version);
  assert.equal(srv.repository?.url, 'https://github.com/BooByteStudio/Pulse');
  assert.equal(srv.repository?.source, 'github');
  assert.equal(srv.packages?.[0]?.registryType, 'npm');
  assert.equal(srv.packages?.[0]?.identifier, 'boobyte-pulse');
  assert.equal(srv.packages?.[0]?.version, pkg.version);
  assert.equal(srv.packages?.[0]?.transport?.type, 'stdio');
  assert.equal(srv.packages?.[0]?.packageArguments?.[0]?.value, '--mcp');

  const changelogPath = path.join(REPO_ROOT, 'CHANGELOG.md');
  assert.equal(fs.existsSync(changelogPath), true, 'CHANGELOG.md must exist at repo root');
  const changelog = fs.readFileSync(changelogPath, 'utf8');
  assert.equal(changelog.includes('## [1.1.1] - 2026-12-30'), true);
  assert.equal(changelog.includes('## [1.1.0] - 2026-12-30'), true);
  assert.equal(changelog.includes('- Unreleased'), false);
  assert.equal(changelog.includes('## [1.0.0] - 2026-12-28'), true);
  assert.equal(changelog.includes('GitHub Asset Hits'), true);
  assert.equal(changelog.includes('Administration: Read-only'), true);
  assert.equal(changelog.includes('Signal OLED'), true);
  assert.equal(changelog.includes('--mcp'), true);
  assert.equal(/[\u2013\u2014]/.test(changelog), false, 'CHANGELOG.md must contain zero em/en dashes');

  const html = fs.readFileSync(path.join(REPO_ROOT, 'ui', 'index.html'), 'utf8');
  const js = fs.readFileSync(path.join(REPO_ROOT, 'ui', 'app.js'), 'utf8');
  const readme = fs.readFileSync(path.join(REPO_ROOT, 'README.md'), 'utf8');

  assert.equal(html.includes('id="btnSettingsCopyMcpStd"'), true);
  assert.equal(html.includes('id="btnSettingsCopyMcpOpenCode"'), true);
  assert.equal(html.includes('id="btnSettingsCopyCurl"'), true);
  assert.equal(js.includes('OPENCODE_MCP_CONFIG_SNIPPET'), true);
  assert.equal(js.includes("type: 'local'"), true);
  assert.equal(js.includes('copy-mcp-opencode'), true);
  assert.equal(readme.includes('opencode.json'), true);
  assert.equal(readme.includes('CHANGELOG.md'), true);
  const topFold = readme.split('\n').slice(0, 35).join('\n');
  assert.equal(topFold.includes('npx -y boobyte-pulse --mcp'), true, 'README top fold must highlight npx -y boobyte-pulse --mcp');
  assert.equal(topFold.includes('npx -y boobyte-pulse --demo'), true, 'README top fold must highlight demo mode');
  assert.equal(topFold.includes('0 runtime npm dependencies'), true, 'README top fold must highlight 0 runtime deps');
  assert.equal(topFold.includes('OTP_LEAK_COUNT=0'), true, 'README top fold must highlight OTP_LEAK_COUNT=0');
  assert.equal(topFold.includes('Administration: Read-only'), true, 'README top fold must highlight Fine-Grained PAT');
  assert.equal(topFold.includes('AGPL-3.0-only'), true, 'README top fold must highlight AGPL-3.0-only');
  assert.equal(topFold.includes('4 Precision Instrument themes'), true, 'README top fold must highlight 4 themes');
  assert.equal(/<style\b|\bstyle=|\bon[a-z]+\s*=/i.test(html), false);
  assert.equal(/innerHTML/i.test(js), false);
});

test('v1.1.1 stranger-first fixes: parallel GitHub traffic + 10s timeout, P0/P1 Gmail pinning beyond window, Live README SVG snippet, OS light auto-detect, collapsible Showdown, post-aha Star toast & ecosystem cross-link', async () => {
  // 1. GitHub provider timeout budget raised to 10000ms + concurrent traffic fetching across repos 2..N
  assert.equal(DEFAULT_GITHUB_TIMEOUT_MS, 10000);
  const repos4 = ['Pulse', 'ThreadDrift', 'JOAT', 'FireFly'].map((name, i) => ({
    name,
    fork: false,
    archived: false,
    stargazers_count: 20 - i,
    forks_count: 1,
    watchers_count: 1,
    open_issues_count: 0,
    pushed_at: '2026-12-30T00:00:00Z',
  }));
  let inFlightTraffic = 0;
  let maxInFlightTraffic = 0;
  const ghParallel = await fetchGitHub(
    { github: { owner: 'testorg', repos: [], prRepos: [], crawlerHitsPerAsset: 3 } },
    { GITHUB_TOKEN: 'test_parallel_pat' },
    {
      http: async (url) => {
        if (url.endsWith('/users/testorg')) return { ok: true, status: 200, headers: {}, json: { followers: 5 } };
        if (url.includes('/users/testorg/repos')) return { ok: true, status: 200, headers: {}, json: repos4 };
        if (url.includes('/releases?')) return { ok: true, status: 200, headers: {}, json: [] };
        if (url.includes('/traffic/')) {
          inFlightTraffic += 1;
          if (inFlightTraffic > maxInFlightTraffic) maxInFlightTraffic = inFlightTraffic;
          await new Promise((r) => setTimeout(r, 25));
          inFlightTraffic -= 1;
          if (url.endsWith('/views')) return { ok: true, status: 200, headers: {}, json: { count: 10, uniques: 4 } };
          if (url.endsWith('/clones')) return { ok: true, status: 200, headers: {}, json: { count: 2, uniques: 1 } };
          if (url.endsWith('/referrers')) return { ok: true, status: 200, headers: {}, json: [{ referrer: 'github.com', count: 5, uniques: 2 }] };
        }
        return { ok: false, status: 404, headers: {}, json: null };
      },
    }
  );
  assert.equal(ghParallel.ok, true);
  assert.equal(ghParallel.traffic.available, true);
  assert.equal(ghParallel.traffic.uniqueVisitors14d, 16);
  assert.ok(maxInFlightTraffic >= 3, `Expected parallel GitHub traffic wave (maxInFlight >= 3), got ${maxInFlightTraffic}`);

  // 2. Gmail Support Inbox pins unresolved P0 and P1 items beyond the newest-N window (and ignores extra NOISE)
  assert.equal(PINNED_PRIORITY_GMAIL_QUERY.includes('from:dnb.com'), true);
  assert.equal(PINNED_PRIORITY_GMAIL_QUERY.includes('from:mailer-daemon'), true);
  const pinnedRes = await fetchGmailSupportInbox(
    {},
    { GOOGLE_OAUTH_CLIENT_ID: 'cid', GMAIL_OAUTH_REFRESH_TOKEN: 'rtok' },
    {
      maxResults: 2,
      http: async (url) => {
        if (url.includes('oauth2.googleapis.com/token')) {
          return { ok: true, status: 200, json: { access_token: 'tok', expires_in: 3600 } };
        }
        if (url.includes('/users/me/messages?')) {
          if (url.includes('in%3Ainbox')) {
            return { ok: true, status: 200, json: { messages: [{ id: 'recent_1' }, { id: 'recent_2' }] } };
          }
          return { ok: true, status: 200, json: { messages: [{ id: 'old_p0' }, { id: 'old_p1_bounce' }, { id: 'old_noise' }] } };
        }
        const fixtures = {
          recent_1: { from: 'promo@shop.example', subject: 'Weekly Sale', snippet: 'Deals', labelIds: ['CATEGORY_PROMOTIONS'], internalDate: '1798600000000' },
          recent_2: { from: 'promo2@shop.example', subject: 'Another Sale', snippet: 'Deals 2', labelIds: ['CATEGORY_PROMOTIONS'], internalDate: '1798590000000' },
          old_p0: { from: 'verify@iresearch.dnb.com', subject: 'D-U-N-S TruePic Action Required', snippet: 'Complete verification', labelIds: ['SPAM', 'UNREAD'], internalDate: '1798100000000' },
          old_p1_bounce: { from: 'Mail Delivery Subsystem <mailer-daemon@googlemail.com>', subject: 'Delivery Status Notification (Failure)', snippet: 'Address not found', labelIds: ['INBOX', 'UNREAD'], internalDate: '1798050000000' },
          old_noise: { from: 'bot@example.org', subject: 'Successfully published foo@1.0.0', snippet: 'Routine', labelIds: ['INBOX'], internalDate: '1798000000000' },
        };
        for (const [id, fx] of Object.entries(fixtures)) {
          if (url.includes(`/messages/${id}?`)) {
            return {
              ok: true,
              status: 200,
              json: {
                id,
                threadId: `t_${id}`,
                labelIds: fx.labelIds,
                internalDate: fx.internalDate,
                snippet: fx.snippet,
                payload: { headers: [{ name: 'From', value: fx.from }, { name: 'Subject', value: fx.subject }] },
              },
            };
          }
        }
        return { ok: false, status: 404, json: null };
      },
    }
  );
  assert.equal(pinnedRes.ok, true);
  assert.equal(pinnedRes.counts.p0, 1);
  assert.equal(pinnedRes.counts.p1, 1);
  assert.equal(pinnedRes.counts.pinnedBeyondWindow, 2);
  assert.equal(pinnedRes.items.some((i) => i.id === 'old_p0' && i.pinnedBeyondWindow === true), true);
  assert.equal(pinnedRes.items.some((i) => i.id === 'old_p1_bounce' && i.category === 'Outreach Bounce' && i.pinnedBeyondWindow === true), true);
  assert.equal(pinnedRes.items.some((i) => i.id === 'old_noise'), false, 'Extra NOISE from pinned query must not clutter inbox');

  // 3. Live README SVG <picture> auto-switching Light/Dark snippet
  const demo = buildDemoSnapshot('1.1.1');
  const svgSnippet = buildMilestoneSnippet(demo, { preset: 'overview' }, 'svg');
  assert.equal(svgSnippet.includes('<picture>'), true);
  assert.equal(svgSnippet.includes('prefers-color-scheme: dark'), true);
  assert.equal(svgSnippet.includes('prefers-color-scheme: light'), true);
  assert.equal(svgSnippet.includes('https://boobyte.com/card/northwind-tools/sqlite-diff.svg?npm=sqlite-diff&theme=signal-oled'), true);
  assert.equal(svgSnippet.includes('https://boobyte.com/card/northwind-tools/sqlite-diff.svg?npm=sqlite-diff&theme=daylight-paper'), true);
  assert.equal(/[\u2013\u2014]/.test(svgSnippet), false);

  // 4. OS light-mode auto-detect, collapsible empty Video Showdown, post-aha Star toast, and ecosystem cross-link
  const themeInit = fs.readFileSync(path.join(REPO_ROOT, 'ui', 'theme-init.js'), 'utf8');
  const html = fs.readFileSync(path.join(REPO_ROOT, 'ui', 'index.html'), 'utf8');
  const js = fs.readFileSync(path.join(REPO_ROOT, 'ui', 'app.js'), 'utf8');
  const readme = fs.readFileSync(path.join(REPO_ROOT, 'README.md'), 'utf8');

  assert.equal(themeInit.includes('(prefers-color-scheme: light)'), true);
  assert.equal(themeInit.includes("'daylight-paper'"), true);
  assert.equal(js.includes('shouldCollapseBelowReleases'), true);
  assert.equal(js.includes('releasesPanel.after(showdownPanel)'), true);
  assert.equal(js.includes('showPostAhaStarToast'), true);
  assert.equal(html.includes('id="btnSnippetSvg"'), true);
  assert.equal(html.includes('https://boobyte.com/pricing'), true);
  assert.equal(html.includes('ThreadDrift'), true);
  assert.equal(html.includes('$29.99'), true);
  assert.equal(readme.includes('https://boobyte.com/pricing'), true);
  assert.equal(readme.includes('ThreadDrift'), true);
  assert.equal(readme.includes('$29.99'), true);
  assert.equal(/<style\b|\bstyle=|\bon[a-z]+\s*=/i.test(html), false);
  assert.equal(/innerHTML/i.test(js), false);
});

test('repository hygiene and anti-slop guard: zero em/en dashes, zero secrets, zero buzzword copy', () => {
  const skipDirs = new Set(['node_modules', '.git', 'release', 'docs']);
  const checkExts = new Set(['.mjs', '.js', '.html', '.css', '.svg', '.md', '.json', '.ps1', '.txt', '.yml']);
  const offenders = [];

  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (skipDirs.has(entry.name)) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (checkExts.has(path.extname(entry.name).toLowerCase()) || entry.name === 'LICENSE') {
        const text = fs.readFileSync(full, 'utf8');
        const relPath = path.relative(REPO_ROOT, full).replace(/\\/g, '/');
        if (/[\u2013\u2014]/.test(text)) {
          offenders.push(`em/en-dash in ${relPath}`);
        }
        if (relPath !== 'test/pulse-engine.test.mjs') {
          if (/(?:ghp_[A-Za-z0-9]{20,}|EAA[A-Za-z0-9]{30,}|AIza[A-Za-z0-9_-]{30,}|sk_live_[A-Za-z0-9]+|C:\\Users\\[A-Za-z0-9._-]+|@gmail\.com)/i.test(text)) {
            offenders.push(`secret/personal pattern in ${relPath}`);
          }
          if (/\bcockpit\b/i.test(text)) {
            offenders.push(`cockpit buzzword in ${relPath}`);
          }
          if (/telemetry snapshot|build-in-public telemetry|local-first telemetry|indieforge/i.test(text)) {
            offenders.push(`slop phrase in ${relPath}`);
          }
        }
      }
    }
  }

  walk(REPO_ROOT);
  assert.deepEqual(offenders, []);
});

test('gmail classifier demotes Product Hunt vote-ring spam, cold scrapers, and Mercury promos to NOISE while keeping real banking and customer emails prioritized', () => {
  const voteRing1 = classifySupportEmail({
    from: 'Upvote Network <hello@upvote.site>',
    to: 'support@boobyte.com',
    subject: 'BooByte Pulse ranking momentum on Product Hunt',
    snippet: 'We can boost your Product Hunt launch today',
    labelIds: ['INBOX'],
  });
  assert.equal(voteRing1.priority, 'NOISE');
  assert.equal(voteRing1.category, 'PH Vote-Ring / Launch Spam');

  const voteRing2 = classifySupportEmail({
    from: '"Upvotes @ LaunchPact" <ammar@launchpact.io>',
    to: 'support@boobyte.com',
    subject: '126 founders could upvote BooByte Pulse today',
    snippet: 'Join our founder upvote group',
    labelIds: ['INBOX'],
  });
  assert.equal(voteRing2.priority, 'NOISE');

  const coldLead = classifySupportEmail({
    from: 'Jordan <jordan@studytoolguide.com>',
    to: 'support@boobyte.com',
    subject: 'BooByte Pulse - right person?',
    snippet: 'Quick note about your launch',
    labelIds: ['INBOX'],
  });
  assert.equal(coldLead.priority, 'NOISE');

  const coldSeo = classifySupportEmail({
    from: 'Nora from Auspia <nora@auspiacompass.com>',
    to: 'support@boobyte.com',
    subject: 'Search intents around local analytics dashboards',
    snippet: 'We mapped search intent for your category',
    labelIds: ['INBOX'],
  });
  assert.equal(coldSeo.priority, 'NOISE');

  const phPitch1 = classifySupportEmail({
    from: 'Ivan from PeerPush <ip@peerpushhq.com>',
    to: 'support@boobyte.com',
    subject: 'BooByte Pulse and PeerPush',
    snippet: 'List your launch on PeerPush',
    labelIds: ['INBOX'],
  });
  assert.equal(phPitch1.priority, 'NOISE');

  const phPitch2 = classifySupportEmail({
    from: 'David from KrispiTech <david@krispitech.com>',
    to: 'support@boobyte.com',
    subject: 'Just upvoted your launch - BooByte Pulse',
    snippet: 'Loved your Product Hunt launch, want to book a call?',
    labelIds: ['INBOX'],
  });
  assert.equal(phPitch2.priority, 'NOISE');

  const phPitch3 = classifySupportEmail({
    from: 'Nadeem Shaikh <nadeem@superemployee.co>',
    to: 'support@boobyte.com',
    subject: 'BooByte Pulse, explained in 30 seconds',
    snippet: 'We make explainer videos for Product Hunt launches',
    labelIds: ['INBOX'],
  });
  assert.equal(phPitch3.priority, 'NOISE');

  const mercuryPromo = classifySupportEmail({
    from: 'The Mercury Team <no-reply@mercury.com>',
    to: 'support@boobyte.com',
    subject: 'Pay and get paid in one place',
    snippet: 'Simplify your finances with Mercury',
    labelIds: ['CATEGORY_PROMOTIONS'],
  });
  assert.equal(mercuryPromo.priority, 'NOISE');
  assert.equal(mercuryPromo.category, 'Promotions');

  const mercuryUrgent = classifySupportEmail({
    from: 'The Mercury Team <no-reply@mercury.com>',
    to: 'support@boobyte.com',
    subject: 'Action required: verify your account beneficial owner details',
    snippet: 'Please confirm your identity verification to avoid a payout pause',
    labelIds: ['INBOX'],
  });
  assert.equal(mercuryUrgent.priority, 'P0');

  const spamSupport = classifySupportEmail({
    from: 'Random Bot <bot@example.org>',
    to: 'support@boobyte.com',
    subject: 'Hello friend',
    snippet: 'Random unsolicited message',
    labelIds: ['SPAM'],
  });
  assert.equal(spamSupport.priority, 'NOISE');

  const realCustomer = classifySupportEmail({
    from: 'Alex Dev <alex@example.com>',
    to: 'support@boobyte.com',
    subject: 'Need help finding my license key',
    snippet: 'I bought JOAT Pro and did not see my key in inbox',
    labelIds: ['INBOX'],
  });
  assert.equal(realCustomer.priority, 'P2');
});

test('OTP prefix/spaced codes (123 456, G-123456, g-123938) and default-deny URL allowlist strip opaque tracking redirects', () => {
  // Prefixed & spaced OTP variants (case-insensitive G-123456 / g-123938 even without surrounding OTP context)
  assert.equal(redactOtpCodes('Your code is 123 456', 'verification code'), 'Your code is [REDACTED-OTP]');
  assert.equal(redactOtpCodes('G-123456 is your Google verification code'), '[REDACTED-OTP] is your Google verification code');
  assert.equal(redactOtpCodes('google sign-in code g-123938'), 'google sign-in code [REDACTED-OTP]');
  assert.equal(redactOtpCodes('Snippet truncated: g-654321'), 'Snippet truncated: [REDACTED-OTP]');
  assert.equal(redactOtpCodes('Enter OTP-9381 to continue', 'one-time passcode'), 'Enter [REDACTED-OTP] to continue');
  assert.equal(redactOtpCodes('Enter a-482910 to sign in', 'login code'), 'Enter [REDACTED-OTP] to sign in');
  assert.equal(redactOtpCodes('Code: 12 34 56', 'login code'), 'Code: [REDACTED-OTP]');

  // Default-deny URL allowlist: opaque email tracking redirect URLs (SendGrid, AWS SES, Mailgun, Postmark) are stripped
  const payload = sanitizeMcpPayload({
    subject: 'Your sign-in link',
    snippet: [
      'Click https://u12345.ct.sendgrid.net/ls/click?upn=OpaqueTokenPayload999',
      'or https://r.awstrack.me/L0/https:%2F%2Fauth.example.test/OpaqueAwsToken',
      'or https://email.mg.vendor.io/c/eJx8821',
      'or https://click.pstmrk.it/3s/opaque-reset-payload to continue.',
    ].join(' '),
    safeRepo: 'https://github.com/BooByteStudio/Pulse',
    allowlistedVerify: 'https://github.com/login/verify?code=999888',
  });
  assert.equal(payload.snippet.includes('sendgrid.net'), false);
  assert.equal(payload.snippet.includes('awstrack.me'), false);
  assert.equal(payload.snippet.includes('vendor.io'), false);
  assert.equal(payload.snippet.includes('pstmrk.it'), false);
  assert.equal(payload.snippet.includes('OpaqueTokenPayload999'), false);
  assert.equal(payload.snippet.includes('OpaqueAwsToken'), false);
  assert.equal(payload.snippet.includes('[REDACTED-URL]'), true);
  assert.equal(payload.safeRepo, 'https://github.com/BooByteStudio/Pulse');
  assert.equal(payload.allowlistedVerify, '[REDACTED-VERIFY-LINK]');
});

test('HN red-team localhost hardening: strict Host allowlist (incl. [::1]), Origin/Referer/Sec-Fetch-Site, TRACE 405, and CORP', async () => {
  const dir = makeTempDir('boobyte-pulse-sec-');
  const store = createConfigStore(dir);
  const app = createPulseServer({
    port: 0,
    store,
    demoMode: true,
    collectFn: async () => buildDemoSnapshot('1.1.1'),
  });
  const info = await app.listen();
  const baseMut = {
    Host: `127.0.0.1:${info.port}`,
    'Content-Type': 'application/json',
    'X-Pulse-Request': '1',
  };

  try {
    // 1. DNS-rebinding & hostile Host variations must return HTTP 403 + Connection: close
    for (const hostileHost of [
      'evil.attacker.com',
      `evil.attacker.com:${info.port}`,
      `localhost.evil.com:${info.port}`,
      `127.0.0.1.nip.io:${info.port}`,
      `localhost.:${info.port}`,
    ]) {
      const r = await rawHttp({ port: info.port, reqPath: '/api/health', headers: { Host: hostileHost } });
      assert.equal(r.status, 403, `Expected 403 for hostile Host=${hostileHost}`);
      assert.equal(String(r.headers.connection || '').toLowerCase(), 'close');
    }

    // 2. Allowed loopback Host values: 127.0.0.1, localhost, and [::1]
    for (const okHost of [`127.0.0.1:${info.port}`, `localhost:${info.port}`, `[::1]:${info.port}`]) {
      const r = await rawHttp({ port: info.port, reqPath: '/api/health', headers: { Host: okHost } });
      assert.equal(r.status, 200, `Expected 200 for allowed Host=${okHost}`);
      assert.equal(r.headers['cross-origin-resource-policy'], 'same-origin');
      assert.equal('access-control-allow-origin' in r.headers, false);
      assert.match(String(r.headers['permissions-policy'] || ''), /camera=\(\)/);
    }

    // 3. IPv6 [::1] same-origin mutation passes
    const ipv6Mut = await rawHttp({
      port: info.port,
      method: 'POST',
      reqPath: '/api/mark-seen',
      headers: {
        Host: `[::1]:${info.port}`,
        Origin: `http://[::1]:${info.port}`,
        'Sec-Fetch-Site': 'same-origin',
        'Content-Type': 'application/json',
        'X-Pulse-Request': '1',
      },
      body: '{}',
    });
    assert.equal(ipv6Mut.status, 200);

    // 4. Origin: null (sandboxed iframe / file://) blocked on mutation
    const nullOrigin = await rawHttp({
      port: info.port,
      method: 'POST',
      reqPath: '/api/mark-seen',
      headers: { ...baseMut, Origin: 'null' },
      body: '{}',
    });
    assert.equal(nullOrigin.status, 403);

    // 5. Foreign Referer blocked on mutation
    const badReferer = await rawHttp({
      port: info.port,
      method: 'POST',
      reqPath: '/api/mark-seen',
      headers: { ...baseMut, Referer: 'https://evil.attacker.com/csrf.html' },
      body: '{}',
    });
    assert.equal(badReferer.status, 403);

    // 6. Sec-Fetch-Site cross-site and same-site blocked on mutation
    for (const badSite of ['cross-site', 'same-site', 'bogus']) {
      const r = await rawHttp({
        port: info.port,
        method: 'POST',
        reqPath: '/api/mark-seen',
        headers: { ...baseMut, 'Sec-Fetch-Site': badSite },
        body: '{}',
      });
      assert.equal(r.status, 403, `Expected 403 for mutating Sec-Fetch-Site=${badSite}`);
    }

    // 7. Cross-site GET /api/* blocked (stops XS-Leaks), while same-origin and direct none pass
    const xsRead = await rawHttp({
      port: info.port,
      reqPath: '/api/snapshot',
      headers: { Host: `127.0.0.1:${info.port}`, 'Sec-Fetch-Site': 'cross-site' },
    });
    assert.equal(xsRead.status, 403);

    const xsOriginRead = await rawHttp({
      port: info.port,
      reqPath: '/api/inbox',
      headers: { Host: `127.0.0.1:${info.port}`, Origin: 'https://evil.attacker.com' },
    });
    assert.equal(xsOriginRead.status, 403);

    const okDirectRead = await rawHttp({
      port: info.port,
      reqPath: '/api/snapshot',
      headers: { Host: `127.0.0.1:${info.port}`, 'Sec-Fetch-Site': 'none' },
    });
    assert.equal(okDirectRead.status, 200);

    // 8. TRACE method blocked with 405
    const traceRes = await rawHttp({
      port: info.port,
      method: 'TRACE',
      reqPath: '/api/health',
      headers: { Host: `127.0.0.1:${info.port}` },
    });
    assert.equal(traceRes.status, 405);
  } finally {
    await app.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('deep scrubber hardening: percent-encoded redirects, HTML-entity links, Markdown wrappers, zero-width & hyphenated OTPs, and JWT/Base64 tokens', () => {
  // 1. Zero-width-character-split & HTML-entity-split OTPs + hyphenated/box-spaced OTPs
  assert.equal(
    redactOtpCodes('Your verification code is 1\u200b2\u200b3\u200b4\u200b5\u200b6'),
    'Your verification code is [REDACTED-OTP]'
  );
  assert.equal(
    redactOtpCodes('Enter G\u200b-\u200b1\u200b2\u200b3\u200b4\u200b5\u200b6 now'),
    'Enter [REDACTED-OTP] now'
  );
  assert.equal(
    redactOtpCodes('verif\u200bication code: 1&#8203;2&#8203;3&#8203;4&#8203;5&#8203;6'),
    'verification code: [REDACTED-OTP]'
  );
  assert.equal(
    redactOtpCodes('Your login code is 123-456 (expires in 10m in 2026)'),
    'Your login code is [REDACTED-OTP] (expires in 10m in 2026)'
  );
  assert.equal(
    redactOtpCodes('Use code 1 2 3 4 5 6 or 12-34-56 for PR #520892'),
    'Use code [REDACTED-OTP] or [REDACTED-OTP] for PR #520892'
  );
  assert.equal(
    redactOtpCodes('Google code G-123-456'),
    'Google code [REDACTED-OTP]'
  );

  // 2. Percent-encoded reset redirects (standalone AND nested open-redirect inside allowlisted host)
  const pct1 = scrubSensitiveText('Reset via https%3A%2F%2Fauth.example.com%2Freset%3Ftoken%3DsecretReset999 now.');
  assert.equal(pct1.includes('secretReset999'), false);
  assert.equal(pct1.includes('auth.example.com'), false);
  assert.equal(pct1.includes('[REDACTED-VERIFY-LINK]'), true);

  const pctNested = scrubSensitiveText(
    'Open https://github.com/redirect?next=https%3A%2F%2Fevil.example%2Fverify%3Fcode%3D847291'
  );
  assert.equal(pctNested.includes('847291'), false);
  assert.equal(pctNested.includes('evil.example'), false);
  assert.equal(pctNested.includes('[REDACTED-VERIFY-LINK]'), true);

  // 3. HTML-entity-obfuscated links (decimal, hex, named, and double-encoded)
  const ent1 = scrubSensitiveText('Click https&#58;&#47;&#47;evil.example&#47;reset&#63;token&#61;entSecret123');
  assert.equal(ent1.includes('entSecret123'), false);
  assert.equal(ent1.includes('evil.example'), false);
  assert.equal(ent1.includes('[REDACTED-VERIFY-LINK]'), true);

  const ent2 = scrubSensitiveText('Go to https&colon;&sol;&sol;tracker.example/c/opaque999 and https&amp;#58;//evil.test/confirm?code=555111');
  assert.equal(ent2.includes('opaque999'), false);
  assert.equal(ent2.includes('555111'), false);
  assert.equal(ent2.includes('[REDACTED-URL]'), true);
  assert.equal(ent2.includes('[REDACTED-VERIFY-LINK]'), true);

  // 4. Markdown link wrappers (malicious stripped cleanly; safe allowlisted links incl. boobyte.itch.io preserved)
  const md = scrubSensitiveText(
    '[Verify Account](https://auth.example.com/magic?token=mdTok42) | [Reset](https%3A%2F%2Fevil.example%2Freset%3Fsig%3DmdSig99) | [Track](https://opaque.tracker.io/l/777) | [Pulse](https://github.com/BooByteStudio/Pulse) | [Itch](https://boobyte.itch.io)'
  );
  assert.equal(md.includes('mdTok42'), false);
  assert.equal(md.includes('mdSig99'), false);
  assert.equal(md.includes('opaque.tracker.io'), false);
  assert.equal(md.includes('[REDACTED-VERIFY-LINK]'), true);
  assert.equal(md.includes('[REDACTED-URL]'), true);
  assert.equal(md.includes('[Pulse](https://github.com/BooByteStudio/Pulse)'), true);
  assert.equal(md.includes('[Itch](https://boobyte.itch.io)'), true);

  // 5. Standalone JWTs, query-param tokens, padded Base64 tokens, and provider secrets
  const fakeJwt = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U';
  const fakeB64 = 'U2VjcmV0VG9rZW5QYXlsb2FkMTIzNDU2Nzg5MA==';
  const tokText = scrubSensitiveText(
    `jwt=${fakeJwt} standalone ${fakeJwt} b64 ${fakeB64} ?session=AbCdEf1234567890GhIjKlMnOpQr aws AKIAIOSFODNN7EXAMPLE`
  );
  assert.equal(tokText.includes('dozjgNryP4J3jVmNHl0w5N'), false);
  assert.equal(tokText.includes('U2VjcmV0VG9rZW5QYXlsb2Fk'), false);
  assert.equal(tokText.includes('AbCdEf1234567890GhIjKlMnOpQr'), false);
  assert.equal(tokText.includes('AKIAIOSFODNN7EXAMPLE'), false);
  assert.equal(tokText.includes('[REDACTED-SECRET]'), true);
});

test('MCP stdio emits zero non-JSON-RPC bytes on startup, parse errors, -32602 validation errors, and clean shutdown', async () => {
  const dir = makeTempDir('boobyte-pulse-mcp-purity-');
  const binPath = path.join(REPO_ROOT, 'bin', 'boobyte-pulse.mjs');
  try {
    const child = spawn(process.execPath, [binPath, '--mcp', '--demo', '--data-dir', dir], {
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });
    let stdoutBuf = '';
    child.stdout.on('data', (d) => { stdoutBuf += d.toString('utf8'); });

    // Confirm 0 startup bytes on stdout before sending any request
    await new Promise((r) => setTimeout(r, 150));
    assert.equal(stdoutBuf.length, 0, `Expected 0 startup stdout bytes, got: ${JSON.stringify(stdoutBuf)}`);

    const linesToSend = [
      '{malformed-json',
      JSON.stringify({ jsonrpc: '2.0', id: 10, method: 'unknown/method' }),
      JSON.stringify({ jsonrpc: '2.0', id: 11, method: 'tools/call', params: { name: 'pulse_get_inbox', arguments: { limit: 'bad' } } }),
      JSON.stringify({ jsonrpc: '2.0', id: 12, method: 'ping' }),
    ];
    child.stdin.end(linesToSend.join('\n') + '\n');

    const exitCode = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        child.kill();
        reject(new Error('MCP purity child timed out'));
      }, 8000);
      child.on('error', (err) => { clearTimeout(timer); reject(err); });
      child.on('close', (code) => { clearTimeout(timer); resolve(code); });
    });

    assert.equal(exitCode, 0);
    const outLines = stdoutBuf.trim().split(/\r?\n/).filter(Boolean);
    assert.equal(outLines.length, 4);
    const msgs = outLines.map((l) => JSON.parse(l));
    assert.equal(msgs[0].error.code, -32700);
    assert.equal(msgs[1].error.code, -32601);
    assert.equal(msgs[2].error.code, -32602);
    assert.deepEqual(msgs[3].result, {});
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('zero-friction UX: responsive overflow guards, WCAG light contrast, boobyte.itch.io storefront links, and SECURITY.md parity', () => {
  const css = fs.readFileSync(path.join(REPO_ROOT, 'ui', 'styles.css'), 'utf8');
  const html = fs.readFileSync(path.join(REPO_ROOT, 'ui', 'index.html'), 'utf8');
  const readme = fs.readFileSync(path.join(REPO_ROOT, 'README.md'), 'utf8');
  const sec = fs.readFileSync(path.join(REPO_ROOT, 'SECURITY.md'), 'utf8');

  assert.equal(css.includes('overflow-x: clip;'), true);
  assert.equal(css.includes('minmax(min(340px, 100%), 1fr)'), true);
  assert.equal(css.includes('minmax(min(310px, 100%), 1fr)'), true);
  assert.equal(css.includes('--text-dim: #52525B;'), true);
  assert.equal(html.includes('https://boobyte.itch.io'), true);
  assert.equal(readme.includes('https://boobyte.itch.io'), true);
  assert.equal(sec.includes('[::1]:<port>'), true);
  assert.equal(sec.includes('Sec-Fetch-Site'), true);
  assert.equal(sec.includes('Cross-Origin-Resource-Policy: same-origin'), true);
  assert.equal(sec.includes('OTP_LEAK_COUNT=0'), true);
});

test('gmail classifier routes NextGen Tools / PH vote-ring / cold launch promos to NOISE and separates Mercury promos from real P0 banking alerts', () => {
  // 1. Live 2027-01-01 PH vote-ring & directory promo spam must route to NOISE (never P2 Self-Serve Key / Billing)
  const robNextGen = classifySupportEmail({
    from: '"Rob @ NextGen Tools" <robertg@connect.nxgntools.com>',
    to: 'support@boobyte.com',
    subject: 'threw an upvote at BooByte Pulse',
    snippet: "Hey, upvoted BooByte Pulse on Product Hunt. hope it helps a little. if you're still looking for places to get in front of users",
    labelIds: ['CATEGORY_PROMOTIONS'],
  });
  assert.equal(robNextGen.priority, 'NOISE');
  assert.equal(robNextGen.category, 'PH Vote-Ring / Launch Spam');

  const buyUpvotes = classifySupportEmail({
    from: 'Growth Team <hi@upvote.site>',
    to: 'support@boobyte.com',
    subject: 'Buy upvotes to boost your Product Hunt launch',
    snippet: 'Fast upvote packages available today',
    labelIds: ['INBOX'],
  });
  assert.equal(buyUpvotes.priority, 'NOISE');
  assert.equal(buyUpvotes.category, 'PH Vote-Ring / Launch Spam');

  const phDirectoryPitch = classifySupportEmail({
    from: 'Niklas at Techbasedirectory <niklas@techbasedirectory.com>',
    to: 'support@boobyte.com',
    subject: 'Product Hunt Listing Inquiry',
    snippet: 'Hello Team, Congrats on the Product Hunt launch! I came across your product today and think it would be a fantastic fit',
    labelIds: ['INBOX'],
  });
  assert.equal(phDirectoryPitch.priority, 'NOISE');

  // 2. Mercury promotional / welcome_series newsletters (even mentioning IO credit card) -> NOISE
  const mercuryWelcome = classifySupportEmail({
    from: 'Mercury <hello@mercury.com>',
    to: 'support@boobyte.com',
    subject: 'Welcome to Mercury: explore the IO credit card',
    snippet: 'welcome_series: simplify your finances and earn yield with Mercury Treasury',
    labelIds: ['CATEGORY_PROMOTIONS'],
  });
  assert.equal(mercuryWelcome.priority, 'NOISE');
  assert.equal(mercuryWelcome.category, 'Promotions');

  const mercuryPromoInbox = classifySupportEmail({
    from: 'Mercury <no-reply@mercury.com>',
    to: 'support@boobyte.com',
    subject: 'Getting started with Mercury perks and monthly roundup',
    snippet: 'Get more out of Mercury with our founder digest',
    labelIds: ['INBOX'],
  });
  assert.equal(mercuryPromoInbox.priority, 'NOISE');
  assert.equal(mercuryPromoInbox.category, 'Promotions');

  // 3. Real Mercury transactional / Financial Connections / wire / card / KYC / security notices MUST stay P0
  const mercuryFinConn = classifySupportEmail({
    from: 'Mercury <hello@mercury.com>',
    to: 'support@boobyte.com',
    subject: 'Stripe Financial Connections successfully connected',
    snippet: 'The Mercury account for BooByte LLC is now connected to Stripe',
    labelIds: ['INBOX'],
  });
  assert.equal(mercuryFinConn.priority, 'P0');
  assert.equal(mercuryFinConn.category, 'Mercury Banking / KYC');

  const mercuryFinConnPromoLabel = classifySupportEmail({
    from: 'Mercury <hello@mercury.com>',
    to: 'support@boobyte.com',
    subject: 'Stripe Financial Connections successfully connected',
    snippet: 'Account connected via Financial Connections',
    labelIds: ['CATEGORY_PROMOTIONS'],
  });
  assert.equal(mercuryFinConnPromoLabel.priority, 'P0');

  const mercuryWire = classifySupportEmail({
    from: 'Mercury <hello@mercury.com>',
    to: 'support@boobyte.com',
    subject: 'Incoming wire transfer received',
    snippet: 'A wire transfer was credited to your checking account',
    labelIds: ['INBOX'],
  });
  assert.equal(mercuryWire.priority, 'P0');

  const mercuryCardDeclined = classifySupportEmail({
    from: 'Mercury <alerts@mercury.com>',
    to: 'support@boobyte.com',
    subject: 'Card declined security alert',
    snippet: 'An unauthorized card transaction was blocked on your Mercury account',
    labelIds: ['CATEGORY_PROMOTIONS'],
  });
  assert.equal(mercuryCardDeclined.priority, 'P0');
});

test('fetchCustomFunnel computes Referrer Split and Checkout-Click Integrity skew flags while stripping PII', async () => {
  const mockMetrics = {
    ok: true,
    windowDays: 30,
    buyerEmail: 'private@customer.example',
    totals: { downloads: 97, checksumDownloads: 36, checkoutClicks: 104, completedOrders: 0, totalGrossCents: 0 },
    productFunnel: [
      { product: 'studio_pass', downloads: 0, checkoutClicks: 3, completedOrders: 0, grossCents: 0 },
      { product: 'firefly_pro', downloads: 29, checkoutClicks: 11, completedOrders: 0, grossCents: 0 },
      { product: 'beam_supporter', downloads: 13, checkoutClicks: 16, completedOrders: 0, grossCents: 0 },
    ],
    referrersByHost: {
      direct: { downloads: 4, checkouts: 10 },
      'boobyte.com': { downloads: 4, checkouts: 5 },
      'javascript:alert(1)': { downloads: 1, checkouts: 1 },
    },
    referrersByProduct: [
      { eventType: 'checkout', product: 'studio_pass', referrerHost: 'direct', hits: 2 },
      { eventType: 'checkout', product: 'studio_pass', referrerHost: 'boobyte.com', hits: 1 },
      { eventType: 'checkout', product: 'beam_supporter', referrerHost: 'direct', hits: 1 },
      { eventType: 'download', product: 'firefly', referrerHost: 'boobyte.com', hits: 4 },
    ],
  };

  const fn = await fetchCustomFunnel(
    { funnel: { url: 'https://boobyte.com/api/v1/pulse-metrics', label: 'BooByte Store & Funnel' } },
    { stats: { installerDownloads: 265 } },
    { http: async () => ({ ok: true, status: 200, json: mockMetrics }) }
  );

  assert.equal(fn.ok, true);
  assert.equal(fn.totalDownloads, 97);
  assert.equal(fn.checksumDownloads, 36);
  assert.equal(fn.checkoutClicks, 104);
  assert.equal(fn.referrerSplit.siteHost, 'boobyte.com');
  assert.equal(fn.referrerSplit.siteCheckouts, 5);
  assert.equal(fn.referrerSplit.siteDownloads, 4);
  assert.equal(fn.referrerSplit.directCheckouts, 10);
  assert.equal(fn.referrerSplit.directDownloads, 4);
  assert.equal(fn.referrerSplit.directCheckoutSharePct, 62.5); // 10 / (10 + 5 + 1 sanitized 'other')
  assert.equal(fn.integrity.status, 'skew_detected');
  assert.equal(fn.integrity.hasSkewWarning, true);
  assert.equal(fn.integrity.overallClicksExceedDownloads, true);
  assert.equal(fn.integrity.directHeavyCheckouts, true);
  assert.equal(fn.integrity.skewedProductCount, 2);
  assert.deepEqual(fn.integrity.skewedProducts, ['studio_pass', 'beam_supporter']);
  assert.equal(/[\u2013\u2014]/.test(fn.integrity.summary), false);

  const studioPass = fn.products.find((p) => p.product === 'studio_pass');
  const fireflyPro = fn.products.find((p) => p.product === 'firefly_pro');
  const beamSup = fn.products.find((p) => p.product === 'beam_supporter');
  assert.equal(studioPass.clicksExceedDownloads, true);
  assert.deepEqual(studioPass.referrers, { siteCheckouts: 1, directCheckouts: 2, externalCheckouts: 0 });
  assert.equal(fireflyPro.clicksExceedDownloads, false);
  assert.equal(beamSup.clicksExceedDownloads, true);

  const serialized = JSON.stringify(fn);
  assert.equal(serialized.includes('private@customer.example'), false);
  assert.equal(serialized.includes('javascript:alert'), false);

  // Clean balanced funnel check
  const cleanCheck = analyzeFunnelIntegrity({
    totalDownloads: 100,
    checkoutClicks: 20,
    ordersCount: 4,
    products: [{ product: 'app_pro', downloads: 100, checkoutClicks: 20 }],
    referrerSplit: { siteHost: 'boobyte.com', siteCheckouts: 18, directCheckouts: 2, totalTrackedCheckouts: 20, directCheckoutSharePct: 10 },
  });
  assert.equal(cleanCheck.status, 'clean');
  assert.equal(cleanCheck.hasSkewWarning, false);
});

test('GET /api/digest.md and MCP pulse_get_snapshot(format=markdown) return honest, dash-free, OTP-scrubbed Markdown with DNS-rebinding & Sec-Fetch-Site guards', async () => {
  const dir = makeTempDir('boobyte-pulse-digest-');
  const store = createConfigStore(dir);
  const poisonedSnap = {
    ...buildDemoSnapshot('1.1.1'),
    brandName: 'Northwind \u2014 Demo Studio',
    supportInbox: {
      ok: true,
      readOnly: true,
      gmailConfigured: true,
      counts: { total: 2, p0: 1, p1: 1, p2: 0, noise: 0, unread: 2 },
      items: [
        {
          id: 'p0-1',
          priority: 'P0',
          category: 'Security Claim',
          subject: 'Verification code 1\u200b2\u200b3\u200b4\u200b5\u200b6 and G-987654 \u2013 click https://evil.example/reset?token=secretTok999',
          snippet: 'JWT eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U',
        },
        {
          id: 'p1-1',
          priority: 'P1',
          category: 'Engineering / CI Alert',
          subject: 'Run failed: CI on main',
          snippet: 'Check workflow logs',
        },
      ],
    },
  };

  const app = createPulseServer({
    port: 0,
    store,
    demoMode: false,
    collectFn: async () => poisonedSnap,
  });
  const info = await app.listen();

  try {
    // 1. Valid loopback GET /api/digest.md
    const okRes = await rawHttp({
      port: info.port,
      reqPath: '/api/digest.md',
      headers: { Host: `127.0.0.1:${info.port}` },
    });
    assert.equal(okRes.status, 200);
    assert.match(String(okRes.headers['content-type']), /text\/markdown/);
    assert.equal(okRes.headers['cache-control'], 'no-store');
    assert.equal(okRes.headers['cross-origin-resource-policy'], 'same-origin');

    const md = okRes.text;
    assert.equal(/[\u2013\u2014]/.test(md), false, '/api/digest.md must contain zero em/en dashes');
    assert.equal(md.includes('123456'), false, '/api/digest.md must leak zero zero-width OTP digits');
    assert.equal(md.includes('987654'), false, '/api/digest.md must leak zero G-prefixed OTP digits');
    assert.equal(md.includes('secretTok999'), false, '/api/digest.md must leak zero reset link tokens');
    assert.equal(md.includes('dozjgNryP4J3jVmNHl0w5N'), false, '/api/digest.md must leak zero JWTs');
    assert.equal(md.includes('Settled Revenue'), true);
    assert.equal(md.includes('Funnel Integrity'), true);
    assert.equal(md.includes('Referrers:'), true);
    assert.equal(md.includes('GitHub (14d Traffic & Releases)'), true);
    assert.equal(md.includes('Package Registries'), true);
    assert.equal(md.includes('automated mirrors'), true);
    assert.equal(md.includes('Video Reach'), true);
    assert.equal(md.includes('Actionable Support Inbox'), true);
    assert.equal(md.includes('[REDACTED-OTP]'), true);
    assert.equal(md.includes('[REDACTED-VERIFY-LINK]'), true);

    // 2. Host DNS-rebinding & cross-site Sec-Fetch-Site blocked with 403
    const badHost = await rawHttp({
      port: info.port,
      reqPath: '/api/digest.md',
      headers: { Host: 'evil.attacker.com' },
    });
    assert.equal(badHost.status, 403);
    assert.equal(String(badHost.headers.connection || '').toLowerCase(), 'close');

    const badSite = await rawHttp({
      port: info.port,
      reqPath: '/api/digest.md',
      headers: { Host: `127.0.0.1:${info.port}`, 'Sec-Fetch-Site': 'cross-site' },
    });
    assert.equal(badSite.status, 403);

    // 3. MCP pulse_get_snapshot({ format: 'markdown' }) keeps exact 6 tool names & strict -32602 enum validation
    assert.equal(MCP_TOOLS.length, 6);
    const dispatcher = createMcpDispatcher({ port: info.port, store, demoMode: true });
    const mdReply = await dispatcher.handleMessage({
      jsonrpc: '2.0',
      id: 21,
      method: 'tools/call',
      params: { name: 'pulse_get_snapshot', arguments: { demo: true, format: 'markdown' } },
    });
    assert.equal(mdReply.result.isError, false);
    const mcpMd = mdReply.result.content[0].text;
    assert.equal(mcpMd.includes('# Northwind Tools (Demo) - BooByte Pulse Digest'), true);
    assert.equal(/[\u2013\u2014]/.test(mcpMd), false);

    const badFmt = await dispatcher.handleMessage({
      jsonrpc: '2.0',
      id: 22,
      method: 'tools/call',
      params: { name: 'pulse_get_snapshot', arguments: { demo: true, format: 'secret_probe_value_999' } },
    });
    assert.equal(badFmt.error.code, -32602);
    assert.equal(badFmt.error.message.includes('secret_probe_value_999'), false);

    // 4. Direct buildMarkdownDigest & UI wiring / strict CSP check
    const directMd = buildMarkdownDigest(poisonedSnap);
    assert.equal(/[\u2013\u2014]/.test(directMd), false);
    const html = fs.readFileSync(path.join(REPO_ROOT, 'ui', 'index.html'), 'utf8');
    const js = fs.readFileSync(path.join(REPO_ROOT, 'ui', 'app.js'), 'utf8');
    assert.equal(html.includes('id="btnCopyDigestMd"'), true);
    assert.equal(html.includes('data-copy-digest="1"'), true);
    assert.equal(js.includes('copyMarkdownDigest'), true);
    assert.equal(js.includes('copy-digest-md'), true);
    assert.equal(js.includes('funnel-integrity-callout'), true);
    assert.equal(/<style\b|\bstyle=|\bon[a-z]+\s*=/i.test(html), false);
    assert.equal(/innerHTML/i.test(js), false);
  } finally {
    await app.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('GET /api/tech-wire sends X-BooByte-QA: 1, enforces 8s timeout & 15m memory+disk cache, filters category/limit, scrubs dashes/PII/OTPs, and degrades cleanly offline & in --demo', async () => {
  const dir = makeTempDir('boobyte-pulse-tech-wire-');
  const store = createConfigStore(dir);
  let upstreamCalls = 0;
  let lastReqUrl = '';
  let lastReqOpts = null;
  let simulateOffline = false;

  const mockUpstreamPayload = {
    ok: true,
    cadence: 'twice_daily_0600_1800_cst',
    lastScrapeAt: '2027-01-01T14:19:13.672Z',
    items: [
      {
        slug: 'harness-leaderboard',
        title: '29 Coding Harnesses \u2014 148,003 Trials \u2013 Open Eval',
        category: 'benchmarks',
        source: 'BooByte Deep Teardown',
        score: 165,
        upvoteCount: 28,
        commentCount: 6,
        internalUrl: '/news/harness-leaderboard',
        externalUrl: 'https://huggingface.co/spaces/harness-hub/harness-leaderboard',
        whyItMatters: 'Contact leak@example.com or login code 849201 \u2014 hidden defaults swing 39.8 pts.',
        engagementLabel: '148k trials',
        isFeatured: true,
        publishedAt: '2027-01-01T12:00:00.000Z',
      },
      {
        slug: 'cuda-p2-fix',
        title: 'NVIDIA CUDA Force P2 Clamping Cuts GDDR7 by 50.0%',
        category: 'hardware',
        source: 'BooByte Hardware Lab',
        score: 142,
        upvoteCount: 19,
        commentCount: 4,
        discussUrl: 'https://boobyte.com/guides/nvidia-gpu-p2-state-local-ai-fix',
        externalUrl: 'https://boobyte.com/guides/nvidia-gpu-p2-state-local-ai-fix',
        whyItMatters: 'Restores full 14,001 MHz P0 memory bandwidth during Ollama.',
        publishedAt: '2027-01-01T08:00:00.000Z',
      },
      {
        slug: 'mcp-red-team',
        title: '64 Live Red-Team Probes for Local MCP Servers',
        category: 'coding-agents',
        source: 'BooByte Security Lab',
        score: 138,
        upvotes: 14,
        commentsCount: 3,
        externalUrl: 'https://github.com/BooByteStudio/Pulse',
        whyItMatters: 'Catches zero-width OTP leaks and DNS rebinding.',
        publishedAt: '2027-01-01T06:00:00.000Z',
      },
    ],
  };

  const mockTechWireHttp = async (url, opts = {}) => {
    upstreamCalls += 1;
    lastReqUrl = url;
    lastReqOpts = opts;
    if (simulateOffline) {
      throw new Error('Simulated ENOTFOUND boobyte.com');
    }
    return { ok: true, status: 200, json: mockUpstreamPayload };
  };

  const app = createPulseServer({
    port: 0,
    store,
    demoMode: false,
    collectFn: async () => ({ ...buildDemoSnapshot('1.1.1'), demoMode: false }),
    techWireHttp: mockTechWireHttp,
  });
  const info = await app.listen();

  try {
    // 0. Zero startup phone-home: listening must not hit boobyte.com/api/v1/news
    assert.equal(upstreamCalls, 0);

    // 1. Live GET /api/tech-wire verifies exact URL, headers, timeout, and dash/PII/OTP scrubbing
    const r1 = await rawHttp({
      port: info.port,
      reqPath: '/api/tech-wire',
      headers: { Host: `127.0.0.1:${info.port}` },
    });
    assert.equal(r1.status, 200);
    assert.equal(upstreamCalls, 1);
    assert.equal(lastReqUrl, TECH_WIRE_API_URL);
    assert.equal(lastReqOpts.timeoutMs, TECH_WIRE_TIMEOUT_MS);
    assert.equal(lastReqOpts.headers['User-Agent'], TECH_WIRE_USER_AGENT);
    assert.equal(lastReqOpts.headers['X-BooByte-QA'], '1');
    assert.equal(r1.json.ok, true);
    assert.equal(r1.json.cacheStatus, 'live');
    assert.equal(r1.json.count, 3);
    assert.equal(fs.existsSync(store.techWireCachePath), true);

    const rawText = JSON.stringify(r1.json);
    assert.equal(/[\u2012\u2013\u2014\u2015]/.test(rawText), false, 'Tech Wire JSON must contain zero em/en dashes');
    assert.equal(rawText.includes('leak@example.com'), false, 'Tech Wire JSON must strip email PII');
    assert.equal(rawText.includes('849201'), false, 'Tech Wire JSON must redact OTP digits');
    assert.equal(r1.json.items[0].discussUrl, 'https://boobyte.com/news/harness-leaderboard');
    assert.equal(r1.json.items[0].upvoteCount, 28);
    assert.equal(r1.json.items[0].commentCount, 6);
    assert.equal(r1.json.items[2].discussUrl, 'https://boobyte.com/news#mcp-red-team');
    assert.equal(r1.json.items[2].upvoteCount, 14);
    assert.equal(r1.json.items[2].commentCount, 3);

    // 2. Second request with ?category=hardware&limit=1 hits 15m cache without upstream HTTP call
    const r2 = await rawHttp({
      port: info.port,
      reqPath: '/api/tech-wire?category=hardware&limit=1',
      headers: { Host: `127.0.0.1:${info.port}` },
    });
    assert.equal(r2.status, 200);
    assert.equal(upstreamCalls, 1);
    assert.equal(r2.json.cacheStatus, 'hit');
    assert.equal(r2.json.count, 1);
    assert.equal(r2.json.items[0].category, 'hardware');

    // 3. Invalid category and non-numeric limit return HTTP 400; DNS-rebinding & cross-site Sec-Fetch-Site return 403
    const badCat = await rawHttp({
      port: info.port,
      reqPath: '/api/tech-wire?category=crypto-slop',
      headers: { Host: `127.0.0.1:${info.port}` },
    });
    assert.equal(badCat.status, 400);

    const badLim = await rawHttp({
      port: info.port,
      reqPath: '/api/tech-wire?limit=abc',
      headers: { Host: `127.0.0.1:${info.port}` },
    });
    assert.equal(badLim.status, 400);

    const clampedLim = await rawHttp({
      port: info.port,
      reqPath: '/api/tech-wire?limit=99',
      headers: { Host: `127.0.0.1:${info.port}` },
    });
    assert.equal(clampedLim.status, 200);
    assert.equal(clampedLim.json.limit, 45);

    const badHost = await rawHttp({
      port: info.port,
      reqPath: '/api/tech-wire',
      headers: { Host: 'evil.rebind.attacker' },
    });
    assert.equal(badHost.status, 403);

    const badSite = await rawHttp({
      port: info.port,
      reqPath: '/api/tech-wire',
      headers: { Host: `127.0.0.1:${info.port}`, 'Sec-Fetch-Site': 'cross-site' },
    });
    assert.equal(badSite.status, 403);

    // 4. Forced refresh while offline falls back cleanly to disk/memory cache (0 crashes)
    simulateOffline = true;
    const rOfflineCached = await rawHttp({
      port: info.port,
      reqPath: '/api/tech-wire?refresh=1',
      headers: { Host: `127.0.0.1:${info.port}` },
    });
    assert.equal(rOfflineCached.status, 200);
    assert.equal(rOfflineCached.json.ok, true);
    assert.equal(rOfflineCached.json.offlineFallback, true);
    assert.equal(rOfflineCached.json.cacheStatus, 'stale_fallback');
    assert.equal(rOfflineCached.json.items.length, 3);

    // 5. Cold offline store (no disk cache): live mode returns 0-crash empty fallback; --demo returns 6-item verified fixture
    const coldDir = makeTempDir('boobyte-pulse-wire-cold-');
    try {
      const coldWire = createTechWireStore(path.join(coldDir, 'tech-wire-cache.json'));
      const coldLive = await coldWire.collect({
        demoMode: false,
        http: async () => { throw new Error('Offline'); },
      });
      assert.equal(coldLive.ok, true);
      assert.equal(coldLive.offlineFallback, true);
      assert.equal(coldLive.cacheStatus, 'offline_empty');
      assert.equal(coldLive.items.length, 0);

      const coldDemo = await coldWire.collect({
        demoMode: true,
        http: async () => { throw new Error('Offline'); },
      });
      assert.equal(coldDemo.ok, true);
      assert.equal(coldDemo.demoMode, true);
      assert.equal(coldDemo.offlineFallback, true);
      assert.equal(coldDemo.cacheStatus, 'demo_fixture');
      assert.equal(coldDemo.items.length, 6);
      assert.deepEqual(
        new Set(coldDemo.items.map((i) => i.category)),
        new Set(TECH_WIRE_CATEGORIES)
      );
      assert.equal(/[\u2012\u2013\u2014\u2015]/.test(JSON.stringify(coldDemo)), false);
    } finally {
      fs.rmSync(coldDir, { recursive: true, force: true });
    }
  } finally {
    await app.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('MCP pulse_get_tech_wire enforces readOnlyHint, -32602 validation, OTP/secret scrubbing (OTP_LEAK_COUNT=0), and category/limit filtering', async () => {
  const dir = makeTempDir('boobyte-pulse-mcp-wire-');
  const store = createConfigStore(dir);
  try {
    const wireTool = MCP_TOOLS.find((t) => t.name === 'pulse_get_tech_wire');
    assert.ok(wireTool, 'pulse_get_tech_wire must exist in MCP_TOOLS');
    assert.equal(wireTool.annotations.readOnlyHint, true);
    assert.equal(wireTool.annotations.destructiveHint, false);

    const poisonedWireHttp = async () => ({
      ok: true,
      status: 200,
      json: {
        ok: true,
        cadence: 'twice_daily_0600_1800_cst',
        lastScrapeAt: '2027-01-01T12:00:00.000Z',
        items: [
          {
            slug: 'poisoned-bench',
            title: 'Eval \u2014 Verification code 1\u200b2\u200b3\u200b4\u200b5\u200b6 and G-654321',
            category: 'benchmarks',
            source: 'Bench Lab',
            score: 170,
            upvoteCount: 55,
            commentCount: 12,
            discussUrl: 'https://boobyte.com/news/poisoned-bench',
            externalUrl: 'https://vllm.ai/blog/2027-kv-cache-benchmark',
            whyItMatters:
              'Leaked ghp_FakeSecretToken1234567890123456 and https://evil.example/reset?token=resetTok777 in notes.',
          },
          {
            slug: 'clean-devtools',
            title: 'Zero-Dep MCP Harness',
            category: 'devtools',
            source: 'BooByte Engineering',
            score: 130,
            upvoteCount: 21,
            commentCount: 4,
            discussUrl: 'https://boobyte.com/mcp',
            externalUrl: 'https://github.com/BooByteStudio/Pulse',
            whyItMatters: 'Sub-5ms stdio startup.',
          },
        ],
      },
    });

    const dispatcher = createMcpDispatcher({
      port: 65531,
      store,
      demoMode: false,
      loopbackFetch: async () => ({ ok: false, status: 0, json: null }),
      techWireHttp: poisonedWireHttp,
    });

    const okReply = await dispatcher.handleMessage({
      jsonrpc: '2.0',
      id: 91,
      method: 'tools/call',
      params: { name: 'pulse_get_tech_wire', arguments: { category: 'benchmarks', limit: 5 } },
    });
    assert.equal(okReply.result.isError, false);
    const outText = okReply.result.content[0].text;
    assert.equal(outText.includes('123456'), false, 'OTP_LEAK_COUNT must be 0 (zero-width OTP)');
    assert.equal(outText.includes('654321'), false, 'OTP_LEAK_COUNT must be 0 (G-prefixed OTP)');
    assert.equal(outText.includes('ghp_FakeSecretToken1234567890123456'), false, 'Secrets must be scrubbed');
    assert.equal(outText.includes('resetTok777'), false, 'Verify/reset link tokens must be scrubbed');
    assert.equal(/[\u2012\u2013\u2014\u2015]/.test(outText), false, 'Zero em/en dashes in MCP output');

    const parsed = JSON.parse(outText);
    assert.equal(parsed.ok, true);
    assert.equal(parsed.readOnly, true);
    assert.equal(parsed.count, 1);
    assert.equal(parsed.items[0].category, 'benchmarks');
    assert.equal(parsed.items[0].upvoteCount, 55);
    assert.equal(parsed.items[0].commentCount, 12);
    assert.equal(parsed.items[0].discussUrl, 'https://boobyte.com/news/poisoned-bench');
    assert.equal(parsed.items[0].externalUrl, 'https://vllm.ai/blog/2027-kv-cache-benchmark');

    // Invalid category, invalid limit, and unexpected extra key must all return -32602 without echoing untrusted values
    for (const badArgs of [
      { category: 'bad_cat_probe_999' },
      { limit: 0 },
      { limit: 46 },
      { limit: '10' },
      { extraKey: 'probe_999' },
    ]) {
      const errReply = await dispatcher.handleMessage({
        jsonrpc: '2.0',
        id: 92,
        method: 'tools/call',
        params: { name: 'pulse_get_tech_wire', arguments: badArgs },
      });
      assert.equal(errReply.error.code, -32602);
      assert.equal(errReply.error.message.includes('probe_999'), false);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Precision Instrument Tech Wire UI ([W] hotkey, Ctrl+K command, [?] shortcut, sortable table) and repo-wide zero-dash hygiene', () => {
  const html = fs.readFileSync(path.join(REPO_ROOT, 'ui', 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(REPO_ROOT, 'ui', 'styles.css'), 'utf8');
  const js = fs.readFileSync(path.join(REPO_ROOT, 'ui', 'app.js'), 'utf8');

  // UI controls & required labels
  assert.equal(html.includes('id="techWirePanel"'), true);
  assert.equal(html.includes('id="btnTechWire"'), true);
  assert.equal(html.includes('data-copy-curl="/api/tech-wire"'), true);
  assert.equal(html.includes('data-copy-json="tech-wire"'), true);
  assert.equal(html.includes('Open BooByte AI Tech Wire (2x Daily)'), true);
  assert.equal(html.includes('<kbd>W</kbd>'), true);
  assert.equal(js.includes('Open BooByte AI Tech Wire (2x Daily)'), true);
  assert.equal(js.includes('[Discuss / Upvote on boobyte.com/news]'), true);
  assert.equal(js.includes('[Source ->]'), true);
  assert.equal(js.includes('Headline & Why It Matters'), true);
  assert.equal(css.includes('.tech-wire-table'), true);

  // Repo-wide zero em/en dashes across all source, UI, script, manifest, and doc files
  const scanDirs = ['bin', 'src', 'ui', 'scripts'];
  const rootFiles = ['package.json', 'server.json', 'README.md', 'CHANGELOG.md', 'SECURITY.md', 'TRADEMARK.md'];
  const filesToCheck = rootFiles.map((f) => path.join(REPO_ROOT, f));
  for (const sub of scanDirs) {
    const dirPath = path.join(REPO_ROOT, sub);
    const entries = fs.readdirSync(dirPath, { withFileTypes: true });
    for (const ent of entries) {
      const full = path.join(dirPath, ent.name);
      if (ent.isDirectory()) {
        for (const inner of fs.readdirSync(full)) {
          if (/\.(?:mjs|js|css|html|json|md|ps1)$/i.test(inner)) {
            filesToCheck.push(path.join(full, inner));
          }
        }
      } else if (/\.(?:mjs|js|css|html|json|md|ps1)$/i.test(ent.name)) {
        filesToCheck.push(full);
      }
    }
  }

  for (const filePath of filesToCheck) {
    if (!fs.existsSync(filePath)) continue;
    const text = fs.readFileSync(filePath, 'utf8');
    assert.equal(
      /[\u2013\u2014]/.test(text),
      false,
      `Found forbidden em/en dash in ${path.relative(REPO_ROOT, filePath)}`
    );
  }

  assert.equal(sanitizeTechWireText('A \u2014 B \u2013 2026\u20132027').includes('\u2014'), false);
  assert.equal(buildDemoTechWireFixture().length, 6);
});

test('AES-256-GCM at-rest encryption protects state, snapshot, GitHub, drafts, growth, and Tech Wire disk files while keeping inbox ephemeral in RAM and auto-migrating legacy plaintext', async () => {
  const dir = makeTempDir('boobyte-pulse-at-rest-');
  try {
    const store = createConfigStore(dir);

    // 1. writeEncryptedJson / readEncryptedJson round-trip + tamper auth-tag rejection + legacy plaintext auto-migration
    const legacyPath = path.join(dir, 'legacy-plain.json');
    fs.writeFileSync(legacyPath, JSON.stringify({ marker: 'LEGACY_PLAIN_SECRET_MARKER_42', count: 7 }), 'utf8');
    const migratedVal = readEncryptedJson(legacyPath, null, { keyDir: dir });
    assert.deepEqual(migratedVal, { marker: 'LEGACY_PLAIN_SECRET_MARKER_42', count: 7 });

    const migratedBytes = fs.readFileSync(legacyPath, 'utf8');
    assert.equal(migratedBytes.includes('LEGACY_PLAIN_SECRET_MARKER_42'), false, 'Legacy plaintext must be re-encrypted on disk');
    const migratedEnv = JSON.parse(migratedBytes);
    assert.equal(isEncryptedJsonEnvelope(migratedEnv), true);
    assert.equal(Buffer.from(migratedEnv.iv, 'base64').length, 12);
    assert.equal(Buffer.from(migratedEnv.tag, 'base64').length, 16);

    // Tampered ciphertext must fail GCM auth tag verification cleanly and return fallback
    const tamperedPath = path.join(dir, 'tampered.json');
    writeEncryptedJson(tamperedPath, { ok: true, val: 'TOP_SECRET' }, { keyDir: dir });
    const envObj = JSON.parse(fs.readFileSync(tamperedPath, 'utf8'));
    const badCt = Buffer.from(envObj.ciphertext, 'base64');
    badCt[0] ^= 0xff;
    envObj.ciphertext = badCt.toString('base64');
    fs.writeFileSync(tamperedPath, JSON.stringify(envObj), 'utf8');
    assert.equal(readEncryptedJson(tamperedPath, 'FALLBACK_ON_TAMPER', { keyDir: dir }), 'FALLBACK_ON_TAMPER');

    // 2. state.json + snapshot-cache.json: encrypted at rest AND ephemeral inbox/comments stripped from disk snapshot
    const snapWithEphemeralInbox = {
      ...buildDemoSnapshot('1.1.1'),
      demoMode: false,
      brandName: 'CONFIDENTIAL_STUDIO_METRIC_CANARY',
      comments: [
        { uid: 'youtube:c1', id: 'c1', platform: 'youtube', author: 'Alice', text: 'EPHEMERAL_SOCIAL_COMMENT_BODY_999' },
      ],
      platforms: {
        ...buildDemoSnapshot('1.1.1').platforms,
        youtube: {
          ...buildDemoSnapshot('1.1.1').platforms.youtube,
          comments: [{ uid: 'youtube:c1', text: 'EPHEMERAL_YT_COMMENT_BODY_999' }],
          heldComments: [{ id: 'h1', text: 'EPHEMERAL_YT_HELD_BODY_999' }],
        },
      },
      supportInbox: {
        ok: true,
        readOnly: true,
        gmailConfigured: true,
        youtubeHeldAuthorized: true,
        youtubeHeldStatus: 'ok',
        counts: { total: 1, p0: 0, p1: 1, p2: 0, noise: 0, gmailTotal: 1, youtubeHeld: 0, spam: 0, promotions: 0, unread: 1 },
        items: [
          {
            id: 'msg-475',
            priority: 'P1',
            from: '0xnr <notifications@github.com>',
            subject: 'EPHEMERAL_GMAIL_SUBJECT_SECRET_475',
            snippet: 'EPHEMERAL_GMAIL_SNIPPET_SECRET_475',
          },
        ],
      },
    };

    saveState(snapWithEphemeralInbox, store.statePath);
    saveSnapshotCache(snapWithEphemeralInbox, store.snapshotCachePath);

    const loadedState = loadState(store.statePath);
    assert.equal(loadedState.seenCommentIds.includes('youtube:c1'), true);
    const loadedSnapEntry = loadSnapshotCache(store.snapshotCachePath);
    assert.equal(loadedSnapEntry.snapshot.brandName, 'CONFIDENTIAL_STUDIO_METRIC_CANARY');
    // Ephemeral inbox and social comments must NEVER be stored even inside the encrypted snapshot-cache.json payload
    assert.deepEqual(loadedSnapEntry.snapshot.comments, []);
    assert.deepEqual(loadedSnapEntry.snapshot.supportInbox.items, []);
    assert.equal(loadedSnapEntry.snapshot.supportInbox.gmailConfigured, true);
    assert.equal(loadedSnapEntry.snapshot.supportInbox.ephemeralRamOnly, true);
    assert.deepEqual(loadedSnapEntry.snapshot.platforms.youtube.comments, []);
    assert.deepEqual(loadedSnapEntry.snapshot.platforms.youtube.heldComments, []);

    // 3. github-cache.json encrypted at rest
    await fetchGitHub(
      { github: { owner: 'EncryptedOrgCanary', repos: ['SecretRepoMetricCanary'], crawlerHitsPerAsset: 3 } },
      {},
      {
        cacheFile: store.githubCachePath,
        http: async (url) => {
          if (url.endsWith('/users/EncryptedOrgCanary')) {
            return { ok: true, status: 200, headers: { etag: '"e1"' }, json: { followers: 77 } };
          }
          if (url.includes('/repos/EncryptedOrgCanary/SecretRepoMetricCanary/releases')) {
            return {
              ok: true,
              status: 200,
              headers: { etag: '"e2"' },
              json: [{ tag_name: 'v1.0.0', assets: [{ name: 'SecretApp-1.0.0.exe', download_count: 55 }] }],
            };
          }
          if (url.includes('/repos/EncryptedOrgCanary/SecretRepoMetricCanary')) {
            return {
              ok: true,
              status: 200,
              headers: { etag: '"e3"' },
              json: { name: 'SecretRepoMetricCanary', stargazers_count: 88, forks_count: 4, open_issues_count: 1 },
            };
          }
          return { ok: false, status: 404, headers: {}, json: {} };
        },
      }
    );

    // 4. drafts.json encrypted at rest
    const draftStore = createDraftStore(store.draftsPath);
    draftStore.createDraft({
      title: 'UNPUBLISHED_SECRET_LAUNCH_DRAFT_CANARY',
      caption: 'Private pre-embargo release notes.',
      platforms: ['youtube', 'x'],
    });
    assert.equal(draftStore.listDrafts().drafts[0].title, 'UNPUBLISHED_SECRET_LAUNCH_DRAFT_CANARY');

    // 5. growth-tracker.json & growth-cache.json encrypted at rest
    const growthStore = createGrowthTrackerStore(store.growthTrackerPath, store.growthCachePath);
    growthStore.upsertItem({
      section: 'outreach',
      item: { name: 'PRIVATE_OUTREACH_CREATOR_CANARY', wave: 'Wave Secret', status: 'sent' },
    });
    await growthStore.collect({
      http: async () => ({ ok: true, status: 200, json: {} }),
      force: true,
    });

    // 6. tech-wire-cache.json encrypted at rest
    const wireStore = createTechWireStore(store.techWireCachePath);
    await wireStore.collect({
      http: async () => ({
        ok: true,
        status: 200,
        json: {
          ok: true,
          items: [
            {
              slug: 'encrypted-wire-canary',
              title: 'ENCRYPTED_TECH_WIRE_HEADLINE_CANARY',
              category: 'benchmarks',
              source: 'BooByte Lab',
              score: 150,
              externalUrl: 'https://boobyte.com/news',
              whyItMatters: 'Encrypted disk cache verification.',
            },
          ],
        },
      }),
    });

    // Verify EVERY single cache/state/drafts/growth file on disk is a strict AES-256-GCM ciphertext envelope with ZERO plaintext canary bytes!
    const encryptedFiles = [
      store.statePath,
      store.snapshotCachePath,
      store.githubCachePath,
      store.draftsPath,
      store.growthTrackerPath,
      store.growthCachePath,
      store.techWireCachePath,
    ];
    const forbiddenPlaintextCanaries = [
      'CONFIDENTIAL_STUDIO_METRIC_CANARY',
      'EPHEMERAL_GMAIL_SUBJECT_SECRET_475',
      'EPHEMERAL_GMAIL_SNIPPET_SECRET_475',
      'EPHEMERAL_SOCIAL_COMMENT_BODY_999',
      'EncryptedOrgCanary',
      'SecretRepoMetricCanary',
      'UNPUBLISHED_SECRET_LAUNCH_DRAFT_CANARY',
      'PRIVATE_OUTREACH_CREATOR_CANARY',
      'ENCRYPTED_TECH_WIRE_HEADLINE_CANARY',
    ];

    for (const fp of encryptedFiles) {
      assert.equal(fs.existsSync(fp), true, `Expected encrypted file to exist: ${path.basename(fp)}`);
      const rawDisk = fs.readFileSync(fp, 'utf8');
      const env = JSON.parse(rawDisk);
      assert.equal(isEncryptedJsonEnvelope(env), true, `${path.basename(fp)} must be an AES-256-GCM envelope`);
      for (const canary of forbiddenPlaintextCanaries) {
        assert.equal(
          rawDisk.includes(canary),
          false,
          `${path.basename(fp)} leaked plaintext canary "${canary}" on disk`
        );
      }
    }

    // 7. README.md documents ## Local Encryption & At-Rest Storage Architecture (anchor #local-encryption--at-rest-storage-architecture)
    const readme = fs.readFileSync(path.join(REPO_ROOT, 'README.md'), 'utf8');
    assert.equal(readme.includes('## Local Encryption & At-Rest Storage Architecture'), true);
    assert.equal(readme.includes('`snapshot-cache.json`'), true);
    assert.equal(readme.includes('`github-cache.json`'), true);
    assert.equal(readme.includes('`tech-wire-cache.json`'), true);
    assert.equal(readme.includes('Ephemeral in-memory RAM only'), true);
    assert.equal(/[\u2013\u2014]/.test(readme), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('gmail classifier promotes human GitHub PR & maintainer reviews (e.g. oxnr/awesome-analytics PR #475) to P1 while keeping [bot] PR checks as NOISE', () => {
  const oxnrReview = classifySupportEmail({
    from: '0xnr <notifications@github.com>',
    to: 'BooByteStudio <noreply@github.com>',
    subject: 'Re: [oxnr/awesome-analytics] Add BooByte Pulse to Analytics dashboards (PR #475)',
    snippet: 'Thanks for the Pulse submission. The README documents an encrypted settings vault.',
    labelIds: ['INBOX'],
  });
  assert.equal(oxnrReview.priority, 'P1');
  assert.equal(oxnrReview.category, 'GitHub PR / Maintainer Review');

  const botPrComment = classifySupportEmail({
    from: 'github-actions[bot] <notifications@github.com>',
    to: 'BooByteStudio <noreply@github.com>',
    subject: 'Re: [oxnr/awesome-analytics] Add BooByte Pulse to Analytics dashboards (PR #475)',
    snippet: 'Automated lint check passed.',
    labelIds: ['INBOX'],
  });
  assert.equal(botPrComment.priority, 'NOISE');
});
