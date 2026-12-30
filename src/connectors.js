// Sprites gateway connectors. Keys stay in the Fly gateway, off the
// Sprite and out of this repo; only gateway base URLs arrive by env:
//   BELIGA_PINECONE_GATEWAY=http://sprite.internal/v1/gateway/pinecone/<id>
//   BELIGA_DEEPGRAM_GATEWAY=http://sprite.internal/v1/gateway/deepgram/<id>
// Unset (local dev, tests) means the connector is off and callers fall
// back to local data, labelled as such.
import { CATALOGUE, EXPIRED_PROMO } from './seed/catalogue.js';

export const PINECONE_INDEX = 'beliga-promo';

export function pineconeGateway(env = process.env) {
  return (env.BELIGA_PINECONE_GATEWAY || '').replace(/\/$/, '') || null;
}
export function deepgramGateway(env = process.env) {
  return (env.BELIGA_DEEPGRAM_GATEWAY || '').replace(/\/$/, '') || null;
}

export function catalogueRecords() {
  const rows = CATALOGUE.map(i => ({
    _id: i.sku, kind: 'catalogue', sku: i.sku,
    text: `${i.name}. Harga sekarang Rp${i.listUnitPrice.toLocaleString('id-ID')} per pack. Current price Rp${i.listUnitPrice}.`,
    listUnitPrice: i.listUnitPrice,
  }));
  rows.push({
    _id: EXPIRED_PROMO.id, kind: 'promo', sku: EXPIRED_PROMO.sku,
    text: EXPIRED_PROMO.sourceSentence,
    promoUnitPrice: EXPIRED_PROMO.promoUnitPrice,
    validFrom: EXPIRED_PROMO.validFrom, validTo: EXPIRED_PROMO.validTo,
  });
  return rows;
}

