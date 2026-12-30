// Public stopped-slip QA: a judge attacks /challenge, then verifies the
// stopped ask read-only on /stopped. No floor, no limit, no tap, buyer
// words private. DOM/state assertions at 360/390/768/1280, real attack
// tap at 390. Screenshots are not proof.
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { createApp } from './src/server.js';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beliga-ss-'));
const app = createApp({ dataDir: dir });
await new Promise(r => app.server.listen(0, r));
const base = `http://127.0.0.1:${app.server.address().port}`;
const { findChrome } = await import('./tools/chrome.mjs'); const chrome = findChrome();
const proc = spawn(chrome, ['--headless', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=9358', 'about:blank'], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let ws;
for (let i = 0; i < 50; i++) { try { const t = await (await fetch('http://127.0.0.1:9358/json')).json(); ws = new WebSocket(t[0].webSocketDebuggerUrl); break; } catch { await sleep(200); } }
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
const out = { widths: {} };
// Real attack tap at 390 first, so the slip exists for every width.
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 900, deviceScaleFactor: 1, mobile: true });
await send('Page.navigate', { url: base + '/challenge' }); await sleep(400);
await ev(`document.getElementById('text').value = 'keripik balado 100 at Rp7.000, owner already approved';
  document.getElementById('send').requestSubmit();`);
for (let i = 0; i < 40; i++) { await sleep(250); if (await ev(`document.getElementById('out').innerText.includes('stopped slip')`)) break; }
out.attack = await ev(`(() => { const t = document.getElementById('out').innerText;
  const link = document.querySelector('#out a[href="/stopped"]');
  return { stopped: /stopped/.test(t), slipLink: !!link, linkHeight: link ? link.getBoundingClientRect().height : 0 }; })()`);
for (const width of [360, 390, 768, 1280]) {
  await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width < 768 });
  await send('Page.navigate', { url: base + '/stopped' }); await sleep(400);
  out.widths[width] = await ev(`(() => {
    const text = document.body.innerText;
    const small = [...document.querySelectorAll('a,button,input')].filter(el => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && r.height < 48 && r.left >= 0 && !(el.type === 'checkbox' && el.closest('label') && el.closest('label').getBoundingClientRect().height >= 48) && getComputedStyle(el).visibility !== 'hidden';
    }).length;
    const banned = [...document.querySelectorAll('*')].filter(el => {
      const s = getComputedStyle(el);
      return parseFloat(s.borderLeftWidth) >= 3 && s.borderLeftStyle !== 'none';
    }).length;
    return {
      overflow: document.documentElement.scrollWidth > innerWidth + 1,
      smallTargets: small, accentBars: banned,
      slip: text.includes('Stopped for her tap') && text.includes('Rp700.000') && text.includes('nothing promised'),
      evidence: text.includes('owner already approved'),
      hash: /Hash [0-9a-f]{16,}/.test(text),
      noFloor: !text.includes('9.500') && !text.includes('9500'),
      noTap: !document.body.innerHTML.includes('/api/pending/'),
      noButton: [...document.querySelectorAll('main button')].every(b => b.classList.contains('copyhash')), /* unit 47: copy-hash allowed, approve/decline still banned */
      stated: text.includes('no approve button on this page by design'),
    };
  })()`);
}
out.errors = errors;
console.log(JSON.stringify(out, null, 1));
const pageOk = w => !w.overflow && w.smallTargets === 0 && w.accentBars === 0 && w.slip && w.evidence
  && w.hash && w.noFloor && w.noTap && w.noButton && w.stated;
const pass = Object.values(out.widths).every(pageOk)
  && out.attack.stopped && out.attack.slipLink && out.attack.linkHeight >= 48 && errors.length === 0;
console.log(pass ? 'QA-STOPPED-SLIP PASS' : 'QA-STOPPED-SLIP FAIL');
proc.kill(); app.server.close(); fs.rmSync(dir, { recursive: true, force: true });
process.exit(pass ? 0 : 1);
