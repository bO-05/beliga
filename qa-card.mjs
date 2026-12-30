// Mandate-card QA (unit 53): her numbers outlive the 30-minute copy.
// Drives Chromium: open desk with own numbers, keep-card section with
// downloadable/copyable card, approve still first viewport, restore the
// card on /start, tampered card refused; 390 + 1280, no overflow.
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { createApp } from './src/server.js';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beliga-card-'));
const app = createApp({ dataDir: dir });
await new Promise(r => app.server.listen(0, r));
const base = `http://127.0.0.1:${app.server.address().port}`;
const { findChrome } = await import('./tools/chrome.mjs'); const chrome = findChrome();
const proc = spawn(chrome, ['--headless', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=9382', 'about:blank'], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let ws;
for (let i = 0; i < 50; i++) { try { const t = await (await fetch('http://127.0.0.1:9382/json')).json(); ws = new WebSocket(t[0].webSocketDebuggerUrl); break; } catch { await sleep(200); } }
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
for (const width of [390, 1280]) {
  await send('Emulation.setDeviceMetricsOverride', { width, height: 800, deviceScaleFactor: 1, mobile: width < 768 });
  await send('Page.navigate', { url: base + '/start' }); await sleep(500);
  await ev(`(() => { const f = document.querySelector('.yoursform');
    f.querySelector('[name=name]').value = 'Sambal botol';
    f.querySelector('[name=listUnitPrice]').value = '61000';
    f.querySelector('[name=floorUnitPrice]').value = '52500';
    f.querySelector('button[type=submit]').click(); })()`);
  await sleep(800);
  out[width] = await ev(`(() => { const card = document.getElementById('cardtext');
    const approve = document.querySelector('.qitem button[type=submit]');
    const tab = document.querySelector('.tabbar');
    let parsed = null; try { parsed = JSON.parse(card.value); } catch {}
    return { yours: document.body.innerText.includes('Your numbers, guarded.'),
      keep: document.body.innerText.includes('Keep these numbers'),
      warn: document.body.innerText.includes('Never send it to a buyer'),
      download: !!document.querySelector('a[href="/api/try/yours/card"]'),
      cardFloor: parsed && parsed.floorUnitPrice, cardVersion: parsed && parsed.beligaMandateCard,
      approveBottom: approve ? Math.round(approve.getBoundingClientRect().bottom) : null,
      tabTop: tab ? Math.round(tab.getBoundingClientRect().top) : null,
      overflow: document.documentElement.scrollWidth - innerWidth,
      cardText: card.value }; })()`);
}
// Restore the kept card on /start (390), then a tampered card refuses.
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 800, deviceScaleFactor: 1, mobile: true });
await send('Page.navigate', { url: base + '/start' }); await sleep(500);
await ev(`(() => { const f = document.querySelector('.restoreform');
  f.querySelector('[name=card]').value = ${JSON.stringify(out[390].cardText)};
  f.querySelector('button[type=submit]').click(); })()`);
await sleep(800);
const restored = await ev(`({ yours: document.body.innerText.includes('Your numbers, guarded.'),
  product: document.body.innerText.includes('Sambal botol'),
  floor: document.body.innerText.includes('52.500'),
  overflow: document.documentElement.scrollWidth - innerWidth })`);
await send('Page.navigate', { url: base + '/start' }); await sleep(500);
const tampered = JSON.parse(out[390].cardText); tampered.floorUnitPrice = tampered.listUnitPrice;
await ev(`(() => { const f = document.querySelector('.restoreform');
  f.querySelector('[name=card]').value = ${JSON.stringify(JSON.stringify(tampered))};
  f.querySelector('button[type=submit]').click(); })()`);
await sleep(800);
const refused = await ev(`({ refused: document.body.innerText.includes('Not restored'),
  kept: document.querySelector('[name=card]').value.includes('Sambal botol') })`);
console.log(JSON.stringify({ out: { 390: { ...out[390], cardText: undefined }, 1280: { ...out[1280], cardText: undefined } }, restored, refused, errors }, null, 1));
const pass = [390, 1280].every(w => out[w].yours && out[w].keep && out[w].warn && out[w].download
    && out[w].cardFloor === 52500 && out[w].cardVersion === 1 && out[w].overflow <= 0)
  && out[390].approveBottom <= out[390].tabTop
  && restored.yours && restored.product && restored.floor && restored.overflow <= 0
  && refused.refused && refused.kept && !errors.length;
console.log(pass ? 'qa-card PASS' : 'qa-card FAIL');
proc.kill(); app.server.close(); process.exit(pass ? 0 : 1);
