import { test } from 'node:test';
import assert from 'node:assert/strict';
import { promoIntent, pineconePromoLookup, catalogueRecords } from '../src/connectors.js';
import { extract, bahasaNumber, parseMoneyWords } from '../src/extract.js';

test('promo intent and records carry expired promo', () => {
  assert.equal(promoIntent('promo November Rp8.000 masih bisa?'), true);
  assert.equal(promoIntent('keripik 20 bungkus'), false);
  const promo = catalogueRecords().find(r => r.kind === 'promo');
  assert.equal(promo.validTo, '2026-11-30');
  assert.equal(catalogueRecords().length, 13);
});

test('pinecone lookup marks expired hit, mocked gateway', async () => {
  const fetchFn = async () => ({ ok: true, json: async () => ({ result: { hits: [
    { _id: 'PROMO-NOV20', _score: 0.91, fields: { kind: 'promo', text: 'Promo November: keripik singkong balado Rp8.000, berlaku 1 sampai 30 November 2026.', promoUnitPrice: 8000, validFrom: '2026-11-01', validTo: '2026-11-30' } },
  ] } }) });
  const lookup = await pineconePromoLookup('promo november keripik', {
    fetchFn, env: { BELIGA_PINECONE_GATEWAY: 'http://sprite.internal/x' }, today: '2026-12-26',
  });
  assert.equal(lookup.promo.expired, true);
  assert.equal(lookup.promo.promoUnitPrice, 8000);
});

test('Bahasa voice quantities and spoken prices extract', () => {
  assert.equal(bahasaNumber('dua puluh bungkus'), 20);
  assert.equal(bahasaNumber('seratus botol'), 100);
  assert.equal(parseMoneyWords('harga sembilan ribu lima ratus bisa'), 9500);
  const e = extract('Kak, keripik belado dua puluh bungkus ya.');
  assert.equal(e.sku, 'BLG-01'); assert.equal(e.qty, 20);
});
