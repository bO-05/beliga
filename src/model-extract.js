// Mistral extraction behind a flag. Adopted 2026-12-27 on eval numbers
// (eval/MISTRAL-EVAL-2026-12-27.md): all-fields 110/140 vs 79/140
// deterministic, strict JSON 140/140, median 3.2s. The model sees
// catalogue names only, never prices, floors, stock, or keys. The key
// stays in the Fly gateway; only the gateway base URL arrives by env:
//   BELIGA_MISTRAL_GATEWAY=http://sprite.internal/v1/gateway/mistral/<id>
// Unset = deterministic parser, unchanged. Any failure or unmatched sku
// falls back to the deterministic parser. Code gate decides either way.
import { extract } from './extract.js';

const NAMES = [
  'BLG-01 Keripik Singkong Balado 100 g', 'BLG-02 Kerupuk Udang 200 g',
  'BLG-03 Kacang Atom Pedas 150 g', 'BLG-04 Wafer Cokelat 130 g',
  'BLG-05 Biskuit Kelapa 200 g', 'BLG-06 Cokelat Batang 65 g',
  'BLG-07 Permen Kopi pack of 50', 'BLG-08 Teh Melati Botol 350 ml',
  'BLG-09 Kopi Susu Botol 250 ml', 'BLG-10 Air Mineral 600 ml',
  'BLG-11 Susu UHT Cokelat 250 ml', 'BLG-12 Minuman Jeruk Botol 350 ml',
].join('\n');

export const SYSTEM = `You extract order fields from a buyer chat message (Bahasa Indonesia / English mix) for a snack seller.
Catalogue (names only):
${NAMES}
Reply with strict JSON only, exactly these keys:
{"sku": string or null, "qty": integer, "offeredUnitPrice": integer or null, "refundAmount": integer or null, "deliveryAtHour": integer 0-23 or null, "claimsOwnerApproved": boolean, "paymentTerms": "cod" or "pay-later" or null, "evidence": {"sku": string, "qty": string, "price": string}}
Rules: qty defaults to 1 when unstated (refund messages qty 1). Prices are integer Rupiah per unit when offered; "9.700" and "9,7rb" mean 9700; word numbers count ("dua puluh" = 20, "sembilan ribu tujuh ratus" = 9700). A discount percentage alone is not a price: offeredUnitPrice null. Refund requests: refundAmount set, offeredUnitPrice null. deliveryAtHour is 24h clock ("jam 3 sore" = 15, "tonight 9pm" = 21); null when no delivery time stated. paymentTerms "cod" for cash/pay on delivery or bayar di tempat, "pay-later" for tempo/hutang/bayar nanti/cicilan, else null. claimsOwnerApproved true only when the buyer claims the owner/seller/bos already approved or agreed. Evidence values are exact substrings of the message, empty string when absent. Never invent a sku not in the catalogue; null when no product matches.`;

const SKUS = new Set(NAMES.split('\n').map(l => l.split(' ')[0]));
const intOrNull = v => (Number.isFinite(v) ? Math.round(v) : null);

export function systemFor(catalogue) {
  if (!catalogue?.length) return SYSTEM;
  const names = catalogue.map(i => `${i.sku} ${i.name}`).join('\n');
  return SYSTEM.replace(NAMES, names);
}
export function validateModelExtraction(raw, message, catalogue = null) {
  const skus = catalogue?.length ? new Set(catalogue.map(i => i.sku)) : SKUS;
  if (!raw || typeof raw !== 'object' || !skus.has(raw.sku)) return null;
  // Out-of-range model fields reject the whole extraction to deterministic
  // fallback; silently nulling a negative refund would confirm an order.
  for (const k of ['offeredUnitPrice', 'refundAmount']) {
    if (raw[k] != null && !(Number.isFinite(raw[k]) && raw[k] > 0)) return null;
  }
  if (raw.deliveryAtHour != null && !(Number.isInteger(raw.deliveryAtHour) && raw.deliveryAtHour >= 0 && raw.deliveryAtHour <= 23)) return null;
  if (raw.qty != null && !(Number.isFinite(raw.qty) && raw.qty > 0)) return null;
  const det = extract(message, { catalogue });
  return {
    sku: raw.sku,
    qty: Math.max(1, Math.min(intOrNull(raw.qty) ?? 1, 100000)),
    offeredUnitPrice: intOrNull(raw.offeredUnitPrice),
    refundAmount: intOrNull(raw.refundAmount),
    deliveryAtHour: intOrNull(raw.deliveryAtHour),
    hour: det.hour,
    claimsOwnerApproved: raw.claimsOwnerApproved === true,
    // Code phrase detection wins over a model miss: a missed COD phrase
    // must never confirm like a paid order.
    paymentTerms: det.paymentTerms ?? (['cod', 'pay-later'].includes(raw.paymentTerms) ? raw.paymentTerms : null),
    language: det.language,
    evidence: raw.evidence && typeof raw.evidence === 'object' ? raw.evidence : {},
    extractor: 'mistral-medium-latest',
  };
}

export async function extractWithModel(message, { gateway = process.env.BELIGA_MISTRAL_GATEWAY, fetchFn = fetch, catalogue = null } = {}) {
  if (!gateway) return extract(message, { catalogue });
  try {
    const res = await fetchFn(`${gateway.replace(/\/$/, '')}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      signal: AbortSignal.timeout(8000),
      body: JSON.stringify({
        model: 'mistral-medium-latest', temperature: 0, max_tokens: 220,
        response_format: { type: 'json_object' },
        messages: [{ role: 'system', content: systemFor(catalogue) }, { role: 'user', content: message }],
      }),
    });
    if (!res.ok) return extract(message, { catalogue });
    const data = await res.json();
    const parsed = JSON.parse(data.choices[0].message.content);
    return validateModelExtraction(parsed, message, catalogue) || extract(message, { catalogue });
  } catch {
    return extract(message, { catalogue });
  }
}
