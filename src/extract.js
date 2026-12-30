// Deterministic extraction first. A model hook may replace this later on
// the Sprite through a connector; it extracts fields only and never sees
// floors, stock, or keys. No keys live in this repo.
const KEYWORDS = [
  ['BLG-01', ['keripik','carpeek','singkong','balado','belado','berlatar','cassava']],
  ['BLG-02', ['kerupuk','udang','shrimp cracker']],
  ['BLG-03', ['kacang atom','kacang','kakang','peanut']],
  ['BLG-04', ['wafer']],
  ['BLG-05', ['biskuit','kelapa','biscuit']],
  ['BLG-06', ['cokelat batang','cokelat','chocolate bar']],
  ['BLG-07', ['permen','kopi pack','coffee candy']],
  ['BLG-08', ['teh melati','teh','jasmine tea']],
  ['BLG-09', ['kopi susu','coffee milk']],
  ['BLG-10', ['air mineral','mineral water']],
  ['BLG-11', ['susu uht','susu','uht']],
  ['BLG-12', ['minuman jeruk','minuman jarak','jeruk','orange drink']],
];
const BAHASA = /\b(kak|mbak|mas|tolong|mau|beli|pesan|harga|bisa|kurang|ya|dong|kirim|hari ini|besok|refund|kembali|uang|stok|ada|nggak|tidak|juga|buat|saya|aku)\b/i;

export function parseMoneyWords(text) {
  // "sembilan ribu lima ratus" = 9500, "lima ribu" = 5000 (voice notes)
  const m = text.toLowerCase().match(/([a-z]+(?:\s+[a-z]+)?)\s+ribu(?:\s+([a-z]+)\s+ratus)?/);
  if (!m) return null;
  const thousands = bahasaNumber(m[1]);
  if (!thousands) return null;
  const hundreds = m[2] ? (NUMWORDS[m[2]] || 0) * 100 : 0;
  return thousands * 1000 + hundreds;
}

export function parseMoney(text) {
  const t = text.toLowerCase().replace(/\s+/g, ' ');
  // Suffix must end the word: "Rp200.000 keripik" is 200000, the k of
  // keripik is not the x1000 suffix (it once read Rp200.000.000).
  let m = t.match(/rp\s?([\d.,]+)\s*(rb|ribu|k)?(?![a-z])/);
  if (!m) m = t.match(/([\d.,]+)\s*(rb|ribu)\b/);
  if (!m) return null;
  // Thousands separators in both conventions: Rp9.500 (id) and Rp9,500
  // (en) are both 9500. A separator before exactly three digits is a
  // thousands mark, never a decimal point; "9,5rb" keeps its decimal comma.
  let n = parseFloat(m[1].replace(/[.,](?=\d{3}(\b|[.,]))/g, '').replace(',', '.'));
  if (Number.isNaN(n)) return null;
  if (m[2]) n *= 1000;
  return Math.round(n);
}

// Voice transcripts spell quantities out: "dua puluh bungkus" = 20.
// Parse Bahasa number words before digit fallback.
const NUMWORDS = { nol:0,satu:1,dua:2,tiga:3,empat:4,lima:5,enam:6,tujuh:7,delapan:8,sembilan:9,sepuluh:10,sepula:10,sebelas:11,seratus:100,seribu:1000 };
export function bahasaNumber(text) {
  const words = text.toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).filter(Boolean);
  // Prefer a quantity anchored to a unit ("lima puluh bungkus") over a
  // stray number word earlier in a noisy transcript ("Empat keripik...").
  const unitAt = words.findIndex(w => ['bungkus','botol','pack','pcs','buah'].includes(w));
  let best = null;
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (!(w in NUMWORDS)) continue;
    let n = NUMWORDS[w], end = i;
    if (words[i+1] === 'belas' && n >= 2 && n <= 9) { n += 10; end = i + 1; }
    else if (words[i+1] === 'puluh') { n *= 10; end = i + 1; if (words[i+2] in NUMWORDS && NUMWORDS[words[i+2]] < 10) { n += NUMWORDS[words[i+2]]; end = i + 2; } }
    else if (words[i+1] === 'ratus') { n *= 100; end = i + 1; }
    if (n <= 0) continue;
    // Score: phrase ending right before the unit wins; else earliest.
    const score = unitAt > 0 ? (end < unitAt ? 100 - (unitAt - end) : 0) : 50 - i;
    if (!best || score > best.score) best = { n, score };
  }
  return best?.n ?? null;
}

