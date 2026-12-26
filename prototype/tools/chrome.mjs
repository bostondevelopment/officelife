// A small driver for headless Chrome, so the tools need no extra packages. Set CHROME if it is installed elsewhere.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const wait = ms => new Promise(r => setTimeout(r, ms));
const APP = process.env.CHROME ?? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].find(existsSync);

export async function chrome(width, height, { calm = false, phone = false } = {}) {
  if (!APP) throw new Error('Chrome was not found. Set CHROME to its path.');
  const home = mkdtempSync(join(tmpdir(), 'officelife-')), kid = spawn(APP, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${home}`, '--no-first-run', '--hide-scrollbars', '--enable-gpu', ...(process.platform === 'darwin' ? ['--use-angle=metal'] : []), 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  const end = () => kid.kill(); process.once('exit', end); for (const sig of ['SIGINT', 'SIGTERM']) process.once(sig, () => process.exit(1)); // never leave a browser behind
  const port = await new Promise((ok, no) => { let t = ''; kid.stderr.on('data', d => { t += d; const m = t.match(/127\.0\.0\.1:(\d+)/); if (m) ok(m[1]); }); kid.on('exit', () => no(new Error('Chrome closed early'))); });
  let tab; while (!(tab = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(x => x.type === 'page'))) await wait(80);
  const ws = new WebSocket(tab.webSocketDebuggerUrl), waiting = new Map(), errors = []; await new Promise(r => { ws.onopen = r; }); let n = 0;
  ws.onmessage = e => { const m = JSON.parse(e.data); if (waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } else if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text); else if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error' && !/api-v3\.mbta/.test(m.params.entry.url ?? '')) errors.push(`${m.params.entry.text} ${m.params.entry.url ?? ''}`); };
  const send = (method, params = {}) => new Promise(r => { waiting.set(++n, r); ws.send(JSON.stringify({ id: n, method, params })); });
  for (const d of ['Page', 'Runtime', 'Log', 'Network']) await send(`${d}.enable`);
  await send('Network.setBlockedURLs', { urls: ['*api-v3.mbta.com*'] }); // tests should not use up the public train feed
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: phone }); if (calm) await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  const run = async x => { const r = (await send('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true })).result; if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text); return r.result.value; };
  return {
    run, errors, go: url => send('Page.navigate', { url }), css: source => send('Page.addScriptToEvaluateOnNewDocument', { source: `addEventListener('DOMContentLoaded',()=>{const s=document.createElement('style');s.textContent=${JSON.stringify(source)};document.head.append(s)})` }),
    until: async (x, ms = 20000) => { for (const t = Date.now(); Date.now() - t < ms; await wait(60)) if (await run(x).catch(() => 0)) return true; return false; },
    click: async (x, y) => { await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y }); for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 }); },
    shot: async (quality = 80) => Buffer.from((await send('Page.captureScreenshot', { format: 'jpeg', quality })).result.data, 'base64'),
    close: async () => { ws.close(); const gone = new Promise(r => kid.on('exit', r)); kid.kill(); await gone; rmSync(home, { recursive: true, force: true, maxRetries: 5 }); },
  };
}
