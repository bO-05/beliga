// Returns tail QA (unit 58): delivered used to vanish, so a buyer
// return had no desk home. The practice desk drives the whole tail to
// delivered in Chromium, checks the folded return window is
// density-safe (one summary line, phone docH contract holds), opens
// it, records a sellable return with the checked guard, and verifies
// restock on the receipt plus overflow/small targets at
// 360/390/768/1280. Screenshots are not proof; driven state is.
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { createApp } from './src/server.js';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beliga-return-'));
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
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 800, deviceScaleFactor: 1, mobile: true });
await send('Page.navigate', { url: base + '/try' }); await sleep(600);
const tap = async label => { await ev(`[...document.querySelectorAll('button')].find(b => b.textContent.includes(${JSON.stringify(label)})).click()`); await sleep(800); };
await tap('Sent payment details');
await tap('paid — keep held');
await tap('Packed #1');
await tap('Dispatched #1');
await tap('Delivered #1');
const folded = await ev(`(() => {
  const fold = document.querySelector('#delivered');
  const summary = fold?.querySelector('summary');
  return { window: document.body.innerText.includes('Delivered — return window (1)'),
    foldedByDefault: !!fold && !fold.open,
    summaryH: summary ? Math.round(summary.getBoundingClientRect().height) : 0,
    docH: document.documentElement.scrollHeight,
    overflow: document.documentElement.scrollWidth - innerWidth };
})()`);
// Open the fold, check the slip, then record the return as she would:
// condition radio + checked guard naming the refund, then the tap.
await ev(`document.querySelector('#delivered summary').click()`); await sleep(300);
const slip = await ev(`(() => {
  const input = document.querySelector('[name=refundRupiah]');
  return { prefilled: input?.value === '100000',
    guardNamesRefund: document.body.innerText.includes('I send the Rp100.000 refund myself'),
    guardNamesCap: document.body.innerText.includes('above my Rp25.000 refund cap'),
    sellable: !!document.querySelector('[name=condition][value=sellable]'),
    damaged: !!document.querySelector('[name=condition][value=damaged]') };
})()`);
await ev(`document.querySelector('[name=condition][value=sellable]').click();
  document.querySelector('#delivered [name=confirm]').click();`); await sleep(200);
await tap('record return #1');
const done = await ev(`({ receipt: document.body.innerText.includes('Return receipt'),
  restock: document.body.innerText.includes('stock 38 → 40'),
  windowEmpty: document.body.innerText.includes('Delivered — return window (0)'),
  overflow: document.documentElement.scrollWidth - innerWidth })`);
const widths = {};
for (const w of [360, 390, 768, 1280]) {
  await send('Emulation.setDeviceMetricsOverride', { width: w, height: 800, deviceScaleFactor: 1, mobile: w < 768 });
  await send('Page.navigate', { url: base + '/try' }); await sleep(600);
  widths[w] = await ev(`(() => {
    let small = 0; const smallEls = []; document.querySelectorAll('button,input,a,summary,label.guard').forEach(el => { if (el.tagName === 'INPUT' && el.closest('label.guard')) return; const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0 && r.height < 48 && el.offsetParent !== null) { small++; smallEls.push(el.tagName + ':' + (el.name || el.textContent.trim().slice(0, 24)) + ':' + Math.round(r.height)); } });
    return { overflow: document.documentElement.scrollWidth - innerWidth, small, smallEls,
      docH: document.documentElement.scrollHeight };
  })()`);
}
console.log(JSON.stringify({ folded, slip, done, widths, errors }, null, 1));
const pass = folded.window && folded.foldedByDefault && folded.summaryH >= 48
  && folded.docH < 2600 && folded.overflow <= 0
  && slip.prefilled && slip.guardNamesRefund && slip.guardNamesCap && slip.sellable && slip.damaged
  && done.receipt && done.restock && done.windowEmpty && done.overflow <= 0
  && [360, 390, 768, 1280].every(w => widths[w].overflow <= 0 && widths[w].small === 0)
  && !errors.length;
console.log(pass ? 'qa-return PASS' : 'qa-return FAIL');
proc.kill(); app.server.close(); process.exit(pass ? 0 : 1);
