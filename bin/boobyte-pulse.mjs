#!/usr/bin/env node
/**
 * BooByte Pulse CLI Entrypoint (`npx boobyte-pulse`)
 * Zero external dependencies. Local loopback only (127.0.0.1).
 */
import { execFile } from 'node:child_process';
import process from 'node:process';
import { createConfigStore } from '../src/config-store.mjs';
import { PULSE_VERSION, collectSnapshot, saveState } from '../src/pulse-engine.mjs';
import { createPulseServer } from '../src/server.mjs';

function parseArgs(argv) {
  const args = {
    port: Number(process.env.BOOBYTE_PULSE_PORT || 8791),
    demo: false,
    noOpen: false,
    checkOnly: false,
    markSeen: false,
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

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.version) {
    console.log(`boobyte-pulse v${PULSE_VERSION}`);
    return;
  }
  if (args.help) {
    console.log(`BooByte Pulse v${PULSE_VERSION} - Local-First Open-Source Creator & Dev Analytics Cockpit`);
    console.log('');
    console.log('Usage: boobyte-pulse [options]');
    console.log('  --port <num>      Loopback port (default: 8791)');
    console.log('  --demo            Launch directly in Live Demo Mode with sample telemetry');
    console.log('  --no-open         Start server without automatically opening browser');
    console.log('  --check-only      Print JSON delta summary for silent background watchers and exit');
    console.log('  --mark-seen       Save current snapshot as seen baseline and exit');
    console.log('  --data-dir <dir>  Custom directory for config & encrypted local vault');
    console.log('  --version, -v     Show version');
    console.log('  --help, -h        Show help');
    return;
  }

  const store = args.dataDir ? createConfigStore(args.dataDir) : createConfigStore();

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

  const app = createPulseServer({
    port: args.port,
    store,
    demoMode: args.demo,
    onShutdown: () => process.exit(0),
  });

  const info = await app.listen();
  console.log(`BOOBYTE_PULSE_READY ${info.url} (v${PULSE_VERSION}${args.demo ? ' DEMO' : ''})`);
  console.log(`Local data dir: ${store.rootDir}`);
  if (!args.noOpen) {
    openBrowser(info.url);
  }
}

main().catch((err) => {
  console.error(`BooByte Pulse failed: ${err?.message || err}`);
  process.exit(1);
});
