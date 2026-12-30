// Pure Milestone Flex Card preset & share-snippet helpers (shared by browser UI and Node tests).

export const MILESTONE_PRESETS = {
  overview: {
    id: 'overview',
    label: 'Overview',
    badgeText: '',
    accent: 'cyan',
    footerDomain: 'boobyte.com/pulse',
  },
  github: {
    id: 'github',
    label: 'GitHub',
    badgeText: 'GITHUB MILESTONE',
    accent: 'green',
    footerDomain: 'boobyte.com/pulse',
  },
  npm: {
    id: 'npm',
    label: 'npm',
    badgeText: 'NPM MILESTONE',
    accent: 'cyan',
    footerDomain: 'boobyte.com/pulse',
  },
  vibehub: {
    id: 'vibehub',
    label: 'VibeHub',
    badgeText: 'VIBEHUB FOUNDING',
    accent: 'gold',
    footerDomain: 'vibehub.boobyte.com | boobyte.com/pulse',
  },
};

function fmtInt(n) {
  const num = Number(n);
  if (!Number.isFinite(num)) return '0';
  return Math.round(num).toLocaleString('en-US');
}

function getPrimaryNpmItem(snap) {
  const items = Array.isArray(snap?.packages?.items) ? snap.packages.items : [];
  return items.find((i) => i && i.registry === 'npm' && i.ok) || items.find((i) => i && i.ok) || items[0] || null;
}

export function buildPresetPatch(presetId, snap) {
  const id = MILESTONE_PRESETS[presetId] ? presetId : 'overview';
  const preset = MILESTONE_PRESETS[id];
  const t = snap?.totals || {};
  const ghStats = snap?.platforms?.github?.stats || {};
  const primaryNpm = getPrimaryNpmItem(snap);
  const brand = String(snap?.brandName || 'My Studio').trim();
  const ghOwner = String(snap?.platforms?.github?.owner || '').trim();

  if (id === 'github') {
    const assetHits = Number(t.githubDownloads || 0);
    const stars = Number(t.githubStars || 0);
    const uniqueVisitors14d = Number(t.githubUniqueVisitors14d || 0);
    const releases = Number(ghStats.totalReleases || 0);
    let headline = 'GitHub Release Milestone';
    if (stars > 0) {
      headline = `${fmtInt(stars)} GitHub Stars Milestone`;
    } else if (t.githubTrafficAvailable && uniqueVisitors14d > 0) {
      headline = `${fmtInt(uniqueVisitors14d)} Unique GitHub Visitors (14d)`;
    } else if (assetHits > 0) {
      headline = `${fmtInt(assetHits)} GitHub Asset Hits`;
    } else if (releases > 0) {
      headline = `${fmtInt(releases)} Releases Shipped on GitHub`;
    }
    return {
      preset: id,
      accent: preset.accent,
      headline,
      subtitle: ghOwner ? `github.com/${ghOwner}` : brand,
      showViews: false,
      showInstalls: true,
      showStars: true,
      showPackages: false,
      showShowdown: true,
      showRevenue: false,
    };
  }

  if (id === 'npm') {
    const monthly = Number(t.packageMonthlyDownloads || 0);
    let headline = 'Package Registry Milestone';
    if (monthly > 0) {
      headline = `${fmtInt(monthly)} Monthly Package Downloads`;
    } else if (primaryNpm && primaryNpm.indexing) {
      const ver = primaryNpm.version ? ` v${primaryNpm.version}` : '';
      headline = `Shipped ${primaryNpm.name}${ver} on npm`;
    } else if (primaryNpm?.name) {
      headline = `${primaryNpm.name} Live on npm`;
    }
    return {
      preset: id,
      accent: preset.accent,
      headline,
      subtitle: primaryNpm?.name ? `npx ${primaryNpm.name}` : brand,
      showViews: false,
      showInstalls: true,
      showStars: true,
      showPackages: true,
      showShowdown: true,
      showRevenue: false,
    };
  }

  if (id === 'vibehub') {
    return {
      preset: id,
      accent: preset.accent,
      headline: 'VibeHub Founding Builder Milestone',
      subtitle: `${brand} | vibehub.boobyte.com`,
      showViews: true,
      showInstalls: true,
      showStars: true,
      showPackages: Boolean(snap?.packages?.configured || Number(t.packageMonthlyDownloads || 0) > 0),
      showShowdown: true,
      showRevenue: false,
    };
  }

  const hasPkgs = Boolean(snap?.packages?.configured || Number(t.packageMonthlyDownloads || 0) > 0);
  const hasShowdown = Boolean(snap?.showdown?.topPlatform?.platform);
  return {
    preset: 'overview',
    accent: preset.accent,
    headline: 'Launch & Growth Snapshot',
    subtitle: brand,
    showViews: true,
    showInstalls: true,
    showStars: true,
    showPackages: hasPkgs || hasShowdown,
    showShowdown: true,
    showRevenue: false,
  };
}

