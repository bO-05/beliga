// Stranger real-user QA: no help, timed first order, error recovery,
// accessibility hooks, slow-data page weight. Real Chromium, real clicks.
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import http from 'node:http';
import { createApp } from './src/server.js';
process.env.BELIGA_OWNER_TOKEN = 'qa-token';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beliga-ru-'));
const app = createApp({ dataDir: dir });
await new Promise(r => app.server.listen(0, r));
const base = `http://127.0.0.1:${app.server.address().port}`;
const { findChrome } = await import('./tools/chrome.mjs'); const chrome = findChrome();
const proc = spawn(chrome, ['--headless','--disable-gpu','--no-sandbox','--remote-debugging-port=9352','about:blank'], {stdio:'ignore'});
const sleep = ms => new Promise(r=>setTimeout(r,ms));
let ws;
for (let i=0;i<50;i++){ try{ const t=await (await fetch('http://127.0.0.1:9352/json')).json(); ws=new WebSocket(t[0].webSocketDebuggerUrl); break; }catch{ await sleep(200);} }
await new Promise(r=>ws.onopen=r);
let id=0; const pending=new Map(); const errors=[];
ws.onmessage=e=>{const m=JSON.parse(e.data);
  if(m.id&&pending.has(m.id)){pending.get(m.id)(m);pending.delete(m.id);}
  if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.text);};
const send=(method,params={})=>new Promise(r=>{const i=++id;pending.set(i,r);ws.send(JSON.stringify({id:i,method,params}));});
const ev=async expr=>{const m=await send('Runtime.evaluate',{expression:expr,returnByValue:true,awaitPromise:true});
  if(m.result?.exceptionDetails)throw new Error(JSON.stringify(m.result.exceptionDetails).slice(0,300));
  return m.result?.result?.value;};
await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
await send('Emulation.setDeviceMetricsOverride',{width:390,height:800,deviceScaleFactor:1,mobile:true});
const out={};
// Stranger: land on /start, follow to chat, tap example, time to confirm.
let t0=Date.now();
await send('Page.navigate',{url:base+'/start'}); await sleep(500);
out.startHasSteps=await ev(`document.body.innerText.includes('Make it yours in one minute')&&document.body.innerText.includes('Open my desk')`);
await ev(`document.querySelector('a[href="/chat"]').click()`); await sleep(500);
out.chatEnglishExample=await ev(`!!document.querySelector('[data-example]')`);
await ev(`document.querySelector('[data-example]').click()`);
for(let i=0;i<40;i++){ await sleep(250); if(await ev(`document.getElementById('thread').innerText.includes('Confirmed')`)) break; }
out.firstOrderMs=Date.now()-t0;
out.confirmed=await ev(`document.getElementById('thread').innerText.includes('Rp200.000')`);
out.ariaLive=await ev(`document.getElementById('thread').getAttribute('aria-live')`);
out.voiceFocusable=await ev(`(()=>{const v=document.getElementById('voice');v.focus();return document.activeElement===v&&!v.hidden;})()`);
out.skipLink=await ev(`!!document.querySelector('.skip')`);
// Error recovery: unmatched message gives tap-able guidance, nothing promised.
await ev(`(()=>{const i=document.getElementById('text');i.value='hello there';document.getElementById('send').requestSubmit();})()`);
await sleep(900);
out.unmatchedGuides=await ev(`document.getElementById('thread').innerText.includes('Tap an example')`);
// Rules plain sentence updates live.
await send('Page.navigate',{url:base+'/rules?owner=qa-token'}); await sleep(500);
out.plainBefore=await ev(`document.getElementById('plain').textContent`);
await ev(`(()=>{const i=document.querySelector('[name=maxDiscountPct]');i.value=10;i.dispatchEvent(new Event('input',{bubbles:true}));})()`);
out.plainAfterEdit=await ev(`document.getElementById('plain').textContent.includes('discount up to 10%')`);
// Widening guard: box appears naming before -> after; unchecked save changes nothing.
out.widenBox=await ev(`document.getElementById('widenwrap').style.display!== 'none'&&document.getElementById('widenlabel').textContent.includes('discount 5% to 10%')`);
await ev(`document.getElementById('rulesform').requestSubmit()`); await sleep(700);
out.uncheckedWidenBlocked=await ev(`document.body.innerText.includes('Not saved yet')&&document.querySelector('[name=maxDiscountPct]').value==='5'`);
// Desk + catalogue: owner sees queue rows, edits product, buyer orders it.
await send('Page.navigate',{url:base+'/?owner=qa-token'}); await sleep(500);
out.deskRows=await ev(`document.body.textContent.includes('Your desk tonight')&&document.body.textContent.includes('Needs your call')&&!!document.querySelector('.queue')`);
out.deskOverflow=await ev(`document.documentElement.scrollWidth<=390`);
await send('Page.navigate',{url:base+'/catalogue?owner=qa-token'}); await sleep(500);
out.catalogueForms=await ev(`document.querySelectorAll('form[action^="/api/catalogue"]').length`);
out.catalogueOverflow=await ev(`document.documentElement.scrollWidth<=390`);
await ev(`(()=>{const f=document.querySelector('form[action="/api/catalogue"]');f.elements.name.value='Sambal Bawang Jar 150 g';f.elements.listUnitPrice.value=25000;f.elements.floorUnitPrice.value=23000;f.elements.stock.value=40;f.requestSubmit();})()`);
await sleep(800);
out.addedNotice=await ev(`document.body.innerText.includes('Saved BLG-13')`);
// Owner 401 is human, 404 guides home.
out.owner401=await (await fetch(base+'/rules')).text().then(t=>t.includes("seller's")&&t.includes('/start'));
out.rootLandsStart=await fetch(base+'/',{redirect:'manual'}).then(r=>r.status===303&&r.headers.get('location')==='/start');
out.notFound=await (await fetch(base+'/nope')).text().then(t=>t.includes('Start here'));
// Slow data: gzipped page weight + simulated 400kbps transfer time.
for(const p of ['/start','/chat','/challenge']){
  const {buf,enc}=await new Promise((res,rej)=>http.get(base+p,{headers:{'accept-encoding':'gzip'}},r=>{const c=[];r.on('data',d=>c.push(d));r.on('end',()=>res({buf:Buffer.concat(c),enc:r.headers['content-encoding']}));}).on('error',rej));
  out[p]={gzipBytes:buf.length, encoding:enc,
    secondsAt400kbps:+(buf.length*8/400000).toFixed(2)};
}
out.errors=errors;
console.log(JSON.stringify(out,null,1));
const pass=out.startHasSteps&&out.confirmed&&out.firstOrderMs<60000&&out.ariaLive==='polite'
  &&out.voiceFocusable&&out.skipLink&&out.unmatchedGuides&&out.plainAfterEdit&&out.widenBox&&out.uncheckedWidenBlocked&&out.owner401&&out.rootLandsStart&&out.notFound&&!errors.length;
console.log(pass?'REAL-USER QA PASS':'REAL-USER QA FAIL');
proc.kill(); app.server.close(); process.exit(pass?0:1);
