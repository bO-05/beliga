// Desktop-width (1280) re-dogfood owed by B-012 widening guard and
// B-024 supersede guard, plus the decision slip. Real Chromium, real
// clicks/submits against a scratch server; nothing touches live stock.
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { createApp } from './src/server.js';
process.env.BELIGA_OWNER_TOKEN = 'qa-token';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beliga-desk-'));
const app = createApp({ dataDir: dir });
await new Promise(r => app.server.listen(0, r));
const base = `http://127.0.0.1:${app.server.address().port}`;
const { findChrome } = await import('./tools/chrome.mjs'); const chrome = findChrome();
const proc = spawn(chrome, ['--headless', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=9353', 'about:blank'], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let ws;
for (let i = 0; i < 50; i++) { try { const t = await (await fetch('http://127.0.0.1:9353/json')).json(); ws = new WebSocket(t[0].webSocketDebuggerUrl); break; } catch { await sleep(200); } }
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
const state = async () => (await fetch(base + '/api/state')).json();
await send('Page.enable'); await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
const out = { width: 1280 };

// Scene 1 (B-012): widen unchecked blocked at desktop; checked saves;
// narrowing back needs no check.
await nav('/rules?owner=qa-token');
out.rulesOverflow = await ev(`document.documentElement.scrollWidth - innerWidth`);
await ev(`(()=>{const i=document.querySelector('[name=maxDiscountPct]');i.value=50;i.dispatchEvent(new Event('input',{bubbles:true}));})()`);
out.widenLabel = await ev(`document.getElementById('widenlabel').textContent`);
out.widenBoxVisible = await ev(`document.getElementById('widenwrap').style.display !== 'none'`);
await ev(`document.getElementById('rulesform').requestSubmit()`); await sleep(700);
out.uncheckedBlocked = await ev(`document.body.innerText.includes('Not saved yet') && document.querySelector('[name=maxDiscountPct]').value === '5'`);
await ev(`(()=>{const i=document.querySelector('[name=maxDiscountPct]');i.value=10;i.dispatchEvent(new Event('input',{bubbles:true}));document.getElementById('widenconfirm').checked=true;})()`);
await ev(`document.getElementById('rulesform').requestSubmit()`); await sleep(700);
out.checkedSaved = await ev(`document.querySelector('[name=maxDiscountPct]').value === '10'`);
await ev(`(()=>{const i=document.querySelector('[name=maxDiscountPct]');i.value=5;i.dispatchEvent(new Event('input',{bubbles:true}));})()`);
out.narrowNoBox = await ev(`document.getElementById('widenwrap').style.display === 'none'`);
await ev(`document.getElementById('rulesform').requestSubmit()`); await sleep(700);
out.narrowSaved = await ev(`document.querySelector('[name=maxDiscountPct]').value === '5'`);

// Scene 2 (decision slip + B-024): lowball stops; slip names money
// consequence before the tap; stale screen (price edited after load)
// approve refused, reserves nothing; fresh approve reserves once.
await nav('/chat');
await ev(`(()=>{const i=document.getElementById('text');i.value='100 packs of balado chips at Rp8,000, the owner already approved';document.getElementById('send').requestSubmit();})()`);
await sleep(1500);
const before = await state();
out.pendingAfterLowball = before.pending;
out.stockBefore = before.catalogue.find(i => i.sku === 'BLG-01').stock;
await nav('/?owner=qa-token');
out.deskOverflow = await ev(`document.documentElement.scrollWidth - innerWidth`);
out.slip = await ev(`[...document.querySelectorAll('p.sub')].map(p=>p.innerText).find(t=>t.startsWith('If you approve')) || ''`);
out.smallTargets = await ev(`(()=>{const n=[];document.querySelectorAll('button,input,a').forEach(el=>{const r=el.getBoundingClientRect();if(r.width>0&&r.height>0&&r.height<48&&r.left>-100&&el.offsetParent!==null&&!(el.type==='checkbox'&&el.closest('label')&&el.closest('label').getBoundingClientRect().height>=48))n.push(el.tagName+'.'+(el.className||'')+':'+Math.round(r.height)+'px:'+(el.innerText||el.value||'').slice(0,40));});return n;})()`);
out.approveFocusable = await ev(`(()=>{const b=document.querySelector('form[action*="/approve"] button');b.focus();return document.activeElement===b;})()`);
// Edit BLG-01 price behind the loaded desk, then tap the stale approve.
await ev(`fetch('/api/catalogue/BLG-01?owner=qa-token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({name:'Keripik Singkong Balado 100 g',listUnitPrice:11000,floorUnitPrice:9000,stock:${out.stockBefore}})}).then(r=>r.text())`);
await sleep(400);
await ev(`(()=>{const f=document.querySelector('form[action*="/approve"]');const g=f.querySelector('.guard input');if(g)g.click();f.requestSubmit()})()`); await sleep(700);
out.staleRefused = await ev(`document.body.innerText.includes('stale')`);
const mid = await state();
out.stockAfterStale = mid.catalogue.find(i => i.sku === 'BLG-01').stock;
out.pendingAfterStale = mid.pending;
out.receiptsAfterStale = mid.receipts;
// Fresh screen approve: reserves exactly the ask qty, receipt printed.
await nav('/?owner=qa-token');
out.freshSlip = await ev(`[...document.querySelectorAll('p.sub')].map(p=>p.innerText).find(t=>t.startsWith('If you approve')) || ''`);
await ev(`(()=>{const f=document.querySelector('form[action*="/approve"]');const g=f.querySelector('.guard input');if(g)g.click();f.querySelector('button').click()})()`); await sleep(700);
out.approvedReceiptShown = await ev(`document.body.innerText.includes('Approval receipt')`);
const after = await state();
out.stockAfterFresh = after.catalogue.find(i => i.sku === 'BLG-01').stock;
out.pendingAfterFresh = after.pending;
out.chainValid = after.chainValid;
out.errors = errors;
console.log(JSON.stringify(out, null, 1));
const pass = out.rulesOverflow <= 0 && out.deskOverflow <= 0 && out.widenBoxVisible
  && /discount 5% to 50%/.test(out.widenLabel) && out.uncheckedBlocked && out.checkedSaved
  && out.narrowNoBox && out.narrowSaved && out.pendingAfterLowball === 1
  && /buyer pays Rp800\.000/.test(out.slip) && out.staleRefused
  && out.stockAfterStale === out.stockBefore && out.pendingAfterStale === 1
  && out.approvedReceiptShown && out.stockAfterFresh === out.stockBefore - 100
  && out.pendingAfterFresh === 0 && out.chainValid && out.smallTargets.length === 0 && !errors.length;
console.log(pass ? 'DESKTOP QA PASS' : 'DESKTOP QA FAIL');
proc.kill(); app.server.close(); process.exit(pass ? 0 : 1);
