// Start-page single-door QA (unit 56): one seller door first (her
// numbers), three feel-it doors after, restore folded for returning
// sellers only. Before unit 56 the restore form sat open between the
// form and six competing steps (two to /try, one looping to #yours),
// burying the practice door at 1233px on a 390 phone. Real Chromium,
// real clicks, scratch server; nothing touches live.
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { createApp } from './src/server.js';
import { findChrome } from './tools/chrome.mjs';
process.env.BELIGA_OWNER_TOKEN = 'qa-start-token';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beliga-start-'));
const app = createApp({ dataDir: dir });
await new Promise(r => app.server.listen(0, r));
const base = `http://127.0.0.1:${app.server.address().port}`;
const proc = spawn(findChrome(), ['--headless', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=9371', 'about:blank'], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let ws;
for (let i = 0; i < 50; i++) { try { const t = await (await fetch('http://127.0.0.1:9371/json')).json(); ws = new WebSocket(t[0].webSocketDebuggerUrl); break; } catch { await sleep(200); } }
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
const measure = () => ev(`(()=>{const byText=t=>{const el=[...document.querySelectorAll('button,a,summary')].find(e=>e.innerText&&e.innerText.includes(t));if(!el)return null;const r=el.getBoundingClientRect();return{top:Math.round(r.top+scrollY),bottom:Math.round(r.bottom+scrollY)}};
  let small=0;document.querySelectorAll('button,input,a,summary').forEach(el=>{const r=el.getBoundingClientRect();
    if(r.width>0&&r.height>0&&r.height<48&&el.offsetParent!==null)small++;});
  const restore=document.querySelector('#restore');
  return {overflow:document.documentElement.scrollWidth-innerWidth,small,pageH:document.documentElement.scrollHeight,
    yours:byText('Open my desk'),practice:byText('Practice desk.'),rob:byText('Try to rob it.'),
    steps:document.querySelectorAll('a.step').length,
    stepHrefs:[...document.querySelectorAll('a.step')].map(a=>a.getAttribute('href')),
    restoreTag:restore?restore.tagName:null,restoreOpen:restore?!!restore.open:null,
    connectDoor:!!document.querySelector('a.step[href="#yours"]')};})()`);
const out = {};
for (const w of [360, 390, 768, 1280]) {
  await send('Emulation.setDeviceMetricsOverride', { width: w, height: 800, deviceScaleFactor: 1, mobile: w < 768 });
  await send('Page.navigate', { url: base + '/start' }); await sleep(600);
  out[w] = await measure();
}
// Restore still works in one tap: open the fold, paste junk, refusal
// reopens the fold with the error and the typed card kept.
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 800, deviceScaleFactor: 1, mobile: true });
await send('Page.navigate', { url: base + '/start' }); await sleep(600);
out.restoreTap = await ev(`(()=>{const d=document.querySelector('#restore');if(!d||d.tagName!=='DETAILS')return{fold:false};
  d.querySelector('summary').click();const ta=d.querySelector('textarea[name=card]');
  return{fold:true,open:d.open,textarea:!!ta,summaryH:Math.round(d.querySelector('summary').getBoundingClientRect().height)};})()`);
await ev(`(()=>{const ta=document.querySelector('textarea[name=card]');if(!ta)return;ta.value='not a card';
  ta.closest('form').requestSubmit();})()`);
await sleep(800);
out.restoreRefused = await ev(`(()=>{const d=document.querySelector('#restore');
  return{open:d?!!d.open:null,error:document.body.innerText.includes('Not restored'),
    kept:document.querySelector('textarea[name=card]')?.value==='not a card'};})()`);
// Practice door is a real door: click lands on the practice desk.
await send('Page.navigate', { url: base + '/start' }); await sleep(600);
await ev(`[...document.querySelectorAll('a.step')].find(a=>a.innerText.includes('Practice desk.')).click()`);
await sleep(800);
out.practiceLands = await ev(`location.pathname==='/try'&&document.body.innerText.includes('Practice desk.')`);
console.log(JSON.stringify({ ...out, errors }, null, 1));
const ok = [360, 390, 768, 1280].every(w => out[w].overflow <= 0 && out[w].small === 0
    && out[w].steps === 3 && new Set(out[w].stepHrefs).size === 3 && !out[w].connectDoor
    && out[w].restoreTag === 'DETAILS' && out[w].restoreOpen === false)
  && out[390].yours.bottom <= 800 && out[1280].yours.bottom <= 800
  && out[390].practice.top < 1100
  && out.restoreTap.fold && out.restoreTap.open && out.restoreTap.textarea && out.restoreTap.summaryH >= 48
  && out.restoreRefused.open && out.restoreRefused.error && out.restoreRefused.kept
  && out.practiceLands && errors.length === 0;
console.log(ok ? 'START QA PASS' : 'START QA FAIL');
proc.kill(); app.server.close();
process.exit(ok ? 0 : 1);
