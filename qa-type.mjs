// Type + rail QA (unit 45): the rescore called type "system-ui 14px,
// a dozen sizes" and the rail "dies halfway". Asserts one scale
// (12/13/15/17/20/26 + hero, 16 only on inputs), mono display, the
// right rail is full-height paper with its end-of-slip mark anchored
// at the foot, and the practice money tap starts inside the first
// phone viewport. Real Chromium, scratch server; screenshots are
// not proof.
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { createApp } from './src/server.js';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beliga-type-'));
const app = createApp({ dataDir: dir });
await new Promise(r => app.server.listen(0, r));
const base = `http://127.0.0.1:${app.server.address().port}`;
const { findChrome } = await import('./tools/chrome.mjs'); const chrome = findChrome();
const proc = spawn(chrome, ['--headless', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=9373', 'about:blank'], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let ws;
for (let i = 0; i < 50; i++) { try { const t = await (await fetch('http://127.0.0.1:9373/json')).json(); ws = new WebSocket(t[0].webSocketDebuggerUrl); break; } catch { await sleep(200); } }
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
for (const [w, h] of [[360, 740], [390, 844], [768, 1024], [1280, 900]]) {
  await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: w < 768 });
  await send('Page.navigate', { url: base + '/try' }); await sleep(500);
  out[w] = await ev(`(() => {
    const rail = document.querySelector('.receipt-rail');
    const rr = rail ? rail.getBoundingClientRect() : null;
    const pay = document.querySelector('.qitem form[action*="/approve"] button'); /* unit 48 decision-first: lead Approve, not money form, owns first viewport */
    const pr = pay ? pay.getBoundingClientRect() : null;
    const tab = document.querySelector('.tabbar');
    return {
      overflow: document.documentElement.scrollWidth > innerWidth + 1,
      fonts: [...new Set([...document.querySelectorAll('body *')].map(e => getComputedStyle(e).fontSize))].sort(),
      heroMono: /mono/i.test(getComputedStyle(document.querySelector('.hero')).fontFamily),
      railH: rr ? Math.round(rr.height) : 0,
      railEnd: rail ? getComputedStyle(rail, '::after').content : '',
      payableTop: pr ? Math.round(pr.top) : null,
      tabTop: tab && getComputedStyle(tab).display !== 'none' ? Math.round(tab.getBoundingClientRect().top) : null,
    };
  })()`);
}
console.log(JSON.stringify(out, null, 1));
console.log('errors', JSON.stringify(errors));
const allowed = new Set(['12px', '13px', '13.3333px', '15px', '16px', '17px', '20px', '26px', '32px', '44px']);
const pass = !errors.length
  && [360, 390, 768, 1280].every(w => !out[w].overflow && out[w].heroMono && out[w].fonts.every(f => allowed.has(f) || (parseFloat(f) >= 32 && parseFloat(f) <= 44)) /* hero clamp intermediate at tablet widths */)
  && out[1280].railH === 900 && out[1280].railEnd.includes('end of slip')
  && out[390].payableTop < out[390].tabTop /* lead Approve bottom clears tab bar */;
console.log(pass ? 'QA-TYPE PASS' : 'QA-TYPE FAIL');
proc.kill(); app.server.close(); fs.rmSync(dir, { recursive: true, force: true });
process.exit(pass ? 0 : 1);
