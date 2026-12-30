// Buyer-link QA (unit 59): her desk had no buyer door. Drive it as
// she would: open her desk from /start, copy the buyer link off the
// desk, open it as a buyer (bare page, list price only, no floor, no
// seller nav), order at list, then back on her desk the confirmed
// order sits held with the buyer's name. Overflow/small targets at
// 360/390/768/1280 on both pages. Screenshots are not proof.
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { createApp } from './src/server.js';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'beliga-buyer-'));
const app = createApp({ dataDir: dir });
await new Promise(r => app.server.listen(0, r));
const base = `http://127.0.0.1:${app.server.address().port}`;
const { findChrome } = await import('./tools/chrome.mjs'); const chrome = findChrome();
const proc = spawn(chrome, ['--headless', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=9384', 'about:blank'], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let ws;
for (let i = 0; i < 50; i++) { try { const t = await (await fetch('http://127.0.0.1:9384/json')).json(); ws = new WebSocket(t[0].webSocketDebuggerUrl); break; } catch { await sleep(200); } }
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
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
await send('Page.navigate', { url: base + '/start' });
for (let i = 0; i < 25 && !(await ev(`!!document.querySelector('.yoursform [name="floorUnitPrice"]')`)); i++) await sleep(200);
await ev(`(() => { const set = (n, v) => { document.querySelector('[name="' + n + '"]').value = v; };
  set('name', 'Sambal botol'); set('listUnitPrice', '60000'); set('floorUnitPrice', '52000');
  set('stock', '30'); set('maxDiscountPct', '8'); set('refundCapRupiah', '20000');
  set('shopName', 'Dapur Rina'); set('sellerWhatsapp', '0812-9999-0000');
  document.querySelector('.yoursform button[type=submit]').click(); })()`);
await sleep(900);
const desk = await ev(`(() => { const link = document.querySelector('#buyerlink');
  return { onDesk: location.pathname === '/try', link: link ? link.value : '',
    shareSection: document.body.innerText.includes('Send buyers here'),
    pasteWords: document.body.innerText.includes('Paste this link into WhatsApp yourself'),
    docH: document.documentElement.scrollHeight,
    overflow: document.documentElement.scrollWidth - innerWidth }; })()`);
await send('Page.navigate', { url: desk.link }); await sleep(700);
const buyer = await ev(`(() => ({ product: document.body.innerText.includes('Order Sambal botol from Dapur Rina'),
  wa: !!document.querySelector('a[href^="https://wa.me/6281299990000"]'),
  listOnly: document.body.innerText.includes('Rp60.000') && !document.body.innerText.includes('52.000'),
  noNav: !document.querySelector('nav') && !document.querySelector('.tabbar'),
  overflow: document.documentElement.scrollWidth - innerWidth }))()`);
await ev(`(() => { const set = (n, v) => { document.querySelector('[name="' + n + '"]').value = v; };
  set('buyerName', 'Rina'); set('buyerContact', '0812-3456'); set('qty', '2'); set('offeredUnitPrice', '50000'); // below floor: counter slip, then one-tap accept (unit 62)
  document.querySelector('form button[type=submit]').click(); })()`);
await sleep(900);
const countered = await ev(`({ counter: document.body.innerText.includes('Counter, receipt #'),
  acceptBtn: [...document.querySelectorAll('button')].some(b => b.textContent.includes('Yes, order at Rp58.800')),
  noFloor: !document.body.innerText.includes('52.000') })`);
await ev(`[...document.querySelectorAll('button')].find(b => b.textContent.includes('Yes, order at')).click()`);
await sleep(900);
const ordered = await ev(`({ confirmed: document.body.innerText.includes('Confirmed, order #'),
  total: document.body.innerText.includes('goods total Rp117.600'),
  overflow: document.documentElement.scrollWidth - innerWidth })`);
await send('Page.navigate', { url: base + '/try' }); await sleep(700);
const back = await ev(`({ held: document.body.innerText.includes('Held, waiting payment details'),
  buyerNamed: document.body.innerText.includes('Rina'),
  overflow: document.documentElement.scrollWidth - innerWidth })`);
const widths = {};
for (const w of [360, 390, 768, 1280]) {
  await send('Emulation.setDeviceMetricsOverride', { width: w, height: 800, deviceScaleFactor: 1, mobile: w < 768 });
  widths[w] = {};
  for (const [name, url] of [['desk', base + '/try'], ['buyer', desk.link]]) {
    await send('Page.navigate', { url }); await sleep(600);
    widths[w][name] = await ev(`(() => {
      let small = 0; const smallEls = []; document.querySelectorAll('button,input,a,summary,label.guard').forEach(el => { if (el.tagName === 'INPUT' && el.closest('label.guard')) return; const r = el.getBoundingClientRect();
        if (r.width > 0 && r.height > 0 && r.height < 48 && el.offsetParent !== null) { small++; smallEls.push(el.tagName + ':' + (el.name || el.textContent.trim().slice(0, 24)) + ':' + Math.round(r.height)); } });
      return { overflow: document.documentElement.scrollWidth - innerWidth, small, smallEls,
        docH: document.documentElement.scrollHeight };
    })()`);
  }
}
console.log(JSON.stringify({ desk, buyer, countered, ordered, back, widths, errors }, null, 1));
const pass = desk.onDesk && /\/order\/[0-9a-f]{32}$/.test(desk.link) && desk.shareSection && desk.pasteWords && desk.overflow <= 0
  && buyer.product && buyer.wa && buyer.listOnly && buyer.noNav && buyer.overflow <= 0
  && countered.counter && countered.acceptBtn && countered.noFloor
  && ordered.confirmed && ordered.total && ordered.overflow <= 0
  && back.held && back.buyerNamed && back.overflow <= 0
  && [360, 390, 768, 1280].every(w => ['desk', 'buyer'].every(n => widths[w][n].overflow <= 0 && widths[w][n].small === 0))
  && !errors.length;
console.log(pass ? 'qa-buyer-link PASS' : 'qa-buyer-link FAIL');
proc.kill(); app.server.close(); process.exit(pass ? 0 : 1);