export function buildMilestoneSnippet(snap, flexState = {}, mode = 'social') {
  const presetId = MILESTONE_PRESETS[flexState.preset] ? flexState.preset : 'overview';
  const t = snap?.totals || {};
  const ghOwner = String(snap?.platforms?.github?.owner || '').trim();
  const primaryNpm = getPrimaryNpmItem(snap);
  const headline = String(flexState.headline || 'Launch & Growth Snapshot').trim();

  if (mode === 'svg') {
    const owner = ghOwner || 'BooByteStudio';
    const topRepo = (snap?.platforms?.github?.repos || []).find((r) => r && r.ok)?.repo || 'Pulse';
    const baseUrl = `https://boobyte.com/card/${encodeURIComponent(owner)}/${encodeURIComponent(topRepo)}.svg`;
    const npmQuery = primaryNpm?.name ? `npm=${encodeURIComponent(primaryNpm.name)}&` : '';
    const darkSrc = `${baseUrl}?${npmQuery}theme=signal-oled`;
    const lightSrc = `${baseUrl}?${npmQuery}theme=daylight-paper`;
    const altText = `${owner}/${topRepo} live stats powered by BooByte Pulse`;
    return [
      '<a href="https://github.com/BooByteStudio/Pulse">',
      '  <picture>',
      `    <source media="(prefers-color-scheme: dark)" srcset="${darkSrc}">`,
      `    <source media="(prefers-color-scheme: light)" srcset="${lightSrc}">`,
      `    <img alt="${altText}" src="${lightSrc}">`,
      '  </picture>',
      '</a>',
    ].join('\n');
  }

  if (mode === 'badge') {
    const pulseBadge =
      '[![Tracked with BooByte Pulse](https://img.shields.io/badge/Tracked_with-BooByte_Pulse-00E5FF?style=flat-square)](https://boobyte.com/pulse)';
    const vibehubBadge =
      '[![VibeHub Founding](https://img.shields.io/badge/VibeHub-Founding_Builder-FFB020?style=flat-square)](https://vibehub.boobyte.com)';
    if (presetId === 'vibehub') {
      return `${vibehubBadge} ${pulseBadge}`;
    }
    if (presetId === 'npm' && primaryNpm?.name) {
      const enc = encodeURIComponent(primaryNpm.name);
      const npmBadge = `[![npm](https://img.shields.io/npm/v/${enc}?style=flat-square&color=22E58A)](https://www.npmjs.com/package/${enc})`;
      return `${npmBadge} ${pulseBadge} ${vibehubBadge}`;
    }
    if (presetId === 'github' && ghOwner) {
      const topRepo = (snap?.platforms?.github?.repos || []).find((r) => r && r.ok)?.repo || '';
      const repoBadge = topRepo
        ? `[![GitHub Releases](https://img.shields.io/github/v/release/${encodeURIComponent(ghOwner)}/${encodeURIComponent(topRepo)}?style=flat-square&color=22E58A)](https://github.com/${ghOwner}/${topRepo}/releases) `
        : '';
      return `${repoBadge}${pulseBadge} ${vibehubBadge}`;
    }
    return `${pulseBadge} ${vibehubBadge}`;
  }

  const metrics = [];
  if (flexState.showInstalls && Number(t.githubDownloads || 0) > 0) {
    metrics.push(`${fmtInt(t.githubDownloads)} GitHub asset hits`);
  }
  if (t.githubTrafficAvailable && Number(t.githubUniqueVisitors14d || 0) > 0) {
    metrics.push(`${fmtInt(t.githubUniqueVisitors14d)} unique GH visitors (14d)`);
  }
  if (flexState.showStars && Number(t.githubStars || 0) > 0) {
    metrics.push(`${fmtInt(t.githubStars)} GitHub stars`);
  }
  if (flexState.showPackages) {
    if (Number(t.packageMonthlyDownloads || 0) > 0) {
      metrics.push(`${fmtInt(t.packageMonthlyDownloads)} 30d package downloads`);
    } else if (primaryNpm && primaryNpm.indexing) {
      metrics.push(`${primaryNpm.name}${primaryNpm.version ? ` v${primaryNpm.version}` : ''} live on npm`);
    }
  }
  if (flexState.showViews && Number(t.views || 0) > 0) {
    metrics.push(`${fmtInt(t.views)} tracked views`);
  }
  if (flexState.showRevenue && snap?.funnel?.configured && snap.funnel.grossRevenueFormatted) {
    metrics.push(`${snap.funnel.grossRevenueFormatted} store volume (30d)`);
  }

  const metricLine = metrics.length > 0 ? metrics.join(' | ') : 'Tracked locally with zero cloud bloat';
  const links = presetId === 'vibehub'
    ? 'Showcase & Founding Builder hub: https://vibehub.boobyte.com | Local dashboard: https://boobyte.com/pulse'
    : 'Tracked locally with BooByte Pulse (0 deps, $0): https://boobyte.com/pulse | Indie showcase: https://vibehub.boobyte.com';

  return `${headline}\n${metricLine}\n\n${links}`;
}
