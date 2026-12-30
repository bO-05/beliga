// Make-it-yours QA (unit 50): first-run was a 401 dead end (seller
// first-run 52). Drives /start form in Chromium at 360/390/768/1280:
// fill own numbers, submit, land on a desk seeded from those numbers;
// invalid lowest refused with typing kept; no overflow, targets >=48.
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { createApp } from './src/server.js';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beliga-yours-'));
const app = createApp({ dataDir: dir });
await new Promise(r => app.server.listen(0, r));
const base = `http://127.0.0.1:${app.server.address().port}`;
const { findChrome } = await import('./tools/chrome.mjs'); const chrome = findChrome();
const proc = spawn(chrome, ['--headless', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=9381', 'about:blank'], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let ws;
for (let i = 0; i < 50; i++) { try { const t = await (await fetch('http://127.0.0.1:9381/json')).json(); ws = new WebSocket(t[0].webSocketDebuggerUrl); break; } catch { await sleep(200); } }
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
const results = {};
for (const width of [360, 390, 768, 1280]) {
  await send('Emulation.setDeviceMetricsOverride', { width, height: 800, deviceScaleFactor: 1, mobile: width < 768 });
  await send('Page.navigate', { url: base + '/start' }); await sleep(500);
  results[width] = await ev(`(() => {
    const form = document.querySelector('.yoursform');
    const submit = form.querySelector('button[type=submit]');
    const inputs = [...form.querySelectorAll('input')];
    return { formTop: Math.round(form.getBoundingClientRect().top + scrollY),
      submitH: Math.round(submit.getBoundingClientRect().height),
      minInputH: Math.min(...inputs.map(i => Math.round(i.getBoundingClientRect().height))),
      overflow: document.documentElement.scrollWidth - innerWidth,
      noOwnerSteps: !document.querySelector('a.step[href="/rules"]') };
  })()`);
}
// Invalid: lowest = list, refusal keeps typing.
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 800, deviceScaleFactor: 1, mobile: true });
await send('Page.navigate', { url: base + '/start' }); await sleep(500);
await ev(`(() => { const f = document.querySelector('.yoursform');
  f.querySelector('[name=name]').value = 'Sambal botol';
  f.querySelector('[name=floorUnitPrice]').value = '50000';
  f.querySelector('button[type=submit]').click(); })()`);
await sleep(700);
const invalid = await ev(`({ refused: document.body.innerText.includes('must sit below list'),
  kept: document.querySelector('[name=name]').value === 'Sambal botol' })`);
// Valid: own numbers open her desk.
await ev(`(() => { const f = document.querySelector('.yoursform');
  f.querySelector('[name=listUnitPrice]').value = '60000';
  f.querySelector('[name=floorUnitPrice]').value = '52000';
  f.querySelector('[name=stock]').value = '30';
  f.querySelector('button[type=submit]').click(); })()`);
await sleep(800);
const desk = await ev(`(() => { const approve = document.querySelector('.qitem button[type=submit]');
  const tab = document.querySelector('.tabbar');
  return { yours: document.body.innerText.includes('Your numbers, guarded.'),
    product: document.body.innerText.includes('Sambal botol'),
    lowball: document.body.innerText.includes('36.000'),
    counter: document.body.innerText.includes('Counter instead'),
    honest: document.body.innerText.includes('nothing connected'),
    approveBottom: approve ? Math.round(approve.getBoundingClientRect().bottom) : null,
    tabTop: Math.round(tab.getBoundingClientRect().top),
    overflow: document.documentElement.scrollWidth - innerWidth,
    docH: document.documentElement.scrollHeight }; })()`);
console.log(JSON.stringify({ results, invalid, desk, errors }, null, 1));
const pass = Object.values(results).every(r => r.overflow <= 0 && r.minInputH >= 48 && r.submitH >= 48 && r.noOwnerSteps)
  && invalid.refused && invalid.kept
  && desk.yours && desk.product && desk.lowball && desk.counter && desk.honest
  && desk.approveBottom <= desk.tabTop && desk.overflow <= 0 && !errors.length;
console.log(pass ? 'qa-yours PASS' : 'qa-yours FAIL');
proc.kill(); app.server.close(); process.exit(pass ? 0 : 1);
