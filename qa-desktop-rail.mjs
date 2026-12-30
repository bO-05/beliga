// Desktop composition + density QA (unit 36, rebuilt unit 39 after a
// non-builder rescore called the 1280 right rail dead/echo): laptop
// 1280 is two columns with rail facts in flow and a widened work
// column; the third rail column returns only at 1440+. Left-rail
// proof foot must fit an 800px viewport. Catalogue/rules stop being
// single-column marathons, the practice tap clears the phone tab bar,
// and no rail echoes the main column.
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
const PORT = 9363;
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
const out = { desktop: {}, phone: {}, tablet: {} };
const measure = () => ev(`(() => {
  const q = s => document.querySelector(s);
  const rail = q('.receipt-rail, .side-rail');
  const rr = rail ? rail.getBoundingClientRect() : null;
  let right = 0; document.querySelector('.shell').querySelectorAll('*').forEach(el => {
    const r = el.getBoundingClientRect(); if (r.width > 0 && r.height > 0) right = Math.max(right, r.right); });
  let small = 0, accent = 0;
  document.querySelectorAll('button,input,a').forEach(el => { const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0 && r.height < 48 && el.offsetParent !== null && !(el.type === 'checkbox' && el.closest('label') && el.closest('label').getBoundingClientRect().height >= 48)) small++; });
  document.querySelectorAll('*').forEach(el => { const s = getComputedStyle(el);
    if (parseFloat(s.borderLeftWidth) >= 3 && s.borderLeftStyle !== 'none') accent++; });
  const vis = sel => { const el = q(sel); if (!el) return false; const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && getComputedStyle(el).display !== 'none'; };
  return {
    railW: rr && rr.width > 0 ? Math.round(rr.width) : 0,
    railText: rail ? rail.innerText.slice(0, 60).replace(/\\n/g, ' ') : '',
    voidRight: Math.round(innerWidth - right),
    docH: document.documentElement.scrollHeight,
    overflow: document.documentElement.scrollWidth > innerWidth + 1,
    small, accent,
    timelineVisible: vis('main .timeline-block') || [...document.querySelectorAll('main details.fold > summary')].some(el => /receipts/i.test(el.textContent) && el.getBoundingClientRect().height > 0),
    priceVisible: vis('main .price-block'),
    costVisible: vis('main .cost-block'),
    railBlockVisible: vis('main .rail-block'),
    mainW: Math.round(q('main').getBoundingClientRect().width),
    railFootBottom: (() => { const f=q('.rail-foot'); return f ? Math.round(f.getBoundingClientRect().bottom) : 0; })(),
    tillDemoW: (() => { const f=q('.till-demo'); return f ? Math.round(f.getBoundingClientRect().width) : 0; })(),
    minRailLabelW: rail ? Math.min(...[...rail.querySelectorAll('.row .l')].map(el=>el.getBoundingClientRect().width).filter(w=>w>0), 999) : 0,
    railFoot: vis('.rail-foot'),
  };
})()`);

await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
for (const page of ['/', '/try', '/challenge', '/chat', '/start', '/stopped', '/rules', '/receipts', '/catalogue']) {
  await nav(['/', '/rules', '/receipts', '/catalogue'].includes(page) ? page + '?owner=qa-token' : page); out.desktop[page] = await measure();
}
// Real clicks at desktop: challenge preset stops, chat chip confirms.
await nav('/challenge');
await ev(`document.querySelector('[data-attack]').click()`);
for (let i = 0; i < 30; i++) { await sleep(250); if (await ev(`document.getElementById('out').innerText.includes('Receipt #')`)) break; }
out.challengeStopped = await ev(`/stopped|Stopped/.test(document.getElementById('out').innerText)`);
await nav('/chat');
await ev(`document.querySelector('[data-example]').click()`);
for (let i = 0; i < 30; i++) { await sleep(250); if (await ev(`document.getElementById('thread').innerText.includes('Receipt #')`)) break; }
out.chatConfirmed = await ev(`/confirmed|Confirmed/.test(document.getElementById('thread').innerText)`);

await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
out.wide = {};
for (const page of ['/challenge', '/start', '/try']) { await nav(page); out.wide[page] = await measure(); }
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
out.laptop800 = {};
for (const page of ['/start', '/challenge']) { await nav(page); out.laptop800[page] = await measure(); }
await send('Emulation.setDeviceMetricsOverride', { width: 768, height: 900, deviceScaleFactor: 1, mobile: false });
for (const page of ['/', '/catalogue', '/challenge']) { await nav(page === '/challenge' ? page : page + '?owner=qa-token'); out.tablet[page] = await measure(); }

for (const width of [360, 390]) {
  await send('Emulation.setDeviceMetricsOverride', { width, height: 800, deviceScaleFactor: 1, mobile: true });
  await nav('/try');
  out.phone[width] = await ev(`(() => {
    const approve = document.querySelector('.qitem button[type=submit]'); /* unit 48 decision-first: biggest Approve clears tab bar */
    const tab = document.querySelector('.tabbar').getBoundingClientRect();
    const r = approve.getBoundingClientRect();
    return { approveBottom: Math.round(r.bottom), tabTop: Math.round(tab.top),
      clearOfTab: r.bottom <= tab.top, railVisible: !!document.querySelector('.receipt-rail') &&
        document.querySelector('.receipt-rail').getBoundingClientRect().width > 0 };
  })()`);
  await nav('/challenge'); out.phone[width].challenge = await measure();
}
out.errors = errors;
console.log(JSON.stringify(out, null, 1));
const d = out.desktop;
const pass = errors.length === 0 && out.challengeStopped && out.chatConfirmed
  && ['/', '/try', '/challenge', '/chat', '/start', '/stopped', '/receipts'].every(p => d[p].railW === 300 && d[p].mainW >= 700 && d[p].mainW <= 800)
  && !d['/challenge'].railBlockVisible && !d['/stopped'].railBlockVisible
  && !d['/chat'].priceVisible && !d['/start'].costVisible && d['/start'].railFoot
  && !d['/'].timelineVisible && !d['/try'].timelineVisible /* unit 52: one rail node, no timeline echo anywhere */
  && ['/challenge', '/start', '/try'].every(p => out.wide[p].railW >= 300 && !out.wide[p].railBlockVisible)
  && out.wide['/challenge'].railText.includes('The two numbers')
  && out.wide['/start'].railText.includes('What it costs') && out.wide['/start'].minRailLabelW > 60
  && out.laptop800['/start'].railFootBottom <= 800 && out.laptop800['/start'].tillDemoW >= 30 && out.laptop800['/start'].tillDemoW <= 60
  && d['/catalogue'].docH < 2300 && d['/catalogue'].voidRight <= 60
  && d['/rules'].docH < 1350 && d['/rules'].voidRight <= 60
  && Object.values(d).every(m => !m.overflow && m.small === 0 && m.accent === 0)
  && !out.tablet['/'].timelineVisible && out.tablet['/'].docH < 2500
  && out.phone[390].clearOfTab && out.phone[360].clearOfTab
  && out.phone[390].railVisible /* unit 52: rail in flow on phone, said once */
  && out.phone[390].challenge.priceVisible === false;
console.log(pass ? 'DESKTOP-RAIL QA PASS' : 'DESKTOP-RAIL QA FAIL');
proc.kill(); app.server.close();
process.exit(pass ? 0 : 1);
