// Optional aggregate JSON store/funnel reader (discards any non-numeric or PII properties).
import { httpRequest, safeNum } from '../http-client.mjs';

export function formatUsdFromCents(cents) {
  const safeCents = Math.max(0, Math.round(safeNum(cents)));
  return `$${(safeCents / 100).toFixed(2)}`;
}

function sanitizeReferrerHost(rawHost) {
  const s = String(rawHost || '').trim().toLowerCase().replace(/^www\./, '');
  if (!s || s === 'direct' || s === '(direct)' || s === 'none') return 'direct';
  if (/^[a-z0-9](?:[a-z0-9.-]{0,118}[a-z0-9])?$/.test(s) && s.includes('.')) {
    return s;
  }
  return 'other';
}

function resolvePrimarySiteHost(funnelUrl, hostsObj = {}) {
  try {
    const parsed = new URL(String(funnelUrl || ''));
    const h = parsed.hostname.toLowerCase().replace(/^www\./, '');
    if (h && h !== '127.0.0.1' && h !== 'localhost') return h;
  } catch { /* fallback below */ }
  const firstNonDirect = Object.keys(hostsObj).find((k) => k !== 'direct' && k !== 'other');
  return firstNonDirect || 'on-site';
}

function isSameSiteHost(host, siteHost) {
  if (!host || !siteHost || host === 'direct' || siteHost === 'on-site') return false;
  return host === siteHost || host.endsWith(`.${siteHost}`);
}

export function analyzeFunnelIntegrity({
  totalDownloads = 0,
  checkoutClicks = 0,
  ordersCount = 0,
  products = [],
  referrerSplit = null,
} = {}) {
  const dls = Math.max(0, Math.round(safeNum(totalDownloads)));
  const clicks = Math.max(0, Math.round(safeNum(checkoutClicks)));
  const orders = Math.max(0, Math.round(safeNum(ordersCount)));
  const list = Array.isArray(products) ? products : [];

  const skewedProducts = list
    .filter((p) => Number(p?.checkoutClicks || 0) > Number(p?.downloads || 0))
    .map((p) => String(p.product || p.label || 'product'));
  const overallClicksExceedDownloads = clicks > dls && clicks > 0;
  const split = referrerSplit || {
    siteHost: 'on-site',
    siteDownloads: 0,
    siteCheckouts: 0,
    directDownloads: 0,
    directCheckouts: 0,
    externalDownloads: 0,
    externalCheckouts: 0,
    totalTrackedCheckouts: 0,
    directCheckoutSharePct: 0,
  };
  const directHeavyCheckouts = split.totalTrackedCheckouts > 0 && split.directCheckouts > split.siteCheckouts;
  const hasSkewWarning = overallClicksExceedDownloads || skewedProducts.length > 0 || directHeavyCheckouts;

  const reasons = [];
  if (overallClicksExceedDownloads) {
    reasons.push(`checkout clicks (${clicks}) exceed clean downloads (${dls})`);
  }
  if (skewedProducts.length > 0) {
    reasons.push(`${skewedProducts.length} product${skewedProducts.length === 1 ? '' : 's'} have clicks > downloads`);
  }
  if (directHeavyCheckouts) {
    reasons.push(
      `${Number(split.directCheckoutSharePct || 0).toFixed(1)}% of tracked checkouts are raw direct /buy/* hits (${split.directCheckouts} direct vs ${split.siteCheckouts} ${split.siteHost})`
    );
  }

  let summary = '';
  if (hasSkewWarning) {
    summary = `Skew flag: ${reasons.join('; ')} - treat excess checkout clicks as link-scanner or direct-hit skew rather than download-first intent.`;
  } else if (clicks > 0 || dls > 0) {
    summary = `Clean funnel balance: ${dls} downloads, ${clicks} checkout clicks, ${orders} settled orders.`;
  } else {
    summary = 'No funnel download or checkout events recorded yet in this window.';
  }

  return {
    status: hasSkewWarning ? 'skew_detected' : 'clean',
    hasSkewWarning,
    overallClicksExceedDownloads,
    directHeavyCheckouts,
    skewedProductCount: skewedProducts.length,
    skewedProducts,
    summary,
  };
}

