#!/usr/bin/env node
// CLI entrypoint for boobyte-pulse (single-instance loopback detection and --check-only mode).
import { execFile } from 'node:child_process';
import http from 'node:http';
import process from 'node:process';
import { createConfigStore } from '../src/config-store.mjs';
import { startStdioMcpServer } from '../src/mcp-server.mjs';
import { PULSE_VERSION, collectSnapshot, saveState } from '../src/pulse-engine.mjs';
import { createPulseServer } from '../src/server.mjs';

function parseArgs(argv) {
  const args = {
    port: Number(process.env.BOOBYTE_PULSE_PORT || 8791),
    demo: false,
    noOpen: false,
    checkOnly: false,
    markSeen: false,
    mcp: false,
    dataDir: null,
    help: false,
    version: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const t = argv[i];
    if (t === '--help' || t === '-h') { args.help = true; continue; }
    if (t === '--version' || t === '-v') { args.version = true; continue; }
    if (t === '--demo') { args.demo = true; continue; }
    if (t === '--no-open') { args.noOpen = true; continue; }
    if (t === '--check-only') { args.checkOnly = true; continue; }
    if (t === '--mark-seen') { args.markSeen = true; continue; }
    if (t === '--mcp') { args.mcp = true; continue; }
    if (t === '--port' && i + 1 < argv.length) {
      i += 1;
      const p = Number(argv[i]);
      if (Number.isInteger(p) && p > 0 && p <= 65535) args.port = p;
      continue;
    }
    if (t === '--data-dir' && i + 1 < argv.length) {
      i += 1;
      args.dataDir = argv[i];
      continue;
    }
  }
  if (!Number.isInteger(args.port) || args.port <= 0 || args.port > 65535) {
    args.port = 8791;
  }
  return args;
}

function openBrowser(url) {
  if (process.platform === 'win32') {
    execFile('rundll32.exe', ['url.dll,FileProtocolHandler', url], () => {});
  } else if (process.platform === 'darwin') {
    execFile('open', [url], () => {});
  } else {
    execFile('xdg-open', [url], () => {});
  }
}

function probeExistingPulse(port) {
  return new Promise((resolve) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        path: '/api/health',
        method: 'GET',
        headers: { Host: `127.0.0.1:${port}` },
        timeout: 1500,
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          try {
            const json = JSON.parse(Buffer.concat(chunks).toString('utf8'));
            resolve(json?.ok === true && json?.service === 'boobyte-pulse');
          } catch {
            resolve(false);
          }
        });
      }
    );
    req.on('error', () => resolve(false));
    req.on('timeout', () => {
      req.destroy();
      resolve(false);
    });
    req.end();
  });
}

async function startServerWithFallback({ basePort, store, demoMode }) {
  for (let offset = 0; offset <= 10; offset += 1) {
    const tryPort = basePort + offset;
    const app = createPulseServer({
      port: tryPort,
      store,
      demoMode,
      onShutdown: () => process.exit(0),
    });
    try {
      const info = await app.listen();
      return { alreadyRunning: false, info, app };
    } catch (err) {
      if (err?.code === 'EADDRINUSE') {
        const isExistingPulse = await probeExistingPulse(tryPort);
        if (isExistingPulse) {
          return {
            alreadyRunning: true,
            info: { host: '127.0.0.1', port: tryPort, url: `http://127.0.0.1:${tryPort}/` },
            app: null,
          };
        }
        continue;
      }
      throw err;
    }
  }
  throw new Error(`Could not bind any loopback port between ${basePort} and ${basePort + 10}.`);
}

async function main() {
  const [maj, min] = String(process.versions.node || '0.0.0').split('.').map((n) => Number(n) || 0);
  if (maj < 20 || (maj === 20 && min < 11)) {
    console.error(`BooByte Pulse requires Node.js 20.11 or newer (detected v${process.versions.node}).`);
    console.error('Download Node.js LTS from https://nodejs.org/ and try again.');
    process.exit(1);
  }

  const args = parseArgs(process.argv.slice(2));
  if (args.version) {
    console.log(`boobyte-pulse v${PULSE_VERSION}`);
    return;
  }
  if (args.help) {
    console.log(`boobyte-pulse v${PULSE_VERSION} - local-first release, package, and video analytics`);
    console.log('');
    console.log('Usage: boobyte-pulse [options]');
    console.log('  --port <num>      Loopback port (default: 8791)');
    console.log('  --demo            Launch directly in Live Demo Mode with sample telemetry');
    console.log('  --no-open         Start server without automatically opening browser');
    console.log('  --check-only      Print JSON delta summary for silent background watchers and exit');
    console.log('  --mark-seen       Save current snapshot as seen baseline and exit');
    console.log('  --mcp             Run zero-dependency read-only OTP-safe MCP server over stdio');
    console.log('  --data-dir <dir>  Custom directory for config & encrypted local vault');
    console.log('  --version, -v     Show version');
    console.log('  --help, -h        Show help');
    return;
  }

  const store = args.dataDir ? createConfigStore(args.dataDir) : createConfigStore();

  if (args.mcp) {
    const mcp = startStdioMcpServer({ port: args.port, store, demoMode: args.demo });
    const shutdownMcp = () => {
      mcp.stop();
      process.exit(0);
    };
    process.once('SIGINT', shutdownMcp);
    process.once('SIGTERM', shutdownMcp);
    return;
  }

  if (args.checkOnly || args.markSeen) {
    const snap = await collectSnapshot({ store, demoMode: args.demo });
    if ((!snap.hasBaseline || args.markSeen) && !args.demo && !snap.needsOnboarding) {
      saveState(snap, store.statePath);
    }
    if (args.checkOnly) {
      console.log(JSON.stringify({
        ok: true,
        version: PULSE_VERSION,
        hasBaseline: snap.hasBaseline,
        baselineSavedAt: snap.baselineSavedAt,
        hasNewActivity: snap.hasNewActivity,
        totals: snap.totals,
        deltas: snap.deltas,
        newComments: (snap.comments || []).filter((c) => c.isNew).slice(0, 3).map((c) => ({
          platform: c.platformLabel,
          author: c.author,
          text: String(c.text || '').slice(0, 90),
        })),
      }));
    } else {
      console.log(JSON.stringify({ ok: true, savedAt: new Date().toISOString() }));
    }
    return;
  }

  const { alreadyRunning, info } = await startServerWithFallback({
    basePort: args.port,
    store,
    demoMode: args.demo,
  });

  if (alreadyRunning) {
    console.log(`BOOBYTE_PULSE_ALREADY_RUNNING ${info.url}`);
    if (!args.noOpen) {
      openBrowser(info.url);
    }
    return;
  }

  console.log(`BOOBYTE_PULSE_READY ${info.url} (v${PULSE_VERSION}${args.demo ? ' DEMO' : ''})`);
  console.log(`Local data dir: ${store.rootDir}`);
  console.log('Open source (AGPL-3.0) - Star on GitHub: https://github.com/BooByteStudio/Pulse');
  if (!args.noOpen) {
    openBrowser(info.url);
  }
}

main().catch((err) => {
  console.error(`BooByte Pulse failed: ${err?.message || err}`);
  process.exit(1);
});
