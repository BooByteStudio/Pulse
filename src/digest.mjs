// Honest, dash-free, OTP-scrubbed Markdown Digest builder for founder briefings, /api/digest.md, and MCP.
import { scrubSensitiveText } from './mcp-server.mjs';
import { formatUsdFromCents } from './providers/custom-funnel.mjs';

function fmtInt(n) {
  const num = Number(n);
  if (!Number.isFinite(num)) return '0';
  return Math.round(num).toLocaleString('en-US');
}

function stripDashes(str) {
  return String(str || '').replace(/[\u2013\u2014]/g, '-');
}

function cleanLine(text, contextHint = '') {
  return stripDashes(scrubSensitiveText(String(text || '').replace(/[\r\n]+/g, ' ').trim(), contextHint));
}

export function buildMarkdownDigest(snapshot = {}, { generatedAt = null } = {}) {
  const snap = snapshot && typeof snapshot === 'object' ? snapshot : {};
  const ts = String(generatedAt || snap.checkedAt || new Date().toISOString());
  const day = ts.slice(0, 10);
  const brand = cleanLine(snap.brandName || 'BooByte Pulse');
  const version = cleanLine(snap.version || '1.1.1');
  const mode = snap.demoMode ? 'DEMO' : 'LIVE';

  const totals = snap.totals || {};
  const funnel = snap.funnel || {};
  const gh = snap.platforms?.github || {};
  const ghStats = gh.stats || {};
  const ghTraffic = gh.traffic || {};
  const pkgs = snap.packages || {};
  const pkgStats = pkgs.stats || {};
  const pkgItems = Array.isArray(pkgs.items) ? pkgs.items : [];
  const support = snap.supportInbox || {};
  const supportCounts = support.counts || {};
  const supportItems = Array.isArray(support.items) ? support.items : [];

  const lines = [];
  lines.push(`# ${brand} - BooByte Pulse Digest (${day})`);
  lines.push('');
  lines.push(`- **Mode:** ${mode} | **Pulse:** v${version} | **Snapshot:** ${ts}`);

  // 1. Settled Revenue & Funnel Integrity
  const revenueStr = funnel.configured
    ? (funnel.grossRevenueFormatted || formatUsdFromCents(funnel.grossRevenueCents || totals.revenueCents || 0))
    : formatUsdFromCents(totals.revenueCents || 0);
  const orders = Number(funnel.ordersCount ?? totals.revenueOrders ?? 0);
  const windowDays = Number(funnel.windowDays || 30);
  lines.push(`- **Settled Revenue (${windowDays}d):** ${revenueStr} (${fmtInt(orders)} completed orders)`);

  if (funnel.configured) {
    const cleanDls = Number(funnel.totalDownloads ?? 0);
    const clicks = Number(funnel.checkoutClicks ?? 0);
    const split = funnel.referrerSplit || null;
    const integrity = funnel.integrity || null;

    let funnelLine = `- **Funnel Integrity (${windowDays}d):** ${fmtInt(cleanDls)} clean downloads vs ${fmtInt(clicks)} checkout clicks`;
    if (integrity && Number(integrity.skewedProductCount || 0) > 0) {
      funnelLine += ` (${fmtInt(integrity.skewedProductCount)} skewed products where clicks > downloads)`;
    }
    if (split && Number(split.totalTrackedCheckouts || 0) > 0) {
      const siteLabel = cleanLine(split.siteHost || 'on-site');
      const extNote = Number(split.externalCheckouts || 0) > 0
        ? `, external ${fmtInt(split.externalCheckouts)} checkouts`
        : '';
      funnelLine += ` | Referrers: ${siteLabel} ${fmtInt(split.siteCheckouts)} checkouts / ${fmtInt(split.siteDownloads)} DLs vs direct /buy/* ${fmtInt(split.directCheckouts)} checkouts / ${fmtInt(split.directDownloads)} DLs (${Number(split.directCheckoutSharePct || 0).toFixed(1)}% direct${extNote})`;
    }
    lines.push(funnelLine);

    if (integrity?.summary) {
      lines.push(`  - Integrity note: ${cleanLine(integrity.summary)}`);
    }
  } else {
    lines.push('- **Funnel Integrity:** Store funnel endpoint not configured.');
  }

  // 2. GitHub 14d Traffic & Release Asset Hits (Honest Caveat)
  const visitors14d = Number(ghTraffic.uniqueVisitors14d ?? ghStats.trafficUniqueVisitors14d ?? totals.githubUniqueVisitors14d ?? 0);
  const views14d = Number(ghTraffic.views14d ?? ghStats.trafficViews14d ?? totals.githubTrafficViews14d ?? 0);
  const clones14d = Number(ghTraffic.clones14d ?? ghStats.trafficClones14d ?? 0);
  const uniqueCloners14d = Number(ghTraffic.uniqueCloners14d ?? ghStats.trafficUniqueCloners14d ?? 0);
  const ghStars = Number(ghStats.totalStars ?? totals.githubStars ?? 0);
  const rawAssetHits = Number(ghStats.totalDownloads ?? totals.githubDownloads ?? 0);
  const filteredAssetHits = Number(ghStats.estHumanInstalls ?? totals.githubAssetHitsFiltered ?? totals.githubHumanInstalls ?? 0);
  const trafficPart = (ghTraffic.available || ghStats.trafficAvailable)
    ? `${fmtInt(visitors14d)} unique visitors, ${fmtInt(views14d)} views, ${fmtInt(clones14d)} clones (${fmtInt(uniqueCloners14d)} unique cloners)`
    : '14d traffic unavailable (requires optional Fine-Grained PAT with Administration: Read-only)';
  lines.push(
    `- **GitHub (14d Traffic & Releases):** ${trafficPart} | ${fmtInt(ghStars)} stars | ${fmtInt(rawAssetHits)} raw asset hits (${fmtInt(filteredAssetHits)} filtered; includes automated winget VMs, AV scanners, and mirror bots)`
  );

  // 3. Package Registries (npm / PyPI / Docker) with explicit mirror caveat
  if (pkgs.configured || pkgItems.length > 0) {
    const monthly = Number(pkgStats.totalMonthlyDownloads ?? totals.packageMonthlyDownloads ?? 0);
    const pkgCount = Number(pkgStats.packageCount ?? pkgItems.length ?? 0);
    const dockerPulls = Number(pkgStats.totalDockerPulls ?? 0);
    const dockerPart = dockerPulls > 0 ? ` | ${fmtInt(dockerPulls)} Docker pulls` : '';
    lines.push(
      `- **Package Registries:** ${fmtInt(monthly)} monthly npm/PyPI pulls across ${fmtInt(pkgCount)} packages${dockerPart} (note: registry counts include automated mirrors, CI runners, and bots)`
    );
    for (const item of pkgItems.slice(0, 10)) {
      const name = cleanLine(item.name || 'package');
      const reg = cleanLine(item.registry || 'pkg');
      if (item.indexing) {
        const ver = item.version ? ` v${cleanLine(item.version)}` : '';
        lines.push(`  - \`${name}\` (${reg}): indexing${ver} (stats sync within 24h)`);
      } else if (item.registry === 'docker') {
        lines.push(`  - \`${name}\` (docker): ${fmtInt(item.total)} pulls`);
      } else if (item.ok === false) {
        lines.push(`  - \`${name}\` (${reg}): unavailable (${cleanLine(item.error || 'error')})`);
      } else {
        lines.push(`  - \`${name}\` (${reg}): ${fmtInt(item.monthly)}/mo (${fmtInt(item.weekly)}/wk)`);
      }
    }
  } else {
    lines.push('- **Package Registries:** No npm, PyPI, or Docker packages configured.');
  }

  // 4. Video Reach Across Active Channels
  const channelParts = [];
  const platDefs = [
    ['youtube', 'YT'],
    ['instagram', 'IG'],
    ['facebook', 'FB'],
    ['tiktok', 'TT'],
    ['x', 'X'],
  ];
  for (const [key, shortLabel] of platDefs) {
    const pl = snap.platforms?.[key];
    if (pl && pl.ok) {
      channelParts.push(`${shortLabel} ${fmtInt(pl.stats?.views || 0)}`);
    }
  }
  const channelBreakdown = channelParts.length > 0 ? ` (${channelParts.join(', ')})` : '';
  lines.push(
    `- **Video Reach:** ${fmtInt(totals.views || 0)} total views${channelBreakdown} | ${fmtInt(totals.likes || 0)} likes | ${fmtInt(totals.followers || 0)} followers`
  );

  // 5. Actionable Support Inbox (Read-Only, Strictly OTP-Scrubbed)
  const p0 = Number(supportCounts.p0 || 0);
  const p1 = Number(supportCounts.p1 || 0);
  const p2 = Number(supportCounts.p2 || 0);
  const noise = Number(supportCounts.noise || 0);
  const unread = Number(supportCounts.unread || 0);
  lines.push(
    `- **Actionable Support Inbox (Read-Only, OTP-Scrubbed):** P0: ${fmtInt(p0)} | P1: ${fmtInt(p1)} | P2: ${fmtInt(p2)} | NOISE: ${fmtInt(noise)} | Unread: ${fmtInt(unread)}`
  );

  const actionable = supportItems
    .filter((it) => it && (it.priority === 'P0' || it.priority === 'P1'))
    .slice(0, 6);
  for (const item of actionable) {
    const pri = cleanLine(item.priority || 'P1');
    const cat = cleanLine(item.category || 'General');
    const subj = cleanLine(item.subject || '(No subject)', `${item.subject || ''}\n${item.snippet || ''}`).slice(0, 120);
    lines.push(`  - \`[${pri}]\` ${cat}: ${subj}`);
  }

  // Final defense-in-depth scrub across the entire Markdown document (zero OTPs, zero tokens, zero em/en dashes)
  return `${stripDashes(scrubSensitiveText(lines.join('\n')))}\n`;
}
