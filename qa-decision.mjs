// Decision-first desk QA (unit 48): cold rescore seller 82 art 81,
// lowest first-viewport decision 72 + density 72, S1 sticky Paid bar
// occluding Sent at 390. Asserts biggest Approve/Decline inside first
// viewport at 360/390/1280, Sent center hit-tests to itself, no
// horizontal overflow at 360, tablet 768 gets nav column + no tab bar.
// Real Chromium, scratch server; screenshots are not proof.
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { createApp } from './src/server.js';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beliga-decision-'));
const app = createApp({ dataDir: dir });
await new Promise(r => app.server.listen(0, r));
const base = `http://127.0.0.1:${app.server.address().port}`;
const { findChrome } = await import('./tools/chrome.mjs'); const chrome = findChrome();
const proc = spawn(chrome, ['--headless', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=9378', 'about:blank'], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let ws;
for (let i = 0; i < 50; i++) { try { const t = await (await fetch('http://127.0.0.1:9378/json')).json(); ws = new WebSocket(t[0].webSocketDebuggerUrl); break; } catch { await sleep(200); } }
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
const out = {};
for (const [w, h] of [[360, 740], [390, 800], [768, 1024], [1280, 900]]) {
  await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: w < 768 });
  await send('Page.navigate', { url: base + '/try' }); await sleep(500);
  out[w] = await ev(`(() => {
    const rect = el => { if (!el) return null; const r = el.getBoundingClientRect();
      return { top: Math.round(r.top + scrollY), bottom: Math.round(r.bottom + scrollY), height: Math.round(r.height) }; };
    const approve = document.querySelector('.qitem button[type=submit]');
    const decline = [...document.querySelectorAll('.qitem button')].find(b => b.textContent === 'Decline');
    const sent = [...document.querySelectorAll('button')].find(b => b.textContent.includes('Sent payment details'));
    const paid = [...document.querySelectorAll('button')].find(b => /paid — keep held/.test(b.textContent));
    let sentHit = null;
    if (sent) { sent.scrollIntoView({ block: 'center' });
      const r = sent.getBoundingClientRect();
      sentHit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === sent;
      scrollTo(0, 0); }
    const tab = document.querySelector('.tabbar');
    return {
      docH: document.documentElement.scrollHeight,
      scrollW: document.documentElement.scrollWidth, innerW: innerWidth,
      approve: rect(approve), decline: rect(decline), sent: rect(sent), paid: rect(paid),
      sentHit, paidLabel: paid?.textContent.trim(),
      tabVisible: !!tab && getComputedStyle(tab).display !== 'none',
      tabTop: tab && getComputedStyle(tab).display !== 'none' ? Math.round(tab.getBoundingClientRect().top) : null,
      navVisible: getComputedStyle(document.querySelector('.rail nav')).display !== 'none',
      leadFirst: document.body.innerText.indexOf('Biggest ask first') < document.body.innerText.indexOf('Held for payment'),
      fontInherit: getComputedStyle(document.querySelector('button')).fontFamily,
    };
  })()`);
}
console.log(JSON.stringify(out, null, 1));
console.log('errors', JSON.stringify(errors));
const firstVp = (w, limit) => out[w].approve && out[w].approve.bottom <= limit && out[w].decline.bottom <= limit;
const pass = !errors.length
  && firstVp(360, out[360].tabTop) && firstVp(390, out[390].tabTop) && firstVp(1280, 900)
  && [360, 390, 768, 1280].every(w => out[w].scrollW <= out[w].innerW + 1 && out[w].sentHit && out[w].leadFirst)
  && !out[768].tabVisible && out[768].navVisible
  && /Order #\d+ paid/.test(out[390].paidLabel);
console.log(pass ? 'QA-DECISION PASS' : 'QA-DECISION FAIL');
proc.kill(); app.server.close(); fs.rmSync(dir, { recursive: true, force: true });
process.exit(pass ? 0 : 1);
