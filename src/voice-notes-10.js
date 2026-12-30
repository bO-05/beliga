// 10 scripted synthetic Bahasa voice notes: Deepgram TTS speaks, nova-3
// (language=id) transcribes, deterministic extractor pulls fields.
// Counts field-correct sku/qty/price. Scripted, labelled; not a real
// buyer study. Spend: ~10 x 4s TTS+STT, well under $1.
import { deepgramSpeak, deepgramTranscribe } from './connectors.js';
import { extract } from './extract.js';

const NOTES = [
  ['Kak, keripik balado dua puluh bungkus ya.', 'BLG-01', 20, null],
  ['Mbak, keripik singkong balado lima puluh bungkus, harga sembilan ribu lima ratus bisa?', 'BLG-01', 50, 9500],
  ['Tolong kacang atom sepuluh bungkus ya kak.', 'BLG-03', 10, null],
  ['Wafer cokelat dua belas bungkus buat warung saya.', 'BLG-04', 12, null],
  ['Kak, teh melati tiga puluh botol ya.', 'BLG-08', 30, null],
  ['Kopi susu lima belas botol, tolong kirim hari ini.', 'BLG-09', 15, null],
  ['Air mineral seratus botol kak, buat acara.', 'BLG-10', 100, null],
  ['Permen kopi dua puluh lima pack ya mbak.', 'BLG-07', 25, null],
  ['Biskuit kelapa delapan bungkus saja kak.', 'BLG-05', 8, null],
  ['Kak, minuman jeruk empat puluh botol, harga lima ribu bisa nggak?', 'BLG-12', 40, 5000],
];

let skuOk = 0, qtyOk = 0, priceChecked = 0, priceOk = 0, fullOk = 0;
for (const [text, sku, qty, price] of NOTES) {
  const audio = await deepgramSpeak(text);
  const heard = await deepgramTranscribe(audio, 'audio/mpeg');
  const e = extract(heard.transcript);
  const s = e.sku === sku, q = e.qty === qty;
  let p = true;
  if (price != null) { priceChecked++; p = e.offeredUnitPrice === price; if (p) priceOk++; }
  if (s) skuOk++; if (q) qtyOk++; if (s && q && p) fullOk++;
  console.log(JSON.stringify({ scripted: text, transcript: heard.transcript, confidence: heard.confidence, sku: e.sku, qty: e.qty, price: e.offeredUnitPrice, ok: s && q && p }));
}
console.log(JSON.stringify({ notes: NOTES.length, sku: `${skuOk}/${NOTES.length}`, qty: `${qtyOk}/${NOTES.length}`, price: `${priceOk}/${priceChecked}`, full: `${fullOk}/${NOTES.length}` }));