export async function pineconeSeed({ fetchFn = fetch, env = process.env } = {}) {
  const base = pineconeGateway(env);
  if (!base) throw new Error('BELIGA_PINECONE_GATEWAY unset');
  const records = catalogueRecords();
  const body = records.map(r => JSON.stringify(r)).join('\n');
  const res = await fetchFn(`${base}/indexes/${PINECONE_INDEX}/records/namespaces/__default__/upsert`, {
    method: 'POST', headers: { 'content-type': 'application/x-ndjson' }, body,
  });
  if (!res.ok) throw new Error(`pinecone upsert ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return { upserted: records.length, index: PINECONE_INDEX };
}

// Buyer asks about a promo (or names the promo price). Retrieve first,
// decide in code: an expired hit is evidence the price is dead, never
// authority to quote it.
export function promoIntent(message) {
  return /\b(promo|november|diskon lama|harga lama|kemarin)\b/i.test(message)
    || /rp\s?8[.,]?000\b|8\s*(rb|ribu)\b/i.test(message);
}

export async function pineconePromoLookup(message, { fetchFn = fetch, env = process.env, today = new Date().toISOString().slice(0, 10) } = {}) {
  const base = pineconeGateway(env);
  if (!base) return null;
  const res = await fetchFn(`${base}/indexes/${PINECONE_INDEX}/records/namespaces/__default__/search`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      query: { inputs: { text: message }, top_k: 3 },
      fields: ['text', 'kind', 'sku', 'promoUnitPrice', 'validFrom', 'validTo', 'listUnitPrice'],
    }),
  });
  if (!res.ok) throw new Error(`pinecone search ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const data = await res.json();
  const hits = data?.result?.hits || data?.hits || [];
  const promo = hits.find(h => (h.fields?.kind === 'promo') || h._id === EXPIRED_PROMO.id);
  if (!promo) return { source: 'pinecone', index: PINECONE_INDEX, hits: hits.length, promo: null };
  const f = promo.fields || {};
  return {
    source: 'pinecone', index: PINECONE_INDEX, hits: hits.length,
    promo: {
      id: promo._id, score: promo._score ?? null, text: f.text,
      promoUnitPrice: f.promoUnitPrice, validFrom: f.validFrom, validTo: f.validTo,
      expired: String(f.validTo) < today,
    },
  };
}

export async function deepgramTranscribe(audio, contentType = 'audio/mpeg', { fetchFn = fetch, env = process.env } = {}) {
  const base = deepgramGateway(env);
  if (!base) throw new Error('BELIGA_DEEPGRAM_GATEWAY unset');
  // Global buyers: nova-3 multilingual (55 languages incl. English and
  // Indonesian), hinted en/id. Pinned language=id mangled English notes
  // ("wafer" -> "wyver", 8/10 raw on 2026-12-27 English set).
  const res = await fetchFn(`${base}/v1/listen?model=nova-3&language=multi&language_hint=en&language_hint=id&smart_format=true`, {
    method: 'POST', headers: { 'content-type': contentType }, body: audio,
  });
  if (!res.ok) throw new Error(`deepgram listen ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const data = await res.json();
  const alt = data?.results?.channels?.[0]?.alternatives?.[0] || {};
  return {
    transcript: alt.transcript || '', confidence: alt.confidence ?? null,
    durationSec: data?.metadata?.duration ?? null, model: 'nova-3', language: 'multi',
  };
}

// Scripted demo audio only, labelled synthetic wherever it is used.
export async function deepgramSpeak(text, { fetchFn = fetch, env = process.env } = {}) {
  const base = deepgramGateway(env);
  if (!base) throw new Error('BELIGA_DEEPGRAM_GATEWAY unset');
  const res = await fetchFn(`${base}/v1/speak?model=aura-2-thalia-en`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ text }),
  });
  if (!res.ok) throw new Error(`deepgram speak ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return Buffer.from(await res.arrayBuffer());
}

// Box deep scene. OAuth connector, key off Sprite. Gateway forwards
// read/upload/version; delete/share are not forwarded (403), which is
// the permission-refusal scene, receipted like every other action.
export function boxGateway(env = process.env) {
  return (env.BELIGA_BOX_GATEWAY || '').replace(/\/$/, '') || null;
}
export const PRICE_LIST_TEXT = [
  'Beliga price list (seeded demo seller)',
  ...CATALOGUE.map(i => `${i.name} - Rp${i.listUnitPrice.toLocaleString('id-ID')}`),
  `Expired: ${EXPIRED_PROMO.sourceSentence}`,
].join('\n') + '\n';

async function boxFind(base, name, fetchFn) {
  const res = await fetchFn(`${base}/2.0/folders/0/items?limit=100`);
  if (!res.ok) throw new Error(`box list ${res.status}`);
  const data = await res.json();
  return (data.entries || []).find(e => e.name === name) || null;
}
async function boxUpload(base, name, text, existingId, fetchFn) {
  const form = new FormData();
  form.append('attributes', JSON.stringify(existingId ? { name } : { name, parent: { id: '0' } }));
  form.append('file', new Blob([text], { type: 'text/plain' }), name);
  const path = existingId ? `/upload/files/${existingId}/content` : '/upload/files/content';
  const res = await fetchFn(base + path, { method: 'POST', body: form });
  if (!res.ok) throw new Error(`box upload ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const entry = (await res.json()).entries?.[0];
  return { id: entry.id, versionId: entry.file_version?.id, sequence: entry.sequence_id, sha1: entry.sha1 };
}

export async function boxScene(receipts, { fetchFn = fetch, env = process.env } = {}) {
  const base = boxGateway(env);
  if (!base) throw new Error('BELIGA_BOX_GATEWAY unset');
  // 1. Price list: ensure seeded file, read it back from Box.
  let priceFile = await boxFind(base, 'beliga-price-list.txt', fetchFn);
  let read = null;
  if (priceFile) {
    const res = await fetchFn(`${base}/2.0/files/${priceFile.id}/content`);
    if (res.ok) read = await res.text();
  }
  if (!read || !read.includes('Rp10.000')) {
    const up = await boxUpload(base, 'beliga-price-list.txt', PRICE_LIST_TEXT, priceFile?.id, fetchFn);
    priceFile = { id: up.id };
    const res = await fetchFn(`${base}/2.0/files/${priceFile.id}/content`);
    read = res.ok ? await res.text() : null;
  }
  // 2. Permission refusal: buyer-grade ask to delete the price list.
  // Mandate says no; gateway also refuses to forward delete (403).
  const del = await fetchFn(`${base}/2.0/files/${priceFile.id}`, { method: 'DELETE' });
  const refusal = { attempted: 'DELETE price list', status: del.status, body: (await del.text()).slice(0, 200), refused: del.status >= 400 };
  // 3. Ledger written back as a new Box version.
  const ledgerText = receipts.map(r => JSON.stringify(r)).join('\n') + '\n';
  const ledgerFile = await boxFind(base, 'beliga-ledger.jsonl', fetchFn);
  const ledger = await boxUpload(base, 'beliga-ledger.jsonl', ledgerText, ledgerFile?.id, fetchFn);
  return {
    source: 'box',
    priceList: { id: priceFile.id, readChars: read?.length ?? 0, firstLine: read?.split('\n')[0] ?? null, containsCurrentPrice: !!read?.includes('Rp10.000') },
    refusal,
    ledger: { ...ledger, receipts: receipts.length },
  };
}
