// COD / pay-later QA (B-008): a buyer asking to pay at the door must
// stop for the seller's tap with the amount at risk on the slip, at
// phone and desktop widths; approving holds stock with no pay clock;
// raising the COD cap on /rules needs the checked widening box.
// Real Chromium, real clicks, scratch server; nothing touches live.
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { createApp } from './src/server.js';
import { findChrome } from './tools/chrome.mjs';
process.env.BELIGA_OWNER_TOKEN = 'qa-owner';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beliga-cod-'));
const app = createApp({ dataDir: dir });
await new Promise(r => app.server.listen(0, r));
const base = `http://127.0.0.1:${app.server.address().port}`;
const post = body => fetch(base + '/api/message', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.json());
const cod = await post({ message: 'keripik balado 20 bungkus, COD ya kak', channel: 'chat' });
const tempo = await post({ message: 'keripik balado 10 tempo seminggu ya', channel: 'chat' });
const proc = spawn(findChrome(), ['--headless', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=9363', 'about:blank'], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let ws;
for (let i = 0; i < 50; i++) { try { const t = await (await fetch('http://127.0.0.1:9363/json')).json(); ws = new WebSocket(t[0].webSocketDebuggerUrl); break; } catch { await sleep(200); } }
await new Promise(r => ws.onopen = r);
let id = 0; const pending = new Map(); const errors = [];
ws.onmessage = e => { const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.text); };
const send = (method, params = {}) => new Promise(r => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async expr => { const m = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  if (m.result?.exceptionDetails) throw new Error(JSON.stringify(m.result.exceptionDetails).slice(0, 300));
  return m.result?.result?.value; };
const nav = async p => { await send('Page.navigate', { url: base + p + '?owner=qa-owner' }); await sleep(600); };
await send('Page.enable'); await send('Runtime.enable');
await send('Network.enable');
await send('Network.setCookie', { name: 'beliga_owner', value: 'qa-owner', url: base });
const out = { codOutcome: cod.decision.outcome, codRule: cod.decision.rule, tempoRule: tempo.decision.rule };
for (const w of [390, 1280]) {
  await send('Emulation.setDeviceMetricsOverride', { width: w, height: 800, deviceScaleFactor: 1, mobile: w < 768 });
  await nav('/');
  out['desk' + w] = await ev(`(()=>{let small=0;const smallList=[];document.querySelectorAll('button,input,a').forEach(el=>{const r=el.getBoundingClientRect();
      if(r.width>0&&r.height>0&&r.height<48&&el.offsetParent!==null&&!(el.type==='checkbox'&&el.closest('label')&&el.closest('label').getBoundingClientRect().height>=48)&&getComputedStyle(el).visibility!=='hidden'&&!el.classList.contains('skip')&&!(el.type==='checkbox'&&el.closest('label')&&el.closest('label').getBoundingClientRect().height>=48)){small++;smallList.push(el.tagName+':'+el.className+':'+Math.round(r.height)+':'+(el.innerText||'').slice(0,40));}});
    const approve=[...document.querySelectorAll('button')].find(b=>b.innerText.includes('Approve once'));
    const r=approve?approve.getBoundingClientRect():null;
    return {smallList,overflow:document.documentElement.scrollWidth-innerWidth,small,
      risk:document.body.innerText.includes('goods leaves before payment'),
      bothWays:document.body.innerText.includes('delivery both ways'),
      floorLeak:document.body.innerText.includes('9.500'),
      approveBottom:r?Math.round(r.bottom):null};})()`);
}
// Phone: approve the COD slip with a real click; hold shows, no pay clock.
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 800, deviceScaleFactor: 1, mobile: true });
await nav('/');
await ev(`document.querySelector('.guard input[type=checkbox]').click()`);
await ev(`[...document.querySelectorAll('button')].find(b=>b.innerText.includes('Approve once')).click()`);
await sleep(800);
out.afterApprove = await ev(`({hold:document.body.innerText.includes('Stock held, pay on delivery'),
  payClockButton:document.body.innerText.includes("start the buyer's 24 hours"),
  receipt:document.body.innerText.includes('on delivery')})`);
// Rules: raising COD cap shows the widening box naming goods-before-payment.
await nav('/rules');
out.rules = await ev(`(()=>{const f=document.getElementById('rulesform');
  f.elements.codCapRupiah.value='300000';f.dispatchEvent(new Event('input',{bubbles:true}));
  return {widenShown:document.getElementById('widenwrap').style.display!=='none',
    widenText:document.getElementById('widenlabel').textContent,
    plain:document.getElementById('plain').textContent.includes('leave before payment only up to Rp300.000'),
    codField:!!f.elements.codCapRupiah, revokeCod:document.body.innerText.includes('Revoke cod')};})()`);
out.errors = errors;
console.log(JSON.stringify(out, null, 1));
const pass = out.codOutcome === 'stop' && out.codRule === 'cod-cap' && out.tempoRule === 'pay-later'
  && [390, 1280].every(w => out['desk' + w].risk && out['desk' + w].bothWays && !out['desk' + w].floorLeak
      && out['desk' + w].overflow <= 0 && out['desk' + w].small === 0)
  && out.afterApprove.hold && !out.afterApprove.payClockButton
  && out.rules.widenShown && /goods leaving before payment/.test(out.rules.widenText) && out.rules.plain && out.rules.revokeCod
  && errors.length === 0;
console.log(pass ? 'QA-COD PASS' : 'QA-COD FAIL');
proc.kill(); app.server.close(); fs.rmSync(dir, { recursive: true, force: true });
process.exit(pass ? 0 : 1);
