// Practice-desk QA: a stranger approves, declines, revokes and resets on
// invented products; the real desk must not move. Interactive Chromium,
// DOM/state assertions at 360/390/768/1280. Screenshots are not proof.
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { createApp } from './src/server.js';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beliga-try-'));
const app = createApp({ dataDir: dir });
await new Promise(r => app.server.listen(0, r));
const base = `http://127.0.0.1:${app.server.address().port}`;
const { findChrome } = await import('./tools/chrome.mjs'); const chrome = findChrome();
const proc = spawn(chrome, ['--headless', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=9359', 'about:blank'], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let ws;
for (let i = 0; i < 50; i++) { try { const t = await (await fetch('http://127.0.0.1:9359/json')).json(); ws = new WebSocket(t[0].webSocketDebuggerUrl); break; } catch { await sleep(200); } }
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
const out = { widths: {} };
const realBefore = { pending: app.store.pending.length, receipts: app.store.ledger.receipts.length };
// Real taps at 390: approve below-floor ask, decline refund, revoke, reset.
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 900, deviceScaleFactor: 1, mobile: true });
await send('Page.navigate', { url: base + '/try' }); await sleep(500);
out.arrive = await ev(`({ waiting: document.querySelector('.queue .n')?.textContent === '6',
  labelled: document.body.innerText.includes('invented products'),
  noReal: !document.body.innerText.includes('9.500') })`);
await ev(`(()=>{const f=document.querySelector('form[action="/api/try/pending/2/approve"]');const g=f.querySelector('.guard input');if(g)g.click();f.querySelector('button').click()})()`); await sleep(600);
out.approve = await ev(`({ receipt: document.body.innerText.includes('Approval receipt'),
  stock: document.body.innerText.includes('stock 38 → 28'),
  waiting1: document.querySelector('.queue .n')?.textContent === '5',
  held: document.body.innerText.includes('Held for payment (2)') })`);
await ev(`document.querySelector('form[action="/api/try/pending/3/decline"] button').click()`); await sleep(600);
for (const id of [4,5,6,7]) { await ev(`document.querySelector('form[action="/api/try/pending/${id}/decline"] button').click()`); await sleep(600); }
// Money tail taps: send payment details on seeded hold, then Paid.
await ev(`document.querySelector('form[action="/api/try/holds/1/payable"] button').click()`); await sleep(600);
out.payable = await ev(`({ receipt: document.body.innerText.includes('Payment details sent receipt') })`);
await ev(`document.querySelector('form[action="/api/try/holds/1/paid"] button').click()`); await sleep(600);
out.paid = await ev(`({ receipt: document.body.innerText.includes('Paid receipt'),
  strip: document.body.innerText.includes('held unpaid') })`);
await ev(`document.querySelector('form[action="/api/try/revoke/discount"] button').click()`); await sleep(600);
out.revoke = await ev(`({ revoked: document.body.innerText.includes('Discount rule revoked'),
  waiting0: document.querySelector('.queue .n')?.textContent === '0' })`);
await ev(`document.querySelector('form[action="/api/try/reset"] button').click()`); await sleep(600);
out.reset = await ev(`({ waiting2: document.querySelector('.queue .n')?.textContent === '6' })`);
for (const width of [360, 390, 768, 1280]) {
  await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 768 });
  await send('Page.navigate', { url: base + '/try' }); await sleep(400);
  out.widths[width] = await ev(`(() => {
    const small = [...document.querySelectorAll('a,button,input')].filter(el => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && r.height < 48 && r.left >= 0 && !(el.type === 'checkbox' && el.closest('label') && el.closest('label').getBoundingClientRect().height >= 48) && getComputedStyle(el).visibility !== 'hidden';
    }).length;
    const banned = [...document.querySelectorAll('*')].filter(el => {
      const s = getComputedStyle(el);
      return parseFloat(s.borderLeftWidth) >= 3 && s.borderLeftStyle !== 'none';
    }).length;
    return { overflow: document.documentElement.scrollWidth > innerWidth + 1,
      smallTargets: small, accentBars: banned,
      hero: document.body.innerText.includes('Practice desk.') };
  })()`);
}
out.realUntouched = app.store.pending.length === realBefore.pending
  && app.store.ledger.receipts.length === realBefore.receipts;
out.errors = errors;
console.log(JSON.stringify(out, null, 1));
const pass = out.arrive.waiting && out.arrive.labelled && out.arrive.noReal
  && out.approve.receipt && out.approve.stock && out.approve.waiting1 && out.approve.held && out.payable.receipt && out.paid.receipt && out.paid.strip
  && out.revoke.revoked && out.revoke.waiting0 && out.reset.waiting2
  && Object.values(out.widths).every(w => !w.overflow && w.smallTargets === 0 && w.accentBars === 0 && w.hero)
  && out.realUntouched && errors.length === 0;
console.log(pass ? 'QA-TRY PASS' : 'QA-TRY FAIL');
proc.kill(); app.server.close(); fs.rmSync(dir, { recursive: true, force: true });
process.exit(pass ? 0 : 1);
