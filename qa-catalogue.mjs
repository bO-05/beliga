// Catalogue price-sheet QA (unit 59): the products page was twelve
// open edit forms, 3,767px at 390 and 2,156px at 1280, no product
// tags, lowest prices on show to any shoulder. Now one folded line
// per product (tag, name, stock state, list price), search plus
// low/sold-out filters with exact counts, edit form inside the fold,
// add/reset folded. Driven in Chromium at 360/390/768/1280; a real
// edit through the fold must save and reopen on its own line.
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { createApp } from './src/server.js';
import { findChrome } from './tools/chrome.mjs';
process.env.BELIGA_OWNER_TOKEN = 'qa-token';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beliga-catalogue-'));
const app = createApp({ dataDir: dir });
await new Promise(r => app.server.listen(0, r));
const base = `http://127.0.0.1:${app.server.address().port}`;
const proc = spawn(findChrome(), ['--headless', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=9385', 'about:blank'], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let ws;
for (let i = 0; i < 50; i++) { try { const t = await (await fetch('http://127.0.0.1:9385/json')).json(); ws = new WebSocket(t[0].webSocketDebuggerUrl); break; } catch { await sleep(200); } }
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
const measure = () => ev(`(()=>{let small=0;document.querySelectorAll('button,input,a,summary').forEach(el=>{const r=el.getBoundingClientRect();
    if(r.width>0&&r.height>0&&r.height<48&&el.offsetParent!==null)small++;});
  const items=[...document.querySelectorAll('.catitem')];
  return {overflow:document.documentElement.scrollWidth-innerWidth,small,
    pageH:document.documentElement.scrollHeight,items:items.length,
    open:items.filter(i=>i.open).length,tags:document.querySelectorAll('.catitem .ptag').length,
    soldOut:document.body.innerText.includes('sold out'),
    summary:document.querySelector('.queue')?.innerText.replace(/\\n/g,' ')||'',
    addFolded:[...document.querySelectorAll('details.fold summary')].some(s=>s.innerText.includes('Add a product'))};})()`);
const out = {};
for (const w of [360, 390, 768, 1280]) {
  await send('Emulation.setDeviceMetricsOverride', { width: w, height: 800, deviceScaleFactor: 1, mobile: w < 768 });
  await send('Page.navigate', { url: base + '/catalogue?owner=qa-token' }); await sleep(600);
  out[w] = await measure();
}
// Search narrows to one line; sold-out filter shows exactly the one
// seeded sold-out product; All restores the shelf.
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 800, deviceScaleFactor: 1, mobile: true });
await send('Page.navigate', { url: base + '/catalogue?owner=qa-token' }); await sleep(600);
out.search = await ev(`(()=>{const s=document.getElementById('catsearch');s.value='kerupuk';s.dispatchEvent(new Event('input',{bubbles:true}));
  const vis=[...document.querySelectorAll('.catitem')].filter(i=>!i.hidden);
  return {shown:vis.length,name:vis[0]?.querySelector('.cname')?.innerText||'',count:document.getElementById('catcount').innerText};})()`);
out.filterOut = await ev(`(()=>{document.getElementById('catsearch').value='';document.getElementById('catsearch').dispatchEvent(new Event('input',{bubbles:true}));
  document.querySelector('[data-catfilter=out]').click();
  const vis=[...document.querySelectorAll('.catitem')].filter(i=>!i.hidden);
  return {shown:vis.length,kind:vis[0]?.dataset.kind||'',pressed:document.querySelector('[data-catfilter=out]').getAttribute('aria-pressed')};})()`);
out.filterAll = await ev(`(()=>{document.querySelector('[data-catfilter=all]').click();
  return {shown:[...document.querySelectorAll('.catitem')].filter(i=>!i.hidden).length};})()`);
// Real edit through the fold: open BLG-01, raise list price, save;
// the redirect reopens that line with the notice and new price.
await ev(`document.querySelector('#cat-BLG-01 summary').click()`); await sleep(200);
out.foldEdit = await ev(`(()=>{const d=document.querySelector('#cat-BLG-01');
  const f=d.querySelector('form');f.elements.listUnitPrice.value=11000;
  return {open:d.open,floorInside:!!f.elements.floorUnitPrice};})()`);
await ev(`document.querySelector('#cat-BLG-01 form').requestSubmit()`); await sleep(800);
out.saved = await ev(`(()=>{const d=document.querySelector('#cat-BLG-01');
  return {open:!!d?.open,notice:document.body.innerText.includes('Saved BLG-01'),
    price:d?.querySelector('.cprice')?.innerText||''};})()`);
console.log(JSON.stringify({ ...out, errors }, null, 1));
const ok = [360, 390, 768, 1280].every(w => out[w].overflow <= 0 && out[w].small === 0
    && out[w].items === 12 && out[w].open === 0 && out[w].tags === 12 && out[w].soldOut && out[w].addFolded)
  && out[390].pageH < 1900 && out[360].pageH < 2100 && out[1280].pageH < 1300
  && out.search.shown === 1 && out.search.name.includes('Kerupuk')
  && out.filterOut.shown === 1 && out.filterOut.kind === 'out' && out.filterOut.pressed === 'true'
  && out.filterAll.shown === 12
  && out.foldEdit.open && out.foldEdit.floorInside
  && out.saved.open && out.saved.notice && out.saved.price.includes('11.000')
  && errors.length === 0;
console.log(ok ? 'CATALOGUE QA PASS' : 'CATALOGUE QA FAIL');
proc.kill(); app.server.close();
process.exit(ok ? 0 : 1);
