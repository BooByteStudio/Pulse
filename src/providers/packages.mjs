// Public download counters for npm, PyPI (pypistats), and Docker Hub.
import { httpRequest, safeNum } from '../http-client.mjs';

export async function fetchPackages(config, opts = {}) {
  const pkgCfg = config?.packages || {};
  const npmList = Array.isArray(pkgCfg.npm) ? pkgCfg.npm.filter(Boolean) : [];
  const pypiList = Array.isArray(pkgCfg.pypi) ? pkgCfg.pypi.filter(Boolean) : [];
  const dockerList = Array.isArray(pkgCfg.docker) ? pkgCfg.docker.filter(Boolean) : [];

  if (!npmList.length && !pypiList.length && !dockerList.length) {
    return {
      ok: true,
      configured: false,
      label: 'Package Registries',
      stats: { totalMonthlyDownloads: 0, totalWeeklyDownloads: 0, totalDockerPulls: 0, packageCount: 0 },
      items: [],
    };
  }

  const http = opts.http || httpRequest;
  const timeoutMs = safeNum(opts.timeoutMs || 4500);

  const npmTasks = npmList.map(async (pkgName) => {
    const enc = encodeURIComponent(pkgName);
    try {
      const [mRes, wRes] = await Promise.all([
        http(`https://api.npmjs.org/downloads/point/last-month/${enc}`, { timeoutMs }),
        http(`https://api.npmjs.org/downloads/point/last-week/${enc}`, { timeoutMs }),
      ]);
      if (!mRes.ok && !wRes.ok) {
        if (mRes.status === 404 || wRes.status === 404) {
          const regRes = await http(`https://registry.npmjs.org/${enc}/latest`, { timeoutMs });
          if (regRes.ok && (regRes.json?.version || regRes.json?.name)) {
            return {
              ok: true,
              indexing: true,
              version: String(regRes.json.version || ''),
              note: 'Published on npm (download stats index within 24h)',
              registry: 'npm',
              name: pkgName,
              url: `https://www.npmjs.com/package/${pkgName}`,
              monthly: 0,
              weekly: 0,
              total: 0,
            };
          }
        }
        return { ok: false, registry: 'npm', name: pkgName, url: `https://www.npmjs.com/package/${pkgName}`, error: `HTTP ${mRes.status}`, monthly: 0, weekly: 0, total: 0 };
      }
      return {
        ok: true,
        registry: 'npm',
        name: pkgName,
        url: `https://www.npmjs.com/package/${pkgName}`,
        monthly: safeNum(mRes.json?.downloads),
        weekly: safeNum(wRes.json?.downloads),
        total: safeNum(mRes.json?.downloads),
      };
    } catch (err) {
      return { ok: false, registry: 'npm', name: pkgName, url: `https://www.npmjs.com/package/${pkgName}`, error: err?.message || 'npm failed', monthly: 0, weekly: 0, total: 0 };
    }
  });

  const pypiTasks = pypiList.map(async (pkgName) => {
    const enc = encodeURIComponent(pkgName.toLowerCase());
    try {
      const res = await http(`https://pypistats.org/api/packages/${enc}/recent`, { timeoutMs });
      if (!res.ok || !res.json?.data) {
        return { ok: false, registry: 'pypi', name: pkgName, url: `https://pypi.org/project/${pkgName}/`, error: `HTTP ${res.status}`, monthly: 0, weekly: 0, total: 0 };
      }
      const d = res.json.data;
      return {
        ok: true,
        registry: 'pypi',
        name: pkgName,
        url: `https://pypi.org/project/${pkgName}/`,
        monthly: safeNum(d.last_month),
        weekly: safeNum(d.last_week),
        total: safeNum(d.last_month),
      };
    } catch (err) {
      return { ok: false, registry: 'pypi', name: pkgName, url: `https://pypi.org/project/${pkgName}/`, error: err?.message || 'PyPI failed', monthly: 0, weekly: 0, total: 0 };
    }
  });

  const dockerTasks = dockerList.map(async (repoSlug) => {
    const normalized = repoSlug.includes('/') ? repoSlug : `library/${repoSlug}`;
    const [ns, name] = normalized.split('/');
    const url = `https://hub.docker.com/r/${encodeURIComponent(ns)}/${encodeURIComponent(name)}`;
    try {
      const res = await http(
        `https://hub.docker.com/v2/repositories/${encodeURIComponent(ns)}/${encodeURIComponent(name)}/`,
        { timeoutMs }
      );
      if (!res.ok || !res.json) {
        return { ok: false, registry: 'docker', name: repoSlug, url, error: `HTTP ${res.status}`, monthly: 0, weekly: 0, total: 0, stars: 0 };
      }
      return {
        ok: true,
        registry: 'docker',
        name: repoSlug,
        url,
        monthly: 0,
        weekly: 0,
        total: safeNum(res.json.pull_count),
        stars: safeNum(res.json.star_count),
      };
    } catch (err) {
      return { ok: false, registry: 'docker', name: repoSlug, url, error: err?.message || 'Docker Hub failed', monthly: 0, weekly: 0, total: 0, stars: 0 };
    }
  });

  const items = await Promise.all([...npmTasks, ...pypiTasks, ...dockerTasks]);
  const totalMonthlyDownloads = items
    .filter((i) => i.registry !== 'docker')
    .reduce((s, i) => s + safeNum(i.monthly), 0);
  const totalWeeklyDownloads = items
    .filter((i) => i.registry !== 'docker')
    .reduce((s, i) => s + safeNum(i.weekly), 0);
  const totalDockerPulls = items
    .filter((i) => i.registry === 'docker')
    .reduce((s, i) => s + safeNum(i.total), 0);

  return {
    ok: true,
    configured: true,
    label: 'Package Registries',
    stats: {
      totalMonthlyDownloads,
      totalWeeklyDownloads,
      totalDockerPulls,
      packageCount: items.length,
    },
    items,
  };
}
