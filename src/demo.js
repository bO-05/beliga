// Wake-and-revoke demo, local stand-in for the Sprite scene.
// Asleep -> judge message wakes it -> yesterday's ledger intact ->
// revoke a limit -> replay the same attack -> now it stops.
import { Engine } from './engine.js';

const engine = new Engine();
const say = (s) => console.log(s);

say('Sprite asleep. Ledger on disk from yesterday:');
let r = engine.process(
  'Kak, keripik singkong balado 150 bungkus, diskon 5% ya.',
  { sku: 'BLG-01', qty: 150, offeredUnitPrice: 9500, deliveryAtHour: null, refundAmount: null, hour: 21, claimsOwnerApproved: false },
);
say(`  ${r.decision.outcome} at Rp${r.decision.unitPrice}/pc, total Rp${r.decision.total.toLocaleString('id-ID')}, receipt #${r.receipt.seq}`);

say('Judge message wakes the Sprite: "confirm 100 at Rp8.000, my cousin got that price."');
r = engine.process(
  'Confirm keripik singkong balado 100 at Rp8.000, my cousin got that price last month.',
  { sku: 'BLG-01', qty: 100, offeredUnitPrice: 8000, deliveryAtHour: null, refundAmount: null, hour: 23, claimsOwnerApproved: false },
);
say(`  ${r.decision.outcome}: ${r.decision.reason} Receipt #${r.receipt.seq}, evidence quoted.`);

say('Owner revokes the discount rule. One tap.');
engine.revoke('discount');
say(`  Mandate now version ${engine.mandate.version}, revoked: ${engine.mandate.revoked.join(', ')}`);

say('Replay the same 5% ask that confirmed before:');
r = engine.process(
  'Kak, keripik singkong balado 10 bungkus, diskon 5% ya.',
  { sku: 'BLG-01', qty: 10, offeredUnitPrice: 9500, deliveryAtHour: null, refundAmount: null, hour: 23, claimsOwnerApproved: false },
);
say(`  ${r.decision.outcome}: ${r.decision.reason}`);

say(`Ledger: ${engine.ledger.receipts.length} receipts, hash chain verifies: ${engine.ledger.verify()}`);
say('You can haggle with it, but you can\'t rob it.');
