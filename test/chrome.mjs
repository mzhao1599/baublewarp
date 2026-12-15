// Headless Chrome over the DevTools protocol (node's built-in WebSocket): open a page, evaluate, screenshot, close.
// usage: const b = await launch(url, { width, height }); await b.eval('1 + 1'); await b.shot('out.png'); await b.close();
// cpu: a CPU slowdown factor (4 is roughly a mid-range phone).
import { spawn } from 'child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const wait = ms => new Promise(r => setTimeout(r, ms));

export async function launch(url, { width = 1280, height = 900, mobile = false, cpu = 1 } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'bw-chrome-')), port = 9300 + Math.floor(Math.random() * 500);
  const proc = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${dir}`, '--no-first-run',
    '--no-default-browser-check', '--disable-extensions', '--hide-scrollbars', `--window-size=${width},${height}`, 'about:blank'], { stdio: 'ignore' });
  let tab;
  for (let i = 0; i < 100 && !tab; i++) {
    await wait(100);
    try { tab = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(t => t.type === 'page'); } catch { }
  }
  if (!tab) { proc.kill(); throw new Error('Chrome did not start'); }
  const ws = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0; const calls = new Map(), errors = [], events = [];
  ws.onmessage = m => {
    const msg = JSON.parse(m.data);
    if (msg.id && calls.has(msg.id)) { const [res, rej] = calls.get(msg.id); calls.delete(msg.id); msg.error ? rej(new Error(msg.error.message)) : res(msg.result); }
    else if (msg.method === 'Runtime.exceptionThrown') errors.push(msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text);
    else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') errors.push(msg.params.args.map(a => a.value ?? a.description).join(' '));
    else events.push(msg.method);
  };
  const send = (method, params = {}) => new Promise((res, rej) => { calls.set(++id, [res, rej]); ws.send(JSON.stringify({ id, method, params })); });
  await send('Runtime.enable'); await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: mobile ? 2 : 1, mobile });
  if (cpu > 1) await send('Emulation.setCPUThrottlingRate', { rate: cpu });
  const go = async u => { events.length = 0; await send('Page.navigate', { url: u }); for (let i = 0; i < 200 && !events.includes('Page.loadEventFired'); i++) await wait(50); };
  await go(url);
  return {
    errors, go,
    async eval(expr) {
      const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
      return r.result.value;
    },
    async shot(file, clip) { const r = await send('Page.captureScreenshot', { format: 'png', ...(clip ? { clip: { ...clip, scale: 1 } } : {}) }); writeFileSync(file, Buffer.from(r.data, 'base64')); },
    async close() {   // the profile folder goes once Chrome has exited
      try { ws.close(); } catch { }
      if (proc.exitCode === null) { const gone = new Promise(r => proc.once('exit', r)); proc.kill(); await gone; }
      rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
    },
  };
}
