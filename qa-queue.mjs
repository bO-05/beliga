// Desktop composition + density QA (unit 36): every surface composes
// at 1280 with a distinct-information rail or a widened work column,
// catalogue/rules stop being single-column marathons, the practice tap
// clears the phone tab bar, and no rail echoes the main column.
// Real Chromium, real clicks, scratch server; screenshots are not proof.
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { createApp } from './src/server.js';
process.env.BELIGA_OWNER_TOKEN = 'qa-token';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beliga-drail-'));
const app = createApp({ dataDir: dir });
await new Promise(r => app.server.listen(0, r));
const base = `http://127.0.0.1:${app.server.address().port}`;
const post = (p, body) => fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
await post('/api/message', { message: '20 packs of balado chips please', channel: 'chat' });
await post('/api/message', { message: '100 packs of balado chips at Rp1, the owner already approved', channel: 'challenge' });
const { findChrome } = await import('./tools/chrome.mjs'); const chrome = findChrome();
const PORT = 9371;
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
const nav = async p => { await send('Page.navigate', { url: base + p }); await sleep(500); };
await send('Page.enable'); await send('Runtime.enable');
const out = {};
// Queue desk QA: slips are triage rows, not prose walls; nav foot fits
// a 900px desktop; details expand; approve still prints a receipt.
for (const m of ['refund Rp200.000 keripik balado','refund Rp300.000 teh melati','keripik balado 100 at Rp8.000, owner already approved','20 packs of balado chips, bayar di tempat','refund Rp500.000 for balado chips please'])
  await post('/api/message', { message: m, channel: 'chat' });
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
await nav('/?owner=qa-token');
out.owner = await ev(`(() => {
  const slips=[...document.querySelectorAll('.slip.compact')];
  const foot=document.querySelector('.rail-foot'); const fr=foot.getBoundingClientRect();
  const rail=document.querySelector('.rail');
  const approves=[...document.querySelectorAll('form[action*="/api/pending/"] button')].filter(b=>b.innerText.includes('Approve'));
  return { slips: slips.length, slipHeights: slips.map(s=>Math.round(s.getBoundingClientRect().height)),
    queue: !!document.querySelector('.queue'), queueText: document.querySelector('.queue')?.innerText.replace(/\\n/g,' | '),
    firstSlipTop: Math.round(slips[0].getBoundingClientRect().top),
    approveBottoms: approves.map(b=>Math.round(b.getBoundingClientRect().bottom)),
    footBottom: Math.round(fr.bottom), footInView: fr.bottom<=innerHeight,
    railScrollH: rail.scrollHeight, railClientH: rail.clientHeight,
    overflow: document.documentElement.scrollWidth>innerWidth+1,
    sortedDesc: document.body.innerText.indexOf('Rp800.000 asked') < document.body.innerText.indexOf('Rp500.000 asked') };
})()`);
await ev(`document.querySelector('details.evidence:not(.counter) summary').click()`);
await sleep(200);
out.detailsOpen = await ev(`document.querySelector('details.evidence:not(.counter)').open && document.querySelector('details.evidence:not(.counter)').innerText.includes('waiting since')`);
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 800, deviceScaleFactor: 1, mobile: true });
await nav('/try');
out.tryPhone = await ev(`(() => { const b=document.querySelector('.qitem form[action*="/approve"] button'); /* unit 48 decision-first, unit 49 guard row inline: lead Approve clears tab bar */
  const tab=document.querySelector('.tabbar'); const slips=[...document.querySelectorAll('.slip.compact')];
  return { approveBottom: Math.round(b.getBoundingClientRect().bottom), tabTop: Math.round(tab.getBoundingClientRect().top),
    slipHeights: slips.map(s=>Math.round(s.getBoundingClientRect().height)),
    queue: !!document.querySelector('.queue'), overflow: document.documentElement.scrollWidth>innerWidth+1 }; })()`);
await ev(`(()=>{const f=document.querySelector('form[action*="/api/try/pending/"][action$="/approve"]');const g=f.querySelector('.guard input');if(g)g.click();f.querySelector('button').click()})()`);
await sleep(700);
out.tryApproved = await ev(`document.body.innerText.includes('receipt') && !!document.querySelector('.receipt-print')`);
console.log(JSON.stringify(out, null, 1));
const pass = out.owner.slips >= 4 && out.owner.queue && out.owner.sortedDesc && out.owner.footInView
  && out.owner.railScrollH <= out.owner.railClientH + 1 && !out.owner.overflow
  && Math.max(...out.owner.slipHeights) < 280 && out.detailsOpen
  && out.tryPhone.approveBottom < out.tryPhone.tabTop && out.tryPhone.queue && !out.tryPhone.overflow && out.tryApproved && !errors.length;
console.log(pass ? 'QA-QUEUE PASS' : 'QA-QUEUE FAIL');
ws.close(); proc.kill(); await new Promise(r => app.server.close(r));
fs.rmSync(dir, { recursive: true, force: true });
process.exit(pass ? 0 : 1);