export async function fetchCustomFunnel(config, github = {}, opts = {}) {
  const url = String(config?.funnel?.url || '').trim();
  const label = String(config?.funnel?.label || 'Store & Funnel').trim();
  if (!url || !/^https?:\/\//i.test(url)) {
    return {
      ok: true,
      configured: false,
      zeroPii: true,
      label,
      totalDownloads: 0,
      checksumDownloads: 0,
      ordersCount: 0,
      grossRevenueCents: 0,
      grossRevenueFormatted: '$0.00',
      checkoutClicks: 0,
      overallConversionPct: 0,
      referrersByHost: {},
      referrersByProduct: [],
      referrerSplit: null,
      integrity: analyzeFunnelIntegrity(),
      products: [],
    };
  }

  const http = opts.http || httpRequest;
  const timeoutMs = safeNum(opts.timeoutMs || 4500);
  let raw = null;
  try {
    const res = await http(url, { timeoutMs });
    if (res.ok && res.json && res.json.ok !== false) {
      raw = res.json;
    }
  } catch {
    // Graceful fallback
  }

  if (!raw) {
    return {
      ok: false,
      configured: true,
      zeroPii: true,
      label,
      error: 'Funnel endpoint unavailable (showing $0.00 fallback).',
      totalDownloads: 0,
      checksumDownloads: 0,
      ordersCount: 0,
      grossRevenueCents: 0,
      grossRevenueFormatted: '$0.00',
      checkoutClicks: 0,
      overallConversionPct: 0,
      referrersByHost: {},
      referrersByProduct: [],
      referrerSplit: null,
      integrity: analyzeFunnelIntegrity(),
      products: [],
    };
  }

  const totals = raw.totals && typeof raw.totals === 'object' ? raw.totals : {};
  const ordersCount = Math.max(0, Math.round(safeNum(totals.completedOrders ?? raw.ordersCount ?? raw.completedOrders)));
  const grossRevenueCents = totals.totalGrossCents !== undefined || raw.grossRevenueCents !== undefined
    ? Math.max(0, Math.round(safeNum(totals.totalGrossCents ?? raw.grossRevenueCents)))
    : Math.max(0, Math.round(safeNum(raw.grossRevenueUsd) * 100));
  const checkoutClicks = Math.max(0, Math.round(safeNum(totals.checkoutClicks ?? raw.checkoutClicks)));
  const checksumDownloads = Math.max(0, Math.round(safeNum(totals.checksumDownloads ?? raw.checksumDownloads)));

  // Sanitize aggregate referrersByHost (strictly hostname -> numeric download/checkout counts, zero PII)
  const referrersByHost = {};
  if (raw.referrersByHost && typeof raw.referrersByHost === 'object' && !Array.isArray(raw.referrersByHost)) {
    for (const [rawHost, entry] of Object.entries(raw.referrersByHost).slice(0, 25)) {
      const hostKey = sanitizeReferrerHost(rawHost);
      const downloads = Math.max(0, Math.round(safeNum(entry?.downloads)));
      const checkouts = Math.max(0, Math.round(safeNum(entry?.checkouts)));
      if (!referrersByHost[hostKey]) {
        referrersByHost[hostKey] = { downloads: 0, checkouts: 0 };
      }
      referrersByHost[hostKey].downloads += downloads;
      referrersByHost[hostKey].checkouts += checkouts;
    }
  }

  const siteHost = resolvePrimarySiteHost(url, referrersByHost);
  let siteDownloads = 0;
  let siteCheckouts = 0;
  let directDownloads = 0;
  let directCheckouts = 0;
  let externalDownloads = 0;
  let externalCheckouts = 0;

  const hostsList = [];
  for (const [hostKey, counts] of Object.entries(referrersByHost)) {
    hostsList.push({
      host: hostKey,
      downloads: counts.downloads,
      checkouts: counts.checkouts,
      total: counts.downloads + counts.checkouts,
    });
    if (hostKey === 'direct') {
      directDownloads += counts.downloads;
      directCheckouts += counts.checkouts;
    } else if (isSameSiteHost(hostKey, siteHost)) {
      siteDownloads += counts.downloads;
      siteCheckouts += counts.checkouts;
    } else {
      externalDownloads += counts.downloads;
      externalCheckouts += counts.checkouts;
    }
  }
  hostsList.sort((a, b) => b.checkouts - a.checkouts || b.total - a.total);

  const totalTrackedCheckouts = siteCheckouts + directCheckouts + externalCheckouts;
  const totalTrackedDownloads = siteDownloads + directDownloads + externalDownloads;
  const referrerSplit = {
    siteHost,
    siteDownloads,
    siteCheckouts,
    directDownloads,
    directCheckouts,
    externalDownloads,
    externalCheckouts,
    totalTrackedCheckouts,
    totalTrackedDownloads,
    directCheckoutSharePct: totalTrackedCheckouts > 0
      ? Math.round((directCheckouts / totalTrackedCheckouts) * 1000) / 10
      : 0,
    siteCheckoutSharePct: totalTrackedCheckouts > 0
      ? Math.round((siteCheckouts / totalTrackedCheckouts) * 1000) / 10
      : 0,
    hosts: hostsList.slice(0, 12),
  };

  // Sanitize referrersByProduct (strictly allowlisted event types, product slugs, hostnames, and numeric hit counts)
  const allowedEventTypes = new Set(['checkout', 'download', 'checksum']);
  const referrersByProduct = [];
  const productRefMap = new Map();
  if (Array.isArray(raw.referrersByProduct)) {
    for (const row of raw.referrersByProduct.slice(0, 60)) {
      if (!row || typeof row !== 'object') continue;
      const eventType = String(row.eventType || '').toLowerCase();
      if (!allowedEventTypes.has(eventType)) continue;
      const product = String(row.product || '').trim().slice(0, 60);
      if (!product) continue;
      const referrerHost = sanitizeReferrerHost(row.referrerHost);
      const hits = Math.max(0, Math.round(safeNum(row.hits)));
      if (hits <= 0) continue;
      referrersByProduct.push({ eventType, product, referrerHost, hits });

      if (eventType === 'checkout') {
        if (!productRefMap.has(product)) {
          productRefMap.set(product, { siteCheckouts: 0, directCheckouts: 0, externalCheckouts: 0 });
        }
        const bucket = productRefMap.get(product);
        if (referrerHost === 'direct') bucket.directCheckouts += hits;
        else if (isSameSiteHost(referrerHost, siteHost)) bucket.siteCheckouts += hits;
        else bucket.externalCheckouts += hits;
      }
    }
  }

  const rawProducts = Array.isArray(raw.productFunnel)
    ? raw.productFunnel
    : Array.isArray(raw.products)
      ? raw.products
      : [];

  const products = rawProducts.slice(0, 20).map((p) => {
    const productKey = String(p.product || p.name || 'product').slice(0, 60);
    const orders = Math.max(0, Math.round(safeNum(p.completedOrders ?? p.orders)));
    const grossCents = Math.max(0, Math.round(safeNum(p.grossCents ?? p.revenueCents)));
    const clicks = Math.max(0, Math.round(safeNum(p.checkoutClicks ?? p.clicks)));
    const downloads = Math.max(0, Math.round(safeNum(p.downloads)));
    const clicksExceedDownloads = clicks > downloads;
    const refs = productRefMap.get(productKey) || { siteCheckouts: 0, directCheckouts: 0, externalCheckouts: 0 };
    return {
      product: productKey,
      label: String(p.label || p.product || p.name || 'Product').slice(0, 60),
      downloads,
      checkoutClicks: clicks,
      completedOrders: orders,
      grossCents,
      grossFormatted: formatUsdFromCents(grossCents),
      conversionPct: downloads > 0 ? Math.round((orders / downloads) * 10000) / 100 : safeNum(p.downloadToOrderPct),
      clicksExceedDownloads,
      directSkewRatio: downloads > 0 ? Math.round((clicks / downloads) * 100) / 100 : null,
      referrers: refs,
    };
  });

  const inferredDownloads = products.reduce((sum, p) => sum + safeNum(p.downloads), 0);
  const totalDownloads = totals.downloads !== undefined || raw.downloads !== undefined
    ? Math.max(0, Math.round(safeNum(totals.downloads ?? raw.downloads)))
    : inferredDownloads;

  const totalInstallerDls = safeNum(github?.stats?.installerDownloads);
  const overallConversionPct = totalInstallerDls > 0
    ? Math.round((ordersCount / totalInstallerDls) * 10000) / 100
    : safeNum(raw.conversion?.downloadToOrderPct);

  const integrity = analyzeFunnelIntegrity({
    totalDownloads,
    checkoutClicks,
    ordersCount,
    products,
    referrerSplit,
  });

  return {
    ok: true,
    configured: true,
    zeroPii: true,
    label,
    windowDays: safeNum(raw.windowDays || 30),
    totalDownloads,
    checksumDownloads,
    ordersCount,
    grossRevenueCents,
    grossRevenueFormatted: formatUsdFromCents(grossRevenueCents),
    checkoutClicks,
    overallConversionPct,
    referrersByHost,
    referrersByProduct,
    referrerSplit,
    integrity,
    products,
  };
}
