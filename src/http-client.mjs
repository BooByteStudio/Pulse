// Bounded HTTP(S) client with response size caps and cross-origin redirect credential stripping.
import http from 'node:http';
import https from 'node:https';

const MAX_RESPONSE_BYTES = 5 * 1024 * 1024;
const MAX_REDIRECTS = 3;

export function safeUrl(u) {
  const s = String(u || '').trim();
  return /^https?:\/\//i.test(s) ? s : '';
}

export function safeNum(val) {
  const n = Number(val);
  return Number.isFinite(n) ? n : 0;
}

export function safeTime(iso) {
  const t = Date.parse(iso || '');
  return Number.isFinite(t) ? t : 0;
}

function stripSensitiveHeadersForCrossOrigin(headers = {}) {
  const out = {};
  for (const [k, v] of Object.entries(headers)) {
    const lower = k.toLowerCase();
    if (lower === 'authorization' || lower === 'cookie' || lower === 'proxy-authorization') {
      continue;
    }
    out[k] = v;
  }
  return out;
}

export function httpRequest(
  urlStr,
  { method = 'GET', headers = {}, body = null, timeoutMs = 6000, followRedirects = true, _hops = 0 } = {}
) {
  return new Promise((resolve, reject) => {
    let parsed;
    try {
      parsed = new URL(urlStr);
    } catch {
      return reject(new Error(`Invalid URL: ${urlStr}`));
    }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return reject(new Error(`Unsupported protocol: ${parsed.protocol}`));
    }

    const transport = parsed.protocol === 'https:' ? https : http;
    let payload = null;
    if (body !== null && body !== undefined) {
      payload = Buffer.isBuffer(body) ? body : Buffer.from(String(body), 'utf8');
    }

    const reqHeaders = {
      Connection: 'close',
      'User-Agent': 'BooByte-Pulse/1.0.0 (+https://github.com/BooByteStudio/Pulse)',
      ...headers,
    };
    if (
      payload !== null &&
      reqHeaders['Content-Length'] === undefined &&
      reqHeaders['content-length'] === undefined
    ) {
      reqHeaders['Content-Length'] = String(payload.length);
    }

    let settled = false;
    let timer = null;
    const finish = (err, val) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      if (err) reject(err);
      else resolve(val);
    };

    const req = transport.request(
      parsed,
      { method, headers: reqHeaders, agent: false },
      (res) => {
        const status = res.statusCode ?? 0;
        const loc = res.headers?.location;
        if (
          followRedirects &&
          (status === 301 || status === 302 || status === 303 || status === 307 || status === 308) &&
          loc &&
          _hops < MAX_REDIRECTS
        ) {
          res.resume();
          let nextParsed;
          try {
            nextParsed = new URL(loc, parsed);
          } catch {
            return finish(new Error('Invalid redirect Location header'));
          }
          if (!safeUrl(nextParsed.href)) {
            return finish(new Error('Blocked redirect to non-HTTP(S) protocol'));
          }
          const sameOrigin = nextParsed.origin === parsed.origin;
          const nextHeaders = sameOrigin ? headers : stripSensitiveHeadersForCrossOrigin(headers);
          const nextMethod = status === 303 || (!sameOrigin && method !== 'GET' && method !== 'HEAD') ? 'GET' : method;
          const nextBody = nextMethod === 'GET' ? null : body;
          return httpRequest(nextParsed.href, {
            method: nextMethod,
            headers: nextHeaders,
            body: nextBody,
            timeoutMs,
            followRedirects,
            _hops: _hops + 1,
          }).then(
            (v) => finish(null, v),
            (e) => finish(e)
          );
        }

        const chunks = [];
        let totalBytes = 0;
        res.on('data', (c) => {
          totalBytes += c.length;
          if (totalBytes > MAX_RESPONSE_BYTES) {
            req.destroy();
            return finish(new Error(`Response exceeded ${MAX_RESPONSE_BYTES} byte safety cap`));
          }
          chunks.push(c);
        });
        res.on('end', () => {
          const buf = Buffer.concat(chunks);
          const text = buf.toString('utf8');
          let json = null;
          try {
            json = JSON.parse(text);
          } catch {
            // Non-JSON body
          }
          finish(null, {
            status,
            statusText: res.statusMessage ?? '',
            ok: status >= 200 && status < 300,
            headers: res.headers,
            text,
            json,
          });
        });
        res.on('error', (e) => finish(e));
      }
    );

    timer = setTimeout(() => {
      const err = new Error(`HTTP timeout after ${timeoutMs}ms (${method} ${parsed.host}${parsed.pathname})`);
      err.name = 'TimeoutError';
      err.timedOut = true;
      req.destroy(err);
      finish(err);
    }, timeoutMs);
    if (typeof timer.unref === 'function') timer.unref();

    req.on('error', (e) => finish(e));
    if (payload !== null) req.write(payload);
    req.end();
  });
}

export function withSourceTimeout(promise, timeoutMs = 4500, label = 'Source') {
  const ms = Math.max(100, safeNum(timeoutMs) || 4500);
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      const err = new Error(`${label} timed out after ${ms}ms`);
      err.name = 'TimeoutError';
      err.timedOut = true;
      reject(err);
    }, ms);
    if (typeof timer.unref === 'function') timer.unref();

    Promise.resolve(promise).then(
      (val) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}
