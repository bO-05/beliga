// Boilerplate QA (unit 54): density 74 attack. Shared facts stated once
// per desk/page, money tail as three states, no rail-foot echo where the
// side rail already carries the proof. Real Chromium, scratch server.
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { createApp } from './src/server.js';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beliga-boiler-'));
const app = createApp({ dataDir: dir });
await new Promise(r => app.server.listen(0, r));
const base = `http://127.0.0.1:${app.server.address().port}`;
const { findChrome } = await import('./tools/chrome.mjs'); const chrome = findChrome();
const proc = spawn(chrome, ['--headless', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=9383', 'about:blank'], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let ws;
for (let i = 0; i < 50; i++) { try { const t = await (await fetch('http://127.0.0.1:9383/json')).json(); ws = new WebSocket(t[0].webSocketDebuggerUrl); break; } catch { await sleep(200); } }
await new Promise(r => ws.onopen = r);
let id = 0; const pending = new Map(); const errors = [];
ws.onmessage = e => { const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.text); };
const send = (method, params = {}) => new Promise(r => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async expr => { const m = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  if (m.result?.exceptionDetails) throw new Error(JSON.stringify(m.result.exceptionDetails).slice(0, 300));
  return m.result?.result?.value; };
await send('Page.enable'); await send('Runtime.enable');
const out = {};
for (const width of [360, 390, 768, 1280]) {
  await send('Emulation.setDeviceMetricsOverride', { width, height: 800, deviceScaleFactor: 1, mobile: width < 768 });
  out[width] = {};
  for (const p of ['/try', '/start', '/challenge', '/stopped']) {
    await send('Page.navigate', { url: base + p }); await sleep(450);
    out[width][p] = await ev(`(() => { const t = document.body.innerText;
      const c = x => t.split(x).length - 1;
      const approve = document.querySelector('.qitem button[type=submit]');
      const tab = document.querySelector('.tabbar');
      return { docH: document.documentElement.scrollHeight,
        overflow: document.documentElement.scrollWidth - innerWidth,
        buyerToldOnce: c('Every buyer here was told the same once'),
        buyerToldPerSlip: c('The buyer was told:'),
        takesNoMoney: c('Beliga takes no money'),
        proof: c('0/40 vs 40/40'),
        moneyStates: document.querySelectorAll('.moneystates > span').length,
        approveBottom: approve ? Math.round(approve.getBoundingClientRect().bottom) : null,
        tabTop: tab && getComputedStyle(tab).display !== 'none' ? Math.round(tab.getBoundingClientRect().top) : null };
    })()`);
  }
}
console.log(JSON.stringify({ out, errors }, null, 1));
const pass = [360, 390, 768, 1280].every(w =>
  out[w]['/try'].buyerToldOnce === 1 && out[w]['/try'].buyerToldPerSlip === 0
  && out[w]['/try'].takesNoMoney <= 1
  && out[w]['/start'].moneyStates === 3 && out[w]['/start'].proof <= 1
  && ['/try', '/start', '/challenge', '/stopped'].every(p => out[w][p].overflow <= 0))
  && out[390]['/try'].approveBottom <= out[390]['/try'].tabTop
  && !errors.length;
console.log(pass ? 'qa-boilerplate PASS' : 'qa-boilerplate FAIL');
proc.kill(); app.server.close(); process.exit(pass ? 0 : 1);
