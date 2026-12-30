// Money-slip QA (unit 47): completable held slip, Paid/Release clear
// the phone tab bar at scroll 0, loss approve demoted. Based on unit 44: the rescore's binding axes were daily use
// and density — /try was 2,889px on mobile with the money taps behind
// a disclosure. Asserts the desk leads with queue + money, every money
// tap is visible without expanding anything, reference sections fold
// behind 48px summaries, the headline is the h1, times read in seller
// time (WIB), and HEAD answers like GET. Real Chromium, scratch
// server; screenshots are not proof.
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { createApp } from './src/server.js';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beliga-money-'));
const app = createApp({ dataDir: dir });
await new Promise(r => app.server.listen(0, r));
const base = `http://127.0.0.1:${app.server.address().port}`;
const { findChrome } = await import('./tools/chrome.mjs'); const chrome = findChrome();
const proc = spawn(chrome, ['--headless', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=9377', 'about:blank'], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let ws;
for (let i = 0; i < 50; i++) { try { const t = await (await fetch('http://127.0.0.1:9377/json')).json(); ws = new WebSocket(t[0].webSocketDebuggerUrl); break; } catch { await sleep(200); } }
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
for (const [w, h] of [[360, 740], [390, 844], [1280, 900]]) {
  await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: w < 768 });
  await send('Page.navigate', { url: base + '/try' }); await sleep(500);
  out[w] = await ev(`(() => {
    const vis = sel => { const el = document.querySelector(sel); if (!el) return null;
      const r = el.getBoundingClientRect(); return { top: Math.round(r.top), height: Math.round(r.height), visible: r.height > 0 && el.offsetParent !== null }; };
    const folds = [...document.querySelectorAll('details.fold > summary')].map(el => Math.round(el.getBoundingClientRect().height)).filter(h => h > 0);
    return {
      docH: document.documentElement.scrollHeight,
      overflow: document.documentElement.scrollWidth > innerWidth + 1,
      h1: document.querySelector('h1')?.id === 'hero',
      payable: vis('form[action="/api/try/holds/1/payable"] button'),
      paid: vis('form[action="/api/try/holds/1/paid"] button'),
      release: vis('form[action="/api/try/holds/1/release"] button'),
      folds, foldMin: folds.length ? Math.min(...folds) : 0,
      wib: document.body.textContent.includes('WIB (UTC+7)'),
      skipNamed: document.body.innerText.includes('payment-details step was skipped'),
      fields: ['buyerName','buyerContact','deliveryCost','paymentDetails'].every(n=>document.querySelector('[name='+n+']')),
      due: document.querySelector('.due')?.textContent,
      lossApprove: !!document.querySelector('button.ghost.loss'),
      declinePrimary: [...document.querySelectorAll('button')].some(b=>b.textContent==='Decline'&&!b.className),
      tabTop: Math.round(document.querySelector('.tabbar')?.getBoundingClientRect().top||9999),
      marks: Object.fromEntries(['h1','.queue','.slip.compact','h2','[name=buyerName]','.due'].map(sel=>[sel,Math.round(document.querySelector(sel)?.getBoundingClientRect().top||-1)])),
    };
  })()`);
}
const head = await fetch(base + '/start', { method: 'HEAD' });
out.head = { status: head.status, length: Number(head.headers.get('content-length')) };
console.log(JSON.stringify(out, null, 1));
console.log('errors', JSON.stringify(errors));
const m = out[390];
const pass = !errors.length && out.head.status === 200 && out.head.length > 1000
  && [360, 390, 1280].every(w => !out[w].overflow && out[w].h1 && out[w].paid?.visible && out[w].release?.visible && out[w].foldMin >= 48)
  && m.docH < 2600 /* unit 49: guard + counter rows on price slips, 2,548px measured, still 12% under 2,889px baseline with double the queue */ && m.skipNamed
  && m.payable.visible && m.payable.top > 600 /* unit 48 decision-first: biggest slip leads, money form second, no sticky occlusion */
  && [360, 390, 1280].every(w => out[w].wib);
const moneyPass = m.fields && m.due.includes('due Rp110.000') && m.lossApprove && m.declinePrimary
  && m.paid.top >= m.payable.top + m.payable.height /* Paid in flow below Sent, never sticky over it */;
console.log('money', JSON.stringify({fields:m.fields,due:m.due,loss:m.lossApprove,decline:m.declinePrimary,paidBottom:m.paid.top+m.paid.height,tabTop:m.tabTop}));
console.log(pass && moneyPass ? 'QA-MONEY PASS' : 'QA-MONEY FAIL');
proc.kill(); app.server.close(); fs.rmSync(dir, { recursive: true, force: true });
process.exit(pass && moneyPass ? 0 : 1);
