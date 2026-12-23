// Evidence tool only: drives a private headless Chrome (its own empty profile) at the local
// preview and saves pictures. No network beyond 127.0.0.1.
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export async function browser({ width = 375, height = 812, dark = false, scale = 2, port = 9333 + Math.floor(Math.random() * 500) } = {}) {
  const profile = mkdtempSync(join(tmpdir(), 'sojhi-shots-'));
  const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--no-first-run', '--disable-extensions', '--hide-scrollbars', 'about:blank'], { stdio: 'ignore' });
  let target;
  for (let i = 0; i < 50 && !target; i += 1) {
    await new Promise(done => setTimeout(done, 200));
    try { target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(page => page.type === 'page'); } catch { /* not up yet */ }
  }
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise(done => socket.addEventListener('open', done));
  let next = 1; const waiting = new Map();
  socket.addEventListener('message', event => { const message = JSON.parse(event.data); if (message.id && waiting.has(message.id)) { waiting.get(message.id)(message); waiting.delete(message.id); } });
  const send = (method, params = {}) => new Promise(done => { const id = next++; waiting.set(id, done); socket.send(JSON.stringify({ id, method, params })); });
  const wait = ms => new Promise(done => setTimeout(done, ms));
  const run = async expression => { const reply = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (reply.result?.exceptionDetails) throw new Error(reply.result.exceptionDetails.exception?.description ?? 'page error'); return reply.result?.result?.value; };
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile: true });
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' }] });
  await send('Page.enable');
  const api = {
    send, run, wait,
    size: (w, h) => send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: scale, mobile: true }),
    go: async url => { await send('Page.navigate', { url }); await wait(1800); },
    shot: async file => { const reply = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync(file, Buffer.from(reply.result.data, 'base64')); },
    /** Clicks the first visible element (in the screen on top) matching a selector, or whose own text is exactly `text`. */
    click: async (what, { text = false, nth = 0 } = {}) => {
      const found = await run(`(() => { const top=[...document.querySelectorAll('.screen[aria-hidden=false]')].at(-1)??document; const all=[...top.querySelectorAll(${text ? "'button,a,[role=button],summary'" : JSON.stringify(what)})].filter(e=>e.getClientRects().length${text ? ` && e.textContent.trim().replace(/\\s+/g,' ')===${JSON.stringify(what)}` : ''}); const e=all[${nth}]; if(!e) return false; e.scrollIntoView({block:'center'}); e.click(); return true; })()`);
      if (!found) throw new Error('Nothing to click: ' + what);
      await wait(500);
    },
    type: async (selector, value) => {
      await run(`(() => { const top=[...document.querySelectorAll('.screen[aria-hidden=false]')].at(-1)??document; const e=top.querySelector(${JSON.stringify(selector)}); const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set; set.call(e, ${JSON.stringify(value)}); e.dispatchEvent(new Event('input',{bubbles:true})); })()`);
      await wait(900);
    },
    buttons: () => run(`[...([...document.querySelectorAll('.screen[aria-hidden=false]')].at(-1)??document).querySelectorAll('button,input')].filter(e=>e.getClientRects().length).map(e=>(e.getAttribute('aria-label')||e.placeholder||e.textContent.trim()).slice(0,40)).join(' | ')`),
    close: async () => { socket.close(); chrome.kill(); },
  };
  return api;
}
