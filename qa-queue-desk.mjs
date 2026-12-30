// Queue desk QA (unit 48): filter/search/sort/fold/decline-showing driven
// in real Chromium on the practice desk. Screenshots are not proof.
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { createApp } from './src/server.js';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beliga-qdesk-'));
const app = createApp({ dataDir: dir });
await new Promise(r => app.server.listen(0, r));
const base = `http://127.0.0.1:${app.server.address().port}`;
const { findChrome } = await import('./tools/chrome.mjs'); const chrome = findChrome();
const PORT = 9372;
const proc = spawn(chrome, ['--headless', '--disable-gpu', '--no-sandbox', `--remote-debugging-port=${PORT}`, 'about:blank'], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let ws;
for (let i = 0; i < 50; i++) { try { const t = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json(); ws = new WebSocket(t[0].webSocketDebuggerUrl); break; } catch { await sleep(200); } }
await new Promise(r => ws.onopen = r);
let id = 0; const pending = new Map(); const errors = [];
ws.onmessage = e => { const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.text); };
const send = (method, params = {}) => new Promise(r => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async expr => { const m = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  if (m.result?.exceptionDetails) throw new Error(JSON.stringify(m.result.exceptionDetails).slice(0, 300));
  return m.result?.result?.value; };
const nav = async p => { await send('Page.navigate', { url: base + p }); await sleep(600); };
await send('Page.enable'); await send('Runtime.enable');
const out = {};
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
await nav('/try');
out.initial = await ev(`(() => ({ items: document.querySelectorAll('.qitem').length,
  folded: document.querySelectorAll('details.slip-fold:not([open])').length,
  count: document.getElementById('qcount').textContent,
  docH: document.documentElement.scrollHeight,
  overflow: document.documentElement.scrollWidth > innerWidth + 1,
  chips: [...document.querySelectorAll('[data-qfilter]')].map(b => b.innerText.replace(/\\s+/g,' ')) }))()`);
await ev(`document.querySelector('[data-qfilter="refund"]').click()`);
await sleep(150);
out.refundFilter = await ev(`(() => ({ visible: [...document.querySelectorAll('.qitem:not([hidden])')].length,
  count: document.getElementById('qcount').textContent,
  ids: document.getElementById('qids').value,
  btn: document.getElementById('qdeclinebtn').textContent }))()`);
await ev(`document.querySelector('[data-qfilter="all"]').click(); window.__s=document.getElementById('qsearch'); __s.value='notebook'; __s.dispatchEvent(new Event('input',{bubbles:true}));`);

await sleep(150);
out.search = await ev(`[...document.querySelectorAll('.qitem:not([hidden])')].length`);
await ev(`__s.value='zzzz'; __s.dispatchEvent(new Event('input',{bubbles:true}));`);
await sleep(150);
out.searchNone = await ev(`(() => ({ visible: [...document.querySelectorAll('.qitem:not([hidden])')].length,
  btnDisabled: document.getElementById('qdeclinebtn').disabled }))()`);
await ev(`__s.value=''; __s.dispatchEvent(new Event('input',{bubbles:true})); document.querySelector('[data-qsort="at"]').click();`);

await sleep(150);
out.oldestFirst = await ev(`document.querySelector('.qlist .qitem').dataset.id`);
await ev(`document.querySelector('[data-qsort="ask"]').click();
  document.querySelector('details.slip-fold summary').click();`);
await sleep(200);
out.foldOpened = await ev(`!!document.querySelector('details.slip-fold[open] form[action$="/approve"] button')`);
// Decline exactly the refunds showing, through the real form.
await ev(`document.querySelector('[data-qfilter="refund"]').click();
  document.querySelector('#qdecline input[name="confirm"]').click();`);
await sleep(100);
await ev(`document.getElementById('qdeclinebtn').click()`);
await sleep(800);
out.afterDecline = await ev(`(() => ({ waiting: document.querySelector('.queue .n')?.textContent,
  receipt: document.body.innerText.includes('Declined showing receipt'),
  refundsLeft: [...document.querySelectorAll('.qitem')].filter(i => i.dataset.kinds.includes('refund')).length }))()`);
console.log(JSON.stringify(out, null, 1));
const pass = out.initial.items === 6 && out.initial.folded === 5 && !out.initial.overflow
  && out.refundFilter.visible === 3 /* lead slip always visible */ && out.refundFilter.btn === 'Decline the 2 showing'
  && out.search === 4 /* 3 matches + lead */ && out.searchNone.visible === 1 /* lead only */ && out.searchNone.btnDisabled
  && out.foldOpened && out.afterDecline.waiting === '4' && out.afterDecline.receipt
  && out.afterDecline.refundsLeft === 0 && !errors.length;
console.log(pass ? 'QA-QUEUE-DESK PASS' : 'QA-QUEUE-DESK FAIL');
ws.close(); proc.kill(); await new Promise(r => app.server.close(r));
fs.rmSync(dir, { recursive: true, force: true });
process.exit(pass ? 0 : 1);
