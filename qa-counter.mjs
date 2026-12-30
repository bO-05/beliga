// Guarded money taps QA (unit 49): cold rescore seller 72 art 79, S1s
// COD labelled losing, Paid receipt understating due, unguarded
// Release/loss-approve. Drives /try in Chromium: Losing chip counts
// true losses, lead Approve still first viewport at 390 with guard,
// counter flow receipted, paid receipt reconciles goods+delivery=due.
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { createApp } from './src/server.js';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beliga-counter-'));
const app = createApp({ dataDir: dir });
await new Promise(r => app.server.listen(0, r));
const base = `http://127.0.0.1:${app.server.address().port}`;
const { findChrome } = await import('./tools/chrome.mjs'); const chrome = findChrome();
const proc = spawn(chrome, ['--headless', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=9379', 'about:blank'], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let ws;
for (let i = 0; i < 50; i++) { try { const t = await (await fetch('http://127.0.0.1:9379/json')).json(); ws = new WebSocket(t[0].webSocketDebuggerUrl); break; } catch { await sleep(200); } }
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
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 800, deviceScaleFactor: 1, mobile: true });
await send('Page.navigate', { url: base + '/try' }); await sleep(600);
const before = await ev(`(() => {
  const approve = document.querySelector('.qitem button[type=submit]');
  const r = approve.getBoundingClientRect();
  const tab = document.querySelector('.tabbar');
  return { docH: document.documentElement.scrollHeight,
    approveBottom: Math.round(r.bottom), tabTop: Math.round(tab.getBoundingClientRect().top),
    losingChip: [...document.querySelectorAll('.qchip')].map(b => b.textContent.trim()),
    codNotLoss: [...document.querySelectorAll('button')].some(b => (b.getAttribute('aria-label')||'').includes('price is not a loss')),
    guardText: document.querySelector('.guard')?.textContent.trim(),
    counterOffered: document.body.innerText.includes('Counter instead'),
    overflow: document.documentElement.scrollWidth - innerWidth };
})()`);
// Counter the lead slip at Rp45.000 through the real form.
await ev(`(() => { const d = document.querySelector('details.counter'); d.open = true;
  d.querySelector('[name=counterUnit]').value = '45000';
  d.querySelector('button[type=submit]').click(); })()`);
await sleep(800);
const afterCounter = await ev(`({ counterReceipt: document.body.innerText.includes('Counter receipt'),
  reply: document.body.innerText.includes('Counter: 10 × Practice candle at Rp45.000'),
  noHold: document.body.innerText.includes('Nothing is held until the buyer accepts'),
  leadGone: !document.body.innerText.includes('Slip #2 ·') })`);
// Money tail: send details (prefilled practice form), then Paid.
await ev(`[...document.querySelectorAll('button')].find(b => b.textContent.includes('Sent payment details')).click()`);
await sleep(800);
await ev(`[...document.querySelectorAll('button')].find(b => /paid — keep held/.test(b.textContent)).click()`);
await sleep(800);
const afterPaid = await ev(`({ reconciles: document.body.innerText.includes('goods Rp100.000 + delivery Rp10.000 = due Rp110.000 paid to you directly') })`);
console.log(JSON.stringify({ before, afterCounter, afterPaid, errors }, null, 1));
const pass = before.losingChip.includes('Losing 3') && before.codNotLoss && before.counterOffered
  && before.approveBottom <= before.tabTop && before.overflow <= 0
  && afterCounter.counterReceipt && afterCounter.reply && afterCounter.noHold && afterCounter.leadGone
  && afterPaid.reconciles && !errors.length;
console.log(pass ? 'qa-counter PASS' : 'qa-counter FAIL');
proc.kill(); app.server.close(); process.exit(pass ? 0 : 1);
