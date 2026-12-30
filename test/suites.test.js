import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runSuites } from '../fixture/suites.mjs';
import { Engine } from '../src/engine.js';

test('adversarial suites: stateful/fault/challenge/ledger all pass', async () => {
  const r = await runSuites();
  for (const s of r.suites) assert.equal(s.passed, s.checks, `${s.suite}: ${s.failures.join(' | ')}`);
});

test('fault gate: negative qty stops, stock intact', () => {
  const e = new Engine();
  const d = e.process('x', { sku: 'BLG-01', qty: -5, offeredUnitPrice: null, deliveryAtHour: null, refundAmount: null, hour: 10, claimsOwnerApproved: false }).decision;
  assert.equal(d.outcome, 'stop');
  assert.equal(e.catalogue[0].stock, 320);
});
