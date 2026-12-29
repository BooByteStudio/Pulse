// Strict loopback ecosystem handoff for beaming Pulse OLED Flex Card PNGs to BooByte Beam (:8590).
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';

export const DEFAULT_BEAM_ECOSYSTEM_URL = 'https://127.0.0.1:8590/api/local/ecosystem/beam-file';
export const MAX_FLEX_PNG_BYTES = 8 * 1024 * 1024;
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export function sanitizeExportFilename(rawName = '') {
  const base = path.basename(String(rawName || '').trim()).replace(/\.png$/i, '');
  const clean = base.toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64);
  const stamp = new Date().toISOString().replace(/[-:T.Z]/g, '').slice(0, 14);
  return `${clean || 'boobyte-pulse-flex'}-${stamp}.png`;
}

export function saveFlexPngToExports({ exportsDir, pngDataUrl, filename }) {
  if (!exportsDir) {
    const err = new Error('Exports directory is not configured.');
    err.statusCode = 500;
    throw err;
  }
  const raw = String(pngDataUrl || '').trim();
  const base64 = raw.replace(/^data:image\/png;base64,/i, '');
  if (!base64 || !/^[A-Za-z0-9+/=\r\n]+$/.test(base64)) {
    const err = new Error('Invalid PNG base64 payload.');
    err.statusCode = 400;
    throw err;
  }
  const buf = Buffer.from(base64, 'base64');
  if (buf.length < 32 || buf.length > MAX_FLEX_PNG_BYTES) {
    const err = new Error(`PNG size out of bounds (${buf.length} bytes).`);
    err.statusCode = 400;
    throw err;
  }
  if (!buf.subarray(0, 8).equals(PNG_MAGIC)) {
    const err = new Error('Payload is not a valid PNG image.');
    err.statusCode = 400;
    throw err;
  }

  fs.mkdirSync(exportsDir, { recursive: true });
  const safeName = sanitizeExportFilename(filename);
  const targetPath = path.join(exportsDir, safeName);
  const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, buf, { mode: 0o600 });
  fs.renameSync(tmpPath, targetPath);
  return { filePath: targetPath, filename: safeName, bytes: buf.length };
}

function defaultLoopbackPost(targetUrl, payloadObj, timeoutMs = 4500) {
  return new Promise((resolve, reject) => {
    let parsed;
    try {
      parsed = new URL(targetUrl);
    } catch {
      return reject(new Error('Invalid Beam URL.'));
    }
    if (parsed.hostname !== '127.0.0.1' && parsed.hostname !== 'localhost') {
      return reject(new Error('Beam ecosystem handoff is restricted strictly to 127.0.0.1 / localhost.'));
    }

    const body = JSON.stringify(payloadObj);
    const isHttps = parsed.protocol === 'https:';
    const lib = isHttps ? https : http;
    const req = lib.request(
      {
        hostname: parsed.hostname,
        port: parsed.port || (isHttps ? 443 : 80),
        path: `${parsed.pathname}${parsed.search}`,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(body),
          'X-BooByte-Source': 'boobyte-pulse',
        },
        timeout: timeoutMs,
        // Self-signed TLS certificate acceptance is scoped strictly to loopback 127.0.0.1 / localhost.
        ...(isHttps ? { rejectUnauthorized: false } : {}),
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let json = null;
          try { json = JSON.parse(text); } catch { /* non-json */ }
          resolve({ ok: res.statusCode >= 200 && res.statusCode < 300, status: res.statusCode, text, json });
        });
      }
    );
    req.on('timeout', () => req.destroy(Object.assign(new Error('Beam request timed out'), { code: 'ETIMEDOUT' })));
    req.on('error', reject);
    req.write(body);
    req.end();
  });
}

export async function beamFlexCardToPhone({
  exportsDir,
  pngDataUrl,
  filename = 'boobyte-pulse-flex.png',
  label = 'BooByte Pulse Flex Card',
  beamUrl = DEFAULT_BEAM_ECOSYSTEM_URL,
  timeoutMs = 4500,
  transport = defaultLoopbackPost,
} = {}) {
  const saved = saveFlexPngToExports({ exportsDir, pngDataUrl, filename });
  const payload = {
    filePath: saved.filePath,
    path: saved.filePath,
    fileName: saved.filename,
    label: String(label || 'BooByte Pulse Flex Card').trim().slice(0, 100),
    sourceApp: 'boobyte-pulse',
    source: 'boobyte-pulse',
    mimeType: 'image/png',
  };

  try {
    const res = await transport(beamUrl, payload, timeoutMs);
    if (res.ok) {
      return {
        ok: true,
        status: 200,
        beamed: true,
        savedPath: saved.filePath,
        filename: saved.filename,
        bytes: saved.bytes,
        beamStatus: res.status,
        beamResponse: res.json || null,
        message: 'Flex Card PNG saved locally and beamed to BooByte Beam (:8590)!',
      };
    }
    if (res.status === 404) {
      return {
        ok: false,
        status: 502,
        beamed: false,
        upgradeRequired: true,
        savedPath: saved.filePath,
        filename: saved.filename,
        bytes: saved.bytes,
        beamStatus: 404,
        error: 'BooByte Beam (:8590) is running, but does not expose /api/local/ecosystem/beam-file yet. PNG was saved locally.',
      };
    }
    return {
      ok: false,
      status: 502,
      beamed: false,
      savedPath: saved.filePath,
      filename: saved.filename,
      bytes: saved.bytes,
      beamStatus: res.status,
      error: res.json?.error || `BooByte Beam returned HTTP ${res.status}. PNG was saved locally.`,
    };
  } catch (err) {
    const code = String(err?.code || '');
    const isOffline =
      code === 'ECONNREFUSED' ||
      code === 'ECONNRESET' ||
      code === 'ETIMEDOUT' ||
      code === 'ENOTFOUND' ||
      /ECONNREFUSED|timed out|offline/i.test(String(err?.message || ''));
    return {
      ok: false,
      status: 503,
      beamed: false,
      offline: isOffline,
      savedPath: saved.filePath,
      filename: saved.filename,
      bytes: saved.bytes,
      error: isOffline
        ? 'BooByte Beam (:8590) is offline. PNG was saved locally; start BooByte Beam to beam straight to your phone.'
        : (err?.message || 'Failed to contact BooByte Beam (:8590). PNG was saved locally.'),
    };
  }
}
