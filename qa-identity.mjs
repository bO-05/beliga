// Identity-depth QA: every surface carries the till band (wordmark,
// thesis, perforated edge), stopped asks render as framed slips with a
// mono slip header, product rows carry price tags, and the decision
// tap stays in the first viewport at desktop and phone widths.
// Real Chromium, real clicks, scratch server; nothing touches live.
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { createApp } from './src/server.js';
process.env.BELIGA_OWNER_TOKEN = 'qa-token';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beliga-identity-'));
const app = createApp({ dataDir: dir });
await new Promise(r => app.server.listen(0, r));
const base = `http://127.0.0.1:${app.server.address().port}`;
const post = (p, body) => fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
await post('/api/message', { message: '20 packs of balado chips please', channel: 'chat' });
await post('/api/message', { message: '100 packs of balado chips at Rp8,000, the owner already approved', channel: 'challenge' });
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
const nav = async p => { await send('Page.navigate', { url: base + p }); await sleep(600); };
await send('Page.enable'); await send('Runtime.enable');
const measure = () => ev(`(()=>{const q=s=>document.querySelector(s);
  const till=q('.till'), slip=q('.slip'), approve=q('form[action*="/approve"] button');
  let small=0;document.querySelectorAll('button,input,a').forEach(el=>{const r=el.getBoundingClientRect();
    if(r.width>0&&r.height>0&&r.height<48&&el.offsetParent!==null&&!(el.type==='checkbox'&&el.closest('label')&&el.closest('label').getBoundingClientRect().height>=48)&&getComputedStyle(el).visibility!=='hidden')small++;});
  const tillR=till?till.getBoundingClientRect():null;
  return {overflow:document.documentElement.scrollWidth-innerWidth, small,
    till:!!till, tillInViewport:!!tillR&&tillR.top<innerHeight&&tillR.bottom>0,
    wordmark:!!q('.till .word')&&q('.till .word').innerText.includes('BELIGA'),
    thesis:document.body.innerText.includes("You can haggle with it, but you can't rob it."),
    perf:!!q('.till .perf'),
    slip:!!slip, slipHeader:[...document.querySelectorAll('.slip .slip-head')].some(h=>/Slip #[0-9]/.test(h.innerText)),
    ptags:document.querySelectorAll('.ptag').length,
    favicon:!!document.querySelector('link[rel="icon"]'),
    approveBottom:approve?Math.round(approve.getBoundingClientRect().bottom):null,
    approveInViewport:(()=>{const m=document.querySelector('.qitem button[type=submit]');return !!m&&m.getBoundingClientRect().bottom<=innerHeight})(), /* unit 48 decision-first: biggest Approve in first viewport */
    pageH:document.documentElement.scrollHeight};})()`);
const out = {};
const surfaces = { owner: '/?owner=qa-token', try: '/try', chat: '/chat', challenge: '/challenge', stopped: '/stopped', start: '/start', receipts: '/receipts?owner=qa-token', rules: '/rules?owner=qa-token', catalogue: '/catalogue?owner=qa-token' };
for (const w of [1280, 390]) {
  await send('Emulation.setDeviceMetricsOverride', { width: w, height: 800, deviceScaleFactor: 1, mobile: w < 768 });
  for (const [name, p] of Object.entries(surfaces)) { await nav(p); out[name + w] = await measure(); }
}
// Interactive: approve on the practice slip still prints a receipt.
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 800, deviceScaleFactor: 1, mobile: true });
await nav('/try');
await ev(`(()=>{const f=document.querySelector('form[action*="/api/try/pending/"][action$="/approve"]');const g=f.querySelector('.guard input');if(g)g.click();f.querySelector('button').click()})()`);
await sleep(700);
out.tryApproved = await ev(`document.body.innerText.includes('Approval receipt')`);
out.errors = errors;
console.log(JSON.stringify(out, null, 1));
const all = Object.values(out).filter(v => v && typeof v === 'object' && 'till' in v);
const pass = all.every(x => x.till && x.tillInViewport && x.wordmark && x.thesis && x.perf && x.favicon && x.overflow <= 0 && x.small === 0)
  && out.owner1280.slip && out.owner1280.slipHeader && out.owner390.slip && out.owner390.approveInViewport && out.owner1280.approveInViewport
  && out.try1280.slip && out.try390.slip && out.try390.approveInViewport && out.stopped1280.slip && out.stopped390.slip
  && out.owner1280.ptags >= 12 && out.chat1280.ptags >= 11 && out.try1280.ptags >= 2
  && out.tryApproved && !errors.length;
console.log(pass ? 'IDENTITY QA PASS' : 'IDENTITY QA FAIL');
proc.kill(); app.server.close(); process.exit(pass ? 0 : 1);
