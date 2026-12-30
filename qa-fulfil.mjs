// Fulfilment tail QA (unit 50): Paid used to end the order; now the
// practice desk drives payable -> Paid -> Packed -> Dispatched ->
// Delivered in Chromium at phone width, each step receipted, lead
// Approve still in the first viewport before the tail starts.
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { createApp } from './src/server.js';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beliga-fulfil-'));
const app = createApp({ dataDir: dir });
await new Promise(r => app.server.listen(0, r));
const base = `http://127.0.0.1:${app.server.address().port}`;
const { findChrome } = await import('./tools/chrome.mjs'); const chrome = findChrome();
const proc = spawn(chrome, ['--headless', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=9380', 'about:blank'], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let ws;
for (let i = 0; i < 50; i++) { try { const t = await (await fetch('http://127.0.0.1:9380/json')).json(); ws = new WebSocket(t[0].webSocketDebuggerUrl); break; } catch { await sleep(200); } }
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
const before = await ev(`(() => {
  const approve = document.querySelector('.qitem button[type=submit]');
  const tab = document.querySelector('.tabbar');
  return { approveBottom: Math.round(approve.getBoundingClientRect().bottom),
    tabTop: Math.round(tab.getBoundingClientRect().top),
    overflow: document.documentElement.scrollWidth - innerWidth,
    docH: document.documentElement.scrollHeight };
})()`);
await tap('Sent payment details');
await tap('paid — keep held');
const toPack = await ev(`({ section: document.body.innerText.includes('To pack and on the way (1)'),
  packedTap: document.body.innerText.includes('Packed #1'),
  paidReceipt: document.body.innerText.includes('It moves to To pack') })`);
await tap('Packed #1');
const packed = await ev(`({ dispatchForm: document.body.innerText.includes('Dispatched #1'),
  buyerPrefilled: document.querySelector('[name=buyerName]')?.value === 'Practice buyer' })`);
await tap('Dispatched #1');
const onWay = await ev(`({ onWay: document.body.innerText.includes('On the way'),
  deliveredTap: document.body.innerText.includes('Delivered #1'),
  noRelease: !document.body.innerText.includes('Release #1 stock') })`);
await tap('Delivered #1');
const done = await ev(`({ deliveredReceipt: document.body.innerText.includes('Delivered receipt'),
  saleComplete: document.body.innerText.includes('Sale complete'),
  deskClear: !document.body.innerText.includes('To pack and on the way'),
  overflow: document.documentElement.scrollWidth - innerWidth })`);
console.log(JSON.stringify({ before, toPack, packed, onWay, done, errors }, null, 1));
const pass = before.approveBottom <= before.tabTop && before.overflow <= 0
  && toPack.section && toPack.packedTap && toPack.paidReceipt
  && packed.dispatchForm && packed.buyerPrefilled
  && onWay.onWay && onWay.deliveredTap && onWay.noRelease
  && done.deliveredReceipt && done.saleComplete && done.deskClear && done.overflow <= 0
  && !errors.length;
console.log(pass ? 'qa-fulfil PASS' : 'qa-fulfil FAIL');
proc.kill(); app.server.close(); process.exit(pass ? 0 : 1);
