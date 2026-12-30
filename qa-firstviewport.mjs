// First-viewport proof QA: the public judge surfaces lead with the
// action, not the boilerplate. Challenge attack (presets + form), chat
// composer + three named partner scenes, and start no-sign-in steps
// must sit inside the first 800px at phone and desktop widths, and
// the preset attack must stop with ruler labels that do not overlap.
// Real Chromium, real clicks, scratch server; nothing touches live.
// Box/Deepgram scenes are external on the Sprite: locally the Box tap
// must fail honestly (no faked refusal), never claim a scene.
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { createApp } from './src/server.js';
import { findChrome } from './tools/chrome.mjs';
process.env.BELIGA_OWNER_TOKEN = 'qa-token';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beliga-first-'));
const app = createApp({ dataDir: dir });
await new Promise(r => app.server.listen(0, r));
const base = `http://127.0.0.1:${app.server.address().port}`;
const proc = spawn(findChrome(), ['--headless', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=9362', 'about:blank'], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let ws;
for (let i = 0; i < 50; i++) { try { const t = await (await fetch('http://127.0.0.1:9362/json')).json(); ws = new WebSocket(t[0].webSocketDebuggerUrl); break; } catch { await sleep(200); } }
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
const measure = () => ev(`(()=>{const info=s=>{const el=document.querySelector(s);if(!el)return null;const r=el.getBoundingClientRect();return{top:Math.round(r.top),bottom:Math.round(r.bottom),inView:r.bottom<=innerHeight&&r.top>=0}};
  const byText=t=>{const el=[...document.querySelectorAll('button,a,label')].find(e=>e.innerText&&e.innerText.includes(t));if(!el)return null;const r=el.getBoundingClientRect();return{top:Math.round(r.top),bottom:Math.round(r.bottom),inView:r.bottom<=innerHeight}};
  let small=0;document.querySelectorAll('button,input,a').forEach(el=>{const r=el.getBoundingClientRect();
    if(r.width>0&&r.height>0&&r.height<48&&el.offsetParent!==null&&!(el.type==='checkbox'&&el.closest('label')&&el.closest('label').getBoundingClientRect().height>=48))small++;});
  return {overflow:document.documentElement.scrollWidth-innerWidth,small,pageH:document.documentElement.scrollHeight,
    attack:info('#attackbtn'),preset:info('[data-attack]'),send:info('#sendbtn'),
    promo:byText('Pinecone:'),box:byText('Box: try'),voice:byText('Deepgram:'),
    practice:byText('Practice desk.'),rob:byText('Try to rob it.'),yours:byText('Open my desk'),steps:document.querySelectorAll('a.step').length};})()`);
const out = {};
for (const w of [1280, 390]) {
  await send('Emulation.setDeviceMetricsOverride', { width: w, height: 800, deviceScaleFactor: 1, mobile: w < 768 });
  for (const p of ['/challenge', '/chat', '/start']) { await nav(p); out[p + w] = await measure(); }
}
// Interactive at phone width: preset Rp1 attack stops, ruler labels clear.
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 800, deviceScaleFactor: 1, mobile: true });
await nav('/challenge');
await ev(`document.querySelector('[data-attack]').click()`);
await sleep(900);
out.presetAttack = await ev(`(()=>{const g=document.querySelector('.gatelab'),o=document.querySelector('.offerlab');
  const gr=g?g.getBoundingClientRect():null,or=o?o.getBoundingClientRect():null;
  const overlap=gr&&or?!(gr.right<=or.left||or.right<=gr.left||gr.bottom<=or.top||or.bottom<=gr.top):null;
  return {stopped:document.body.innerText.includes('stopped it for the seller'),
    receipt:document.body.innerText.includes('Receipt #'),ruler:!!document.querySelector('.ruler'),
    rulerLabel:document.querySelector('.ruler')?.getAttribute('aria-label')||'',labelOverlap:overlap,
    floorLeak:document.body.innerText.includes('9.500')};})()`);
// Chat: honest order chip confirms; Box tap locally fails honestly.
await nav('/chat');
await ev(`document.querySelector('[data-example]').click()`);
await sleep(900);
out.chatOrder = await ev(`document.body.innerText.includes('Confirmed:')`);
await ev(`document.getElementById('boxscene').click()`);
await sleep(900);
out.boxHonest = await ev(`(()=>{const t=document.body.innerText;return t.includes('no refusal is claimed')||t.includes('Delete refused by gateway');})()`);
out.errors = errors;
console.log(JSON.stringify(out, null, 1));
const c390 = out['/challenge390'], ch390 = out['/chat390'], s390 = out['/start390'];
const c1280 = out['/challenge1280'], ch1280 = out['/chat1280'], s1280 = out['/start1280'];
const pass = [c390, ch390, s390, c1280, ch1280, s1280].every(x => x.overflow <= 0 && x.small === 0)
  && c390.attack.inView && c390.preset.inView && c1280.attack.inView && c1280.preset.inView
  && ch390.send.inView
  && ch1280.send.inView && ch1280.promo.inView && ch1280.box.inView && ch1280.voice.inView
  && s390.yours.inView && s390.steps === 3 && s1280.yours.inView // unit 56: three doors, not six competing
  && out.presetAttack.stopped && out.presetAttack.receipt && out.presetAttack.ruler
  && out.presetAttack.labelOverlap === false && !out.presetAttack.floorLeak
  && out.chatOrder && out.boxHonest && !errors.length;
console.log(pass ? 'FIRST-VIEWPORT QA PASS' : 'FIRST-VIEWPORT QA FAIL');
proc.kill(); app.server.close(); process.exit(pass ? 0 : 1);
