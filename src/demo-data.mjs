/**
 * BooByte Pulse - Rich Realistic Demo Snapshot (--demo / 1-click Demo Mode)
 * Lets developers and creators explore every panel, Video Showdown, and Flex Card
 * in 1 second before connecting their own handles. Zero real PII.
 */
import { buildVideoShowdown } from './video-showdown.mjs';

export function buildDemoSnapshot(version = '1.0.0') {
  const nowIso = new Date().toISOString();
  const hAgo = (hours) => new Date(Date.now() - hours * 3600000).toISOString();

  const youtube = {
    ok: true,
    apiMode: 'data_api_v3',
    channelId: 'UCdemoIndieForge0001',
    label: 'YouTube',
    handle: '@IndieForgeDev',
    url: 'https://studio.youtube.com',
    heldUrl: 'https://studio.youtube.com',
    stats: { followers: 1840, subscribersKnown: true, posts: 12, views: 28450, likes: 1620, comments: 84 },
    items: [
      { uid: 'youtube:demo1', id: 'demo1', platform: 'youtube', title: 'Zero Cloud! Local-First Rust Audio Sync Running at 0.2ms on OLED', url: 'https://youtube.com', publishedAt: hAgo(6), views: 14200, likes: 840, comments: 42, extra: 'SHORT' },
      { uid: 'youtube:demo2', id: 'demo2', platform: 'youtube', title: 'Why I Replaced $79/mo SaaS Analytics With a 0-Dependency Node Tool', url: 'https://youtube.com', publishedAt: hAgo(32), views: 9150, likes: 520, comments: 29, extra: '16:9' },
      { uid: 'youtube:demo3', id: 'demo3', platform: 'youtube', title: 'Shipping Signed Windows + Android Releases Automatically in 90 Seconds', url: 'https://youtube.com', publishedAt: hAgo(80), views: 5100, likes: 260, comments: 13, extra: 'SHORT' },
    ],
    comments: [
      {
        uid: 'youtube:c-demo-1',
        id: 'c-demo-1',
        platform: 'youtube',
        platformLabel: 'YouTube',
        author: '@dev_marcus',
        isOwner: false,
        isNew: true,
        text: 'Finally someone filters GitHub CI crawler hits out of release download counts. Starring right now!',
        createdAt: hAgo(2),
        postTitle: 'Why I Replaced $79/mo SaaS Analytics With a 0-Dependency Node Tool',
        postUrl: 'https://youtube.com',
        canReplyDirect: false,
        replies: [],
      },
    ],
  };

  const instagram = {
    ok: true,
    label: 'Instagram',
    handle: '@indieforgedev',
    url: 'https://www.instagram.com/',
    insightsMissingScope: false,
    insightsHint: '',
    stats: { followers: 920, posts: 14, views: 19600, reach: 16800, likes: 1140, comments: 31 },
    items: [
      { uid: 'instagram:ig1', id: 'ig1', platform: 'instagram', title: 'Zero Cloud! Local-First Rust Audio Sync Running at 0.2ms on OLED', url: 'https://www.instagram.com/', publishedAt: hAgo(5), views: 11800, reach: 10100, likes: 710, comments: 19, extra: 'REELS' },
      { uid: 'instagram:ig2', id: 'ig2', platform: 'instagram', title: 'Why I Replaced $79/mo SaaS Analytics With a 0-Dependency Node Tool', url: 'https://www.instagram.com/', publishedAt: hAgo(30), views: 4900, reach: 4200, likes: 280, comments: 8, extra: 'REELS' },
      { uid: 'instagram:ig3', id: 'ig3', platform: 'instagram', title: 'Shipping Signed Windows + Android Releases Automatically in 90 Seconds', url: 'https://www.instagram.com/', publishedAt: hAgo(78), views: 2900, reach: 2500, likes: 150, comments: 4, extra: 'REELS' },
    ],
    comments: [
      {
        uid: 'instagram:c-ig-1',
        id: 'c-ig-1',
        platform: 'instagram',
        platformLabel: 'Instagram',
        author: '@linus_builds',
        isOwner: false,
        isNew: true,
        text: 'Does this run on macOS and Linux too or just Windows?',
        createdAt: hAgo(1),
        postTitle: 'Zero Cloud! Local-First Rust Audio Sync Running at 0.2ms on OLED',
        postUrl: 'https://www.instagram.com/',
        canReplyDirect: true,
        replies: [],
      },
    ],
  };

  const facebook = {
    ok: true,
    label: 'Facebook Page',
    handle: 'IndieForge Studio',
    url: 'https://www.facebook.com/',
    stats: { followers: 410, posts: 10, views: 6420, likes: 295, comments: 14 },
    items: [
      { uid: 'facebook:fb1', id: 'fb1', platform: 'facebook', title: 'Zero Cloud! Local-First Rust Audio Sync Running at 0.2ms on OLED', url: 'https://www.facebook.com/', publishedAt: hAgo(5), views: 4120, likes: 190, comments: 9, extra: 'FB REEL' },
      { uid: 'facebook:fb2', id: 'fb2', platform: 'facebook', title: 'Shipping Signed Windows + Android Releases Automatically in 90 Seconds', url: 'https://www.facebook.com/', publishedAt: hAgo(78), views: 2300, likes: 105, comments: 5, extra: 'FB REEL' },
    ],
    comments: [],
  };

  const tiktok = {
    ok: true,
    label: 'TikTok',
    handle: 'IndieForge (@indieforgedev)',
    url: 'https://www.tiktok.com/',
    missingScope: false,
    scopeHint: '',
    stats: { followers: 2340, posts: 16, views: 41200, likes: 3180, comments: 112, shares: 245 },
    items: [
      { uid: 'tiktok:tt1', id: 'tt1', platform: 'tiktok', title: 'Zero Cloud! Local-First Rust Audio Sync Running at 0.2ms on OLED', url: 'https://www.tiktok.com/', publishedAt: hAgo(5), views: 26400, likes: 2140, comments: 78, shares: 182, extra: 'TIKTOK' },
      { uid: 'tiktok:tt2', id: 'tt2', platform: 'tiktok', title: 'Why I Replaced $79/mo SaaS Analytics With a 0-Dependency Node Tool', url: 'https://www.tiktok.com/', publishedAt: hAgo(31), views: 14800, likes: 1040, comments: 34, shares: 63, extra: 'TIKTOK' },
    ],
    comments: [],
  };

  const x = {
    ok: true,
    label: 'X / Twitter',
    handle: '@IndieForgeDev',
    url: 'https://x.com/',
    stats: { followers: 1290, posts: 24, views: 18400, likes: 490, comments: 28 },
    items: [
      { uid: 'x:x1', id: 'x1', platform: 'x', title: 'Zero Cloud! Local-First Rust Audio Sync Running at 0.2ms on OLED', url: 'https://x.com/', publishedAt: hAgo(6), views: 11200, likes: 310, comments: 19, extra: 'POST' },
      { uid: 'x:x2', id: 'x2', platform: 'x', title: 'Why I Replaced $79/mo SaaS Analytics With a 0-Dependency Node Tool', url: 'https://x.com/', publishedAt: hAgo(32), views: 7200, likes: 180, comments: 9, extra: 'POST' },
    ],
    comments: [
      {
        uid: 'x:c-x-1',
        id: '19876543210',
        platform: 'x',
        platformLabel: 'X',
        author: '@sarah_ships',
        isOwner: false,
        isNew: false,
        text: 'Love the pure OLED look! Exporting the Launch Flex Card right after our v2 release.',
        createdAt: hAgo(9),
        postTitle: 'Mention on X (@sarah_ships)',
        postUrl: 'https://x.com/',
        canReplyDirect: true,
        replies: [],
      },
    ],
  };

  const github = {
    ok: true,
    owner: 'IndieForge',
    authenticated: true,
    label: 'GitHub Releases',
    handle: 'github.com/IndieForge',
    url: 'https://github.com',
    fromCache: false,
    rateLimited: false,
    stats: {
      followers: 412,
      totalDownloads: 14820,
      latestDownloads: 4210,
      installerDownloads: 12940,
      estHumanInstalls: 11480,
      totalStars: 2840,
      totalForks: 194,
      totalWatchers: 96,
      totalOpenIssues: 11,
      totalReleases: 18,
      activeRepos: 3,
      totalPublicRepos: 5,
      crawlerHitsPerAsset: 3,
    },
    historyDeltas: { delta24hRaw: 412, delta24hInstaller: 378, delta7dRaw: 2940, delta7dInstaller: 2610 },
    repos: [
      {
        ok: true,
        status: 'live',
        owner: 'IndieForge',
        repo: 'PulseDeck',
        url: 'https://github.com',
        stars: 1640,
        forks: 118,
        watchers: 52,
        openIssues: 5,
        releasesCount: 8,
        latestTag: 'v2.4.0',
        latestPublishedAt: hAgo(14),
        latestDownloads: 2490,
        latestInstallerDownloads: 2210,
        latestEstHumanInstalls: 2198,
        totalDownloads: 8420,
        installerDownloads: 7380,
        estHumanInstalls: 6620,
        deltaRaw: 245,
        deltaInstaller: 228,
        deltaHuman: 220,
        assetBreakdown: { exe: 3820, msi: 0, msix: 640, apk: 1420, aab: 0, mac: 980, linux: 520, archive: 0, other: 0, checksum: 1040 },
        latestAssets: [
          { name: 'PulseDeck-Setup-2.4.0.exe', kind: 'exe', isInstaller: true, downloadCount: 1180, estHumanInstalls: 1177 },
          { name: 'PulseDeck-2.4.0-arm64.dmg', kind: 'mac', isInstaller: true, downloadCount: 540, estHumanInstalls: 537 },
          { name: 'PulseDeck-2.4.0.apk', kind: 'apk', isInstaller: true, downloadCount: 490, estHumanInstalls: 487 },
          { name: 'SHA256SUMS.txt', kind: 'checksum', isInstaller: false, downloadCount: 280, estHumanInstalls: 0 },
        ],
      },
      {
        ok: true,
        status: 'live',
        owner: 'IndieForge',
        repo: 'WhisperLocal',
        url: 'https://github.com',
        stars: 890,
        forks: 56,
        watchers: 31,
        openIssues: 4,
        releasesCount: 6,
        latestTag: 'v1.3.0',
        latestPublishedAt: hAgo(48),
        latestDownloads: 1140,
        latestInstallerDownloads: 1010,
        latestEstHumanInstalls: 1001,
        totalDownloads: 4210,
        installerDownloads: 3720,
        estHumanInstalls: 3290,
        deltaRaw: 118,
        deltaInstaller: 109,
        deltaHuman: 104,
        assetBreakdown: { exe: 2140, msi: 0, msix: 0, apk: 680, aab: 0, mac: 480, linux: 420, archive: 0, other: 0, checksum: 490 },
        latestAssets: [
          { name: 'WhisperLocal-Setup-1.3.0.exe', kind: 'exe', isInstaller: true, downloadCount: 690, estHumanInstalls: 687 },
          { name: 'WhisperLocal-1.3.0.AppImage', kind: 'linux', isInstaller: true, downloadCount: 320, estHumanInstalls: 317 },
          { name: 'SHA256SUMS.txt', kind: 'checksum', isInstaller: false, downloadCount: 130, estHumanInstalls: 0 },
        ],
      },
      {
        ok: true,
        status: 'live',
        owner: 'IndieForge',
        repo: 'AirDropLAN',
        url: 'https://github.com',
        stars: 310,
        forks: 20,
        watchers: 13,
        openIssues: 2,
        releasesCount: 4,
        latestTag: 'v1.1.0',
        latestPublishedAt: hAgo(96),
        latestDownloads: 580,
        latestInstallerDownloads: 510,
        latestEstHumanInstalls: 504,
        totalDownloads: 2190,
        installerDownloads: 1840,
        estHumanInstalls: 1570,
        deltaRaw: 49,
        deltaInstaller: 41,
        deltaHuman: 39,
        assetBreakdown: { exe: 940, msi: 0, msix: 0, apk: 520, aab: 0, mac: 0, linux: 0, archive: 380, other: 0, checksum: 350 },
        latestAssets: [
          { name: 'AirDropLAN-Setup-1.1.0.exe', kind: 'exe', isInstaller: true, downloadCount: 310, estHumanInstalls: 307 },
          { name: 'AirDropLAN-1.1.0.apk', kind: 'apk', isInstaller: true, downloadCount: 200, estHumanInstalls: 197 },
          { name: 'SHA256SUMS.txt', kind: 'checksum', isInstaller: false, downloadCount: 70, estHumanInstalls: 0 },
        ],
      },
    ],
    trackedPrs: [
      { ok: true, repo: 'microsoft/winget-pkgs', number: 519270, status: 'Merged', labels: ['Azure-Pipeline-Passed', 'New-Package'], pipelinePassed: true, title: 'New package: IndieForge.PulseDeck version 2.4.0', url: 'https://github.com/microsoft/winget-pkgs', updatedAt: hAgo(4), mergedAt: hAgo(4) },
      { ok: true, repo: 'microsoft/winget-pkgs', number: 519312, status: 'Open', labels: ['Azure-Pipeline-Passed', 'Policy-Test-2.7'], pipelinePassed: true, title: 'New package: IndieForge.WhisperLocal version 1.3.0', url: 'https://github.com/microsoft/winget-pkgs', updatedAt: hAgo(8), mergedAt: '' },
    ],
    items: [],
    comments: [],
  };

  const packages = {
    ok: true,
    configured: true,
    label: 'Package Registries',
    stats: { totalMonthlyDownloads: 18940, totalWeeklyDownloads: 5120, totalDockerPulls: 42300, packageCount: 3 },
    items: [
      { ok: true, registry: 'npm', name: 'pulsedeck-cli', url: 'https://www.npmjs.com/', monthly: 12480, weekly: 3420, total: 12480 },
      { ok: true, registry: 'pypi', name: 'whisper-local-cli', url: 'https://pypi.org/', monthly: 6460, weekly: 1700, total: 6460 },
      { ok: true, registry: 'docker', name: 'indieforge/relay', url: 'https://hub.docker.com/', monthly: 0, weekly: 0, total: 42300, stars: 84 },
    ],
  };

  const funnel = {
    ok: true,
    configured: true,
    zeroPii: true,
    label: 'Store & Funnel (Demo)',
    windowDays: 30,
    ordersCount: 48,
    grossRevenueCents: 71952,
    grossRevenueFormatted: '$719.52',
    checkoutClicks: 162,
    overallConversionPct: 0.37,
    products: [
      { product: 'pulsedeck_pro', label: 'PulseDeck Pro', downloads: 7380, checkoutClicks: 94, completedOrders: 31, grossCents: 46469, grossFormatted: '$464.69', conversionPct: 0.42 },
      { product: 'whisper_supporter', label: 'Whisper Supporter', downloads: 3720, checkoutClicks: 48, completedOrders: 12, grossCents: 17988, grossFormatted: '$179.88', conversionPct: 0.32 },
      { product: 'tip_jar', label: 'Voluntary Tips', downloads: 0, checkoutClicks: 20, completedOrders: 5, grossCents: 7495, grossFormatted: '$74.95', conversionPct: 0 },
    ],
  };

  const platforms = { youtube, instagram, facebook, tiktok, x, github };
  const showdown = buildVideoShowdown(platforms, []);
  const allComments = [...instagram.comments, ...youtube.comments, ...x.comments];

  return {
    ok: true,
    demoMode: true,
    version,
    brandName: 'IndieForge Studio (Demo)',
    brandTagline: 'Sample live telemetry - enter your own handles anytime',
    checkedAt: nowIso,
    hasBaseline: true,
    baselineSavedAt: hAgo(12),
    hasNewActivity: true,
    totals: {
      views: 114070,
      likes: 6725,
      comments: allComments.length,
      followers: 7212,
      githubDownloads: 14820,
      githubInstallerDownloads: 12940,
      githubHumanInstalls: 11480,
      githubStars: 2840,
      packageMonthlyDownloads: 18940,
      revenueOrders: 48,
      revenueCents: 71952,
    },
    deltas: {
      views: 3420,
      likes: 215,
      comments: 2,
      followers: 44,
      githubDownloads: 412,
      githubInstallerDownloads: 378,
      githubHumanInstalls: 363,
      githubStars: 38,
      revenueOrders: 4,
      revenueCents: 5996,
    },
    platforms,
    packages,
    funnel,
    showdown,
    comments: allComments,
    quickLinks: [
      { label: 'GitHub Releases', url: 'https://github.com' },
      { label: 'YouTube Studio', url: 'https://studio.youtube.com' },
      { label: 'TikTok Studio', url: 'https://www.tiktok.com/tiktokstudio/comment' },
      { label: 'Meta Business Inbox', url: 'https://business.facebook.com/latest/inbox/all' },
      { label: 'X Notifications', url: 'https://x.com/notifications' },
    ],
  };
}
