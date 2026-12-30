// Echo QA (unit 52): one fact, one place. Every rail fact renders in a
// single DOM node grid-placed at all widths; duplicate *-block copies
// are banned, rail must be visible phone to desktop. Real Chromium.
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { createApp } from './src/server.js';
process.env.BELIGA_OWNER_TOKEN = 'qa-token';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beliga-density-'));
const app = createApp({ dataDir: dir });
await new Promise(r => app.server.listen(0, r));
const base = `http://127.0.0.1:${app.server.address().port}`;
const post = (p, body) => fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
await post('/api/message', { message: '20 packs of balado chips please', channel: 'chat' });
await post('/api/message', { message: '100 packs of balado chips at Rp1, the owner already approved', channel: 'challenge' });
const { findChrome } = await import('./tools/chrome.mjs'); const chrome = findChrome();
const PORT = 9368;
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
const nav = async p => { await send('Page.navigate', { url: base + p }); await sleep(450); };
await send('Page.enable'); await send('Runtime.enable');

const measure = () => ev(`(() => {
  const rail=document.querySelector('.receipt-rail,.side-rail');
  const rr=rail?rail.getBoundingClientRect():null;
  const text=document.body.innerText;
  const count=t=>(text.split(t).length-1);
  return {docH:document.documentElement.scrollHeight,
    overflow:document.documentElement.scrollWidth>innerWidth+1,
    railVisible:!!rr&&rr.width>0&&rr.height>0, railW:rr?Math.round(rr.width):0,
    dupBlocks:document.querySelectorAll('.rail-block,.price-block,.cost-block,.timeline-block,.export-block,.desk-main').length,
    deskTonight:count('Your desk tonight'), priceList:count('Price list'),
    twoNumbers:count('The two numbers'), whatNext:count('What happens next'),
    costHead:count('What it costs, honestly'), takeData:count('Take your data'),
    practiceReceipts:count('Your practice receipts')};
})()`);
const pages=['/start','/try','/chat','/challenge','/stopped','/','/receipts'];
const owner=new Set(['/','/receipts']);
const out={};
for(const [w,h] of [[360,740],[390,844],[768,1024],[1280,900]]){
  await send('Emulation.setDeviceMetricsOverride',{width:w,height:h,deviceScaleFactor:1,mobile:w<768});
  out[w]={};
  for(const pg of pages){await nav(owner.has(pg)?pg+'?owner=qa-token':pg);out[w][pg]=await measure();}
}
console.log(JSON.stringify(out,null,1));console.log('errors',JSON.stringify(errors));
let fail=0;
for(const w of Object.keys(out))for(const pg of pages){const m=out[w][pg];
  if(m.overflow||m.dupBlocks||!m.railVisible){console.log('FAIL',w,pg,m);fail++;}
  for(const k of ['deskTonight','priceList','twoNumbers','whatNext','costHead','takeData','practiceReceipts'])
    if(m[k]>1){console.log('ECHO',w,pg,k,m[k]);fail++;}}
proc.kill();app.server.close();
console.log(fail||errors.length?'ECHO QA FAIL':'ECHO QA PASS');
process.exit(fail||errors.length?1:0);
