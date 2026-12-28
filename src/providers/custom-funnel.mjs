/**
 * BooByte Pulse - Optional Zero-PII Custom Revenue & Funnel Webhook Provider
 * Supports BooByte /api/v1/pulse-metrics schema or generic { ordersCount, grossRevenueCents, products }.
 * Strictly strips any non-numeric or PII fields (never stores emails, names, or keys).
 */
import { httpRequest, safeNum } from '../http-client.mjs';

export function formatUsdFromCents(cents) {
  const safeCents = Math.max(0, Math.round(safeNum(cents)));
  return `$${(safeCents / 100).toFixed(2)}`;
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
      ordersCount: 0,
      grossRevenueCents: 0,
      grossRevenueFormatted: '$0.00',
      checkoutClicks: 0,
      overallConversionPct: 0,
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
      ordersCount: 0,
      grossRevenueCents: 0,
      grossRevenueFormatted: '$0.00',
      checkoutClicks: 0,
      overallConversionPct: 0,
      products: [],
    };
  }

  const totals = raw.totals && typeof raw.totals === 'object' ? raw.totals : {};
  const ordersCount = Math.max(0, Math.round(safeNum(totals.completedOrders ?? raw.ordersCount ?? raw.completedOrders)));
  const grossRevenueCents = totals.totalGrossCents !== undefined || raw.grossRevenueCents !== undefined
    ? Math.max(0, Math.round(safeNum(totals.totalGrossCents ?? raw.grossRevenueCents)))
    : Math.max(0, Math.round(safeNum(raw.grossRevenueUsd) * 100));
  const checkoutClicks = Math.max(0, Math.round(safeNum(totals.checkoutClicks ?? raw.checkoutClicks)));

  const rawProducts = Array.isArray(raw.productFunnel)
    ? raw.productFunnel
    : Array.isArray(raw.products)
      ? raw.products
      : [];

  const products = rawProducts.slice(0, 20).map((p) => {
    const orders = Math.max(0, Math.round(safeNum(p.completedOrders ?? p.orders)));
    const grossCents = Math.max(0, Math.round(safeNum(p.grossCents ?? p.revenueCents)));
    const clicks = Math.max(0, Math.round(safeNum(p.checkoutClicks ?? p.clicks)));
    const downloads = Math.max(0, Math.round(safeNum(p.downloads)));
    return {
      product: String(p.product || p.name || 'product').slice(0, 60),
      label: String(p.label || p.product || p.name || 'Product').slice(0, 60),
      downloads,
      checkoutClicks: clicks,
      completedOrders: orders,
      grossCents,
      grossFormatted: formatUsdFromCents(grossCents),
      conversionPct: downloads > 0 ? Math.round((orders / downloads) * 10000) / 100 : safeNum(p.downloadToOrderPct),
    };
  });

  const totalInstallerDls = safeNum(github?.stats?.installerDownloads);
  const overallConversionPct = totalInstallerDls > 0
    ? Math.round((ordersCount / totalInstallerDls) * 10000) / 100
    : safeNum(raw.conversion?.downloadToOrderPct);

  return {
    ok: true,
    configured: true,
    zeroPii: true,
    label,
    windowDays: safeNum(raw.windowDays || 30),
    ordersCount,
    grossRevenueCents,
    grossRevenueFormatted: formatUsdFromCents(grossRevenueCents),
    checkoutClicks,
    overallConversionPct,
    products,
  };
}