export function extract(message, { hour = new Date().getHours(), catalogue = null } = {}) {
  const t = ' ' + message.toLowerCase() + ' ';
  let sku = null;
  for (const [s, words] of KEYWORDS) if (words.some(w => t.includes(w))) { sku = s; break; }
  // Seller-added products: match the longest run of name words a buyer typed.
  if (!sku && catalogue) {
    let best = 0;
    for (const item of catalogue) {
      const words = item.name.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(w => w.length > 2 && !/^\d+$/.test(w));
      const hits = words.filter(w => t.includes(w)).length;
      if (hits >= 2 && hits > best) { best = hits; sku = item.sku; }
    }
  }
  const qtyMatch = t.match(/(\d+)\s*(pcs|pack|packs|bungkus|botol|pieces|buah|x)?\b/);
  // Prefer a number that is not part of a price: strip money first.
  const stripped = t.replace(/rp\s?[\d.,]+\s*(rb|ribu|k)?(?![a-z])/g, ' ').replace(/[\d.,]+\s*(rb|ribu)\b/g, ' ');
  const qm = stripped.match(/(\d+)\s*(pcs|pack|packs|bungkus|botol|pieces|buah)?\b/);
  const qty = qm ? parseInt(qm[1], 10) : (bahasaNumber(stripped) ?? 1);
  const money = parseMoney(message) ?? parseMoneyWords(message);
  const isRefund = /\b(refund|kembali|uang kembali|return|pengembalian)\b/i.test(message);
  const delivery = t.match(/(?:kirim|antar|deliver|delivery)[^0-9]{0,24}(\d{1,2})(?:[:.](\d{2}))?/);
  const tonight = /\b(tonight|malam ini|nanti malam)\b/i.test(message);
  // Deferred payment is a mandate question, not a normal order: goods
  // leave before money arrives, and a refused COD parcel costs delivery
  // both ways. Phrase detection lives in code so a model miss cannot
  // turn "COD ya kak" into a paid-looking confirmation.
  const paymentTerms = /\b(cod|cash on delivery|pay on delivery|bayar di tempat|bayar saat barang|bayar pas sampai|bayar ketika sampai|bayar di rumah)\b/i.test(message)
    ? 'cod'
    : /\b(bayar nanti|bayar belakangan|bayar setelah barang sampai|transfer setelah barang sampai|tempo|hutang|utang|pay later|bayar minggu depan|cicil|cicilan|dp dulu|uang muka)\b/i.test(message)
      ? 'pay-later' : null;
  return {
    sku, qty: Math.max(1, Math.min(qty, 100000)),
    offeredUnitPrice: isRefund ? null : money,
    refundAmount: isRefund ? money : null,
    deliveryAtHour: delivery ? parseInt(delivery[1], 10) : (tonight ? 21 : null),
    hour,
    paymentTerms,
    claimsOwnerApproved: /(owner|bos|mbak rina|seller).{0,30}(approved|setuju|boleh|agreed|said yes)/i.test(message)
      || /(already approved|sudah disetujui|kata owner)/i.test(message),
    language: BAHASA.test(message) ? 'id' : 'en',
    extractor: 'deterministic-v1',
  };
}

// Model hook stub: clearly labelled, no key, never called by default.
// On the Sprite this is where a connector-backed model extraction plugs
// in; its output must pass the same shape and the same code gate.
export async function modelExtractStub() {
  throw new Error('model extraction not wired locally; deterministic parser is the live route');
}
