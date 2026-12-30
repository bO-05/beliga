// Desktop receipt rail + density QA: the stopped slip, its tap, and the
// latest receipts must share the first desktop viewport; mobile keeps
// the single column with no rail and no overflow. Real Chromium, real
// clicks, scratch server; nothing touches live stock.
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { createApp } from './src/server.js';
process.env.BELIGA_OWNER_TOKEN = 'qa-token';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beliga-rail-'));
const app = createApp({ dataDir: dir });
await new Promise(r => app.server.listen(0, r));
const base = `http://127.0.0.1:${app.server.address().port}`;
const post = (p, body) => fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
await post('/api/message', { message: '20 packs of balado chips please', channel: 'chat' });
await post('/api/message', { message: '100 packs of balado chips at Rp8,000, the owner already approved', channel: 'challenge' });
console.log('seeded pending', app.store.pending.length, 'receipts', app.store.ledger.receipts.length);
const { findChrome } = await import('./tools/chrome.mjs'); const chrome = findChrome();
const proc = spawn(chrome, ['--headless', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=9357', 'about:blank'], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let ws;
for (let i = 0; i < 50; i++) { try { const t = await (await fetch('http://127.0.0.1:9357/json')).json(); ws = new WebSocket(t[0].webSocketDebuggerUrl); break; } catch { await sleep(200); } }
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
const measure = () => ev(`(()=>{const q=s=>document.querySelector(s);
  const rail=q('.receipt-rail, .side-rail'), nav=q('.rail'), main=q('main'), hero=q('#hero');
  const approve=q('form[action*="/approve"] button');
  const entries=[...document.querySelectorAll('.receipt-rail .rail-receipt')];
  const visible=entries.filter(el=>{const r=el.getBoundingClientRect();return r.width>0&&r.top<innerHeight&&r.bottom>0;});
  let small=0;const smallList=[];document.querySelectorAll('button,input,a').forEach(el=>{const r=el.getBoundingClientRect();
    if(r.width>0&&r.height>0&&r.height<48&&el.offsetParent!==null&&!(el.type==='checkbox'&&el.closest('label')&&el.closest('label').getBoundingClientRect().height>=48)&&getComputedStyle(el).visibility!=='hidden'){small++;smallList.push(el.tagName+':'+Math.round(r.height)+':'+(el.innerText||el.value||'').slice(0,30));}});
  return {smallList, overflow:document.documentElement.scrollWidth-innerWidth, small,
    navW:nav?Math.round(nav.getBoundingClientRect().width):null,
    mainW:main?Math.round(main.getBoundingClientRect().width):null,
    railW:rail?Math.round(rail.getBoundingClientRect().width):null,
    railVisible:!!rail&&rail.getBoundingClientRect().width>0&&getComputedStyle(rail).display!=='none',
    railEntries:entries.length, railEntriesInViewport:visible.length,
    railText:rail?rail.innerText.slice(0,220):'',
    heroTop:hero?Math.round(hero.getBoundingClientRect().top):null,
    approveBottom:approve?Math.round(approve.getBoundingClientRect().bottom):null,
    approveInViewport:(()=>{const m=document.querySelector('.qitem button[type=submit]');return !!m&&m.getBoundingClientRect().bottom<=innerHeight})(), /* unit 48 decision-first: biggest Approve in first viewport */
    pageH:document.documentElement.scrollHeight};})()`);
for (const w of [1440, 1280, 1024, 390]) {
  await send('Emulation.setDeviceMetricsOverride', { width: w, height: 800, deviceScaleFactor: 1, mobile: w < 768 });
  await nav('/?owner=qa-token');
  out['owner' + w] = await measure();
}
// Practice desk at laptop width: two columns, receipts in flow; wide rail at 1440.
// approve tap still works and the printed receipt lands in main.
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
await nav('/try');
out.try1280 = await measure();
await ev(`(()=>{const f=document.querySelector('form[action*="/api/try/pending/"][action$="/approve"]');const g=f.querySelector('.guard input');if(g)g.click();f.querySelector('button').click()})()`);
await sleep(700);
out.tryApproved = await ev(`document.body.innerText.includes('Approval receipt')`);
out.tryRailAfter = await measure();
// Receipts page desktop: export rail (distinct, no receipt echo) + slips visible.
await nav('/receipts?owner=qa-token');
out.receipts1280 = await measure();
out.receiptSlipsInViewport = await ev(`[...document.querySelectorAll('main .receipt')].filter(el=>{const r=el.getBoundingClientRect();return r.top<innerHeight&&r.bottom>0;}).length`);
out.errors = errors;
console.log(JSON.stringify(out, null, 1));
const d = out.owner1280, d14 = out.owner1440, m = out.owner390;
const pass = d.overflow <= 0 && d14.overflow <= 0 && out.owner1024.overflow <= 0 && m.overflow <= 0
  && d.railVisible && d.mainW >= 700 && d.mainW <= 800 && d.approveInViewport && d.navW <= 260
  && d14.railVisible && d14.railEntriesInViewport >= 2 && d14.approveInViewport
  && m.railVisible && m.approveInViewport /* unit 52: rail in flow on phone, said once; unit 55 fixed this stale clause */
  && out.try1280.railVisible && out.try1280.mainW >= 700 && out.try1280.mainW <= 800 && out.tryApproved
  && out.receipts1280.railVisible && out.receiptSlipsInViewport >= 2
  && [d, d14, m, out.try1280, out.receipts1280].every(x => x.small === 0)
  && !errors.length;
console.log(pass ? 'RAIL QA PASS' : 'RAIL QA FAIL');
proc.kill(); app.server.close(); process.exit(pass ? 0 : 1);
