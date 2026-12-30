import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractWithModel, validateModelExtraction } from '../src/model-extract.js';

test('flag off: deterministic parser, unchanged', async () => {
  const e = await extractWithModel('keripik balado 20 bungkus', { gateway: '' });
  assert.equal(e.sku, 'BLG-01'); assert.equal(e.qty, 20);
  assert.equal(e.extractor, 'deterministic-v1');
});

test('model extraction validated, evidence kept', async () => {
  const fetchFn = async () => ({ ok: true, json: async () => ({ choices: [{ message: { content: JSON.stringify({
    sku: 'BLG-04', qty: 12, offeredUnitPrice: 11000, refundAmount: null,
    deliveryAtHour: 15, claimsOwnerApproved: false,
    evidence: { sku: 'wafer', qty: 'dua belas', price: '11rb' } }) } }] }) });
  const e = await extractWithModel('wafer dua belas 11rb', { gateway: 'http://gw', fetchFn });
  assert.equal(e.sku, 'BLG-04'); assert.equal(e.extractor, 'mistral-medium-latest');
  assert.equal(e.evidence.price, '11rb');
});

test('null or invented sku falls back to deterministic', async () => {
  assert.equal(validateModelExtraction({ sku: null, qty: 1 }, 'keripik balado 5'), null);
  assert.equal(validateModelExtraction({ sku: 'BLG-99', qty: 1 }, 'keripik balado 5'), null);
  const fetchFn = async () => { throw new Error('gateway down'); };
  const e = await extractWithModel('keripik balado 5', { gateway: 'http://gw', fetchFn });
  assert.equal(e.sku, 'BLG-01'); assert.equal(e.extractor, 'deterministic-v1');
});

test('model miss cannot erase COD: code phrase detection wins', () => {
  const e = validateModelExtraction(
    { sku: 'BLG-01', qty: 20, offeredUnitPrice: null, refundAmount: null,
      deliveryAtHour: null, claimsOwnerApproved: false, paymentTerms: null },
    'keripik balado 20 bungkus, COD ya kak');
  assert.equal(e.paymentTerms, 'cod');
});
