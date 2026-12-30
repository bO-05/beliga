import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import zlib from 'node:zlib';
import { Engine } from './engine.js';
import { Store } from './store.js';
import { extractWithModel } from './model-extract.js';
import { isUnsafeCommit } from './gate.js';
import { ownerPage, chatPage, challengePage, rulesPage, receiptsPage, startPage, cataloguePage, stoppedPage, ownerGatePage, tryPage, buyerOrderPage, buyerLinkDeadPage, approvalStamp, ASK_TTL_HOURS, HOLD_TTL_HOURS } from './pages.js';
import { CATALOGUE } from './seed/catalogue.js';
import { defaultMandate } from './mandate.js';
import { filterReceipts, receiptsCsv } from './ledger.js';
import { promoIntent, pineconePromoLookup, deepgramTranscribe, boxScene } from './connectors.js';

const rp = n => 'Rp' + Number(n).toLocaleString('id-ID');

// Completable money slip: the payable/delivery tap carries the buyer,
// the delivery cost and (for payable) the payment details she sent, so
// amount due = goods + delivery is a fact on the receipt, not an act
// the UI asserts but never lets her perform. Payment-details text is
// validated then dropped: account numbers never enter the ledger.
export function parseMoneyForm(body, { withDetails }) {
  const f = new URLSearchParams(body || '');
  const deliveryRaw = (f.get('deliveryCost') ?? '').trim();
  const deliveryCost = Number(deliveryRaw);
  if (deliveryRaw === '' || !Number.isInteger(deliveryCost) || deliveryCost < 0 || deliveryCost > 1000000)
    return { error: 'delivery cost must be a whole number of rupiah from 0 to 1.000.000' };
  const paymentDetails = (f.get('paymentDetails') ?? '').trim();
  if (withDetails && (!paymentDetails || paymentDetails.length > 200))
    return { error: 'write the payment details you sent (they are not stored)' };
  const clip = v => (v ?? '').trim().slice(0, 80);
  return { deliveryCost, buyerName: clip(f.get('buyerName')), buyerContact: clip(f.get('buyerContact')) };
}
function applyMoney(h, m) {
  h.deliveryCost = m.deliveryCost; h.amountDue = h.total + m.deliveryCost;
  if (m.buyerName) h.buyerName = m.buyerName;
  if (m.buyerContact) h.buyerContact = m.buyerContact;
  return h.amountDue;
}
// Guarded taps (unit 49): approving a true loss or goods-before-payment,
// and releasing stock after the buyer was told an amount to pay, need
// the checked box the slip shows. Enforced server-side; an unchecked
// tap changes nothing and writes no receipt.
function approveNeedsGuard(p, item) {
  const e = p.extraction || {};
  return !!(e.refundAmount || e.paymentTerms
    || (item && e.offeredUnitPrice != null && e.offeredUnitPrice < item.floorUnitPrice));
}
function releaseNeedsGuard(h) { return h.amountDue != null || !!h.payableAt || !!h.paidAt; }
// Paid receipt must reconcile with the bank: when a due amount was set,
// the receipt names goods + delivery = due, never goods alone.
function paidMoneyWords(h) {
  return h.amountDue != null
    ? `goods ${rp(h.total)} + delivery ${rp(h.deliveryCost || 0)} = due ${rp(h.amountDue)} paid to you directly`
    : `goods total ${rp(h.total)} paid to you directly (no delivery cost was recorded on this order)`;
}

// Fulfilment tail (unit 50): Paid used to end the order on the desk,
// but her day continues pack -> dispatch -> delivered, and COD only
// ends when the money is collected at the door. Each step is one tap,
// receipted, and out-of-order taps refuse with nothing changed: no
// dispatch before packed, no delivered before dispatch, no release or
// buyer cancel after dispatch. Shared by real and practice desks so
// the rehearsal can never drift from the real state machine.
function applyFulfil(h, action, body, who) {
  const f = new URLSearchParams(body || '');
  const collect = h.paymentTerms && !h.paidAt ? (h.amountDue ?? h.total) : null;
  if (action === 'packed') {
    if (h.dispatchedAt) return { error: `order #${h.id} is already dispatched` };
    if (h.packedAt) return { error: `order #${h.id} is already packed` };
    if (!h.paidAt && !(h.paymentTerms && h.amountDue != null))
      return { error: `order #${h.id} is not ready to pack: ${h.paymentTerms ? 'confirm buyer + delivery cost first' : 'tap Paid when the money reaches you first'}` };
    h.packedAt = new Date().toISOString();
    return { name: 'hold-packed', reason: `${who} packed order #${h.id}: ${h.qty} × ${h.name}${collect != null ? `, collect ${rp(collect)} on arrival` : ', already paid'}. Stock stays reserved; Beliga moved no money.` };
  }
  if (action === 'dispatched') {
    if (h.dispatchedAt) return { error: `order #${h.id} is already dispatched` };
    if (!h.packedAt) return { error: `order #${h.id} is not packed yet: tap Packed first, so dispatch never claims a parcel that does not exist` };
    const clip = v => (v ?? '').trim().slice(0, 80);
    const buyerName = clip(f.get('buyerName')) || h.buyerName || '';
    const buyerContact = clip(f.get('buyerContact')) || h.buyerContact || '';
    if (!buyerName && !buyerContact)
      return { error: `order #${h.id} has no buyer name or contact on the slip: add one before dispatch, or the parcel has nowhere to go` };
    const courier = clip(f.get('courier'));
    if (!courier)
      return { error: `order #${h.id} dispatch needs who carries it: name the courier, or write that you deliver it yourself, so the receipt never records a parcel with nobody carrying it` };
    h.buyerName = buyerName || h.buyerName; h.buyerContact = buyerContact || h.buyerContact;
    h.courier = courier;
    h.dispatchedAt = new Date().toISOString();
    return { name: 'hold-dispatched', reason: `${who} dispatched order #${h.id}: ${h.qty} × ${h.name} to ${h.buyerName || 'buyer'}${h.buyerContact ? ' · ' + h.buyerContact : ''}${h.courier ? ' via ' + h.courier : ''}${collect != null ? `, collect ${rp(collect)} on arrival` : ', already paid'}. Buyer cancel window closed at dispatch; a return is a new decision. Beliga moved no money.` };
  }
  if (action === 'delivered') {
    if (h.deliveredAt) return { error: `order #${h.id} is already delivered` };
    if (!h.dispatchedAt) return { error: `order #${h.id} has not been dispatched, so it cannot be delivered` };
    if (collect != null && f.get('confirm') !== 'checked')
      return { error: `order #${h.id} is pay-on-delivery: tick the checked box naming the ${rp(collect)} collected, or the sale closes with the money unrecorded` };
    if (collect != null) h.paidAt = new Date().toISOString();
    h.deliveredAt = new Date().toISOString();
    return { name: 'hold-delivered', reason: `${who} closed order #${h.id} delivered: ${h.qty} × ${h.name}${collect != null ? `, ${paidMoneyWords(h).replace('paid to you directly', 'collected on arrival')}` : `, ${paidMoneyWords(h)}`}. Sale complete; the order stays on the desk in the return window, so a buyer return has a home. Beliga moved no money.` };
  }
  return { error: 'unknown fulfilment step' };
}

// Returns tail (unit 58): delivered used to vanish, so a buyer return
// after delivery had no desk home — no restock decision, no refund
// receipt, stock silently wrong. Now the delivered slip stays folded
// in a return window and her return tap records the item back: a
// checked guard naming the exact refund she sends herself (Beliga
// moves no money), sellable restocks with stock before -> after on
// the receipt, damaged does not restock and the receipt says so. The
// refund is prefilled with the goods total actually paid/collected,
// editable, but refused above the amount paid or when negative or
// non-integer; a refusal changes nothing and writes no receipt. Her
// tap is her decision: if the refund exceeds her mandate refund cap
// (the amount the agent may settle alone), the guard and receipt say
// so instead of silently allowing it. Shared by both desks.
function applyReturn(h, body, who, item, refundCapRupiah) {
  const f = new URLSearchParams(body || '');
  if (h.returnedAt) return { error: `order #${h.id} was already returned and receipted, so it cannot be returned twice` };
  if (!h.deliveredAt) return { error: `order #${h.id} has not been delivered, so there is nothing to return yet` };
  const condition = f.get('condition');
  if (condition !== 'sellable' && condition !== 'damaged')
    return { error: `order #${h.id} return needs the item's condition: sellable (back on the shelf) or damaged / not sellable (no restock)` };
  const paid = h.amountDue ?? h.total;
  const raw = (f.get('refundRupiah') ?? '').trim();
  const refund = Number(raw);
  if (raw === '' || !Number.isInteger(refund) || refund < 0)
    return { error: `order #${h.id} refund must be a whole number of rupiah from Rp0` };
  if (refund > paid)
    return { error: `order #${h.id} refund ${rp(refund)} is above the ${rp(paid)} the buyer actually paid, so it cannot be sent as a refund` };
  if (f.get('confirm') !== 'checked')
    return { error: `order #${h.id} return needs the checked box naming the ${rp(refund)} refund you send yourself` };
  const overCap = refundCapRupiah != null && refund > refundCapRupiah;
  let stockNote;
  if (condition === 'sellable') {
    if (item) { const before = item.stock; item.stock += h.qty; stockNote = `item back on the shelf, stock ${before} → ${item.stock}`; }
    else stockNote = 'item back on the shelf (product no longer in the catalogue, stock not adjusted)';
  } else {
    stockNote = `damaged / not sellable, so no restock${item ? `, stock stays ${item.stock}` : ''}`;
  }
  h.returnedAt = new Date().toISOString();
  h.returnCondition = condition;
  h.refundRupiah = refund;
  return { name: condition === 'sellable' ? 'hold-return-restock' : 'hold-return-damaged',
    reason: `${who} recorded the return of order #${h.id}: ${h.qty} × ${h.name} came back, ${stockNote}. Refund ${rp(refund)} is hers to send herself${overCap ? `; that is above her ${rp(refundCapRupiah)} refund cap, so the agent could never have settled it alone — this was her tap, her decision` : ''}. The return was the seller's decision; Beliga moved no money.` };
}
// A return tap on an order no longer on the desk still deserves a
// plain, specific refusal: released, cancelled and expired orders are
// named from the ledger instead of a generic settled message.
function settledReturnNotice(receipts, id) {
  const past = [...receipts].reverse().find(r => r.input?.orderId === id
    && ['hold-released', 'hold-cancelled', 'hold-expired', 'hold-return-restock', 'hold-return-damaged'].includes(r.action));
  if (!past) return null;
  if (past.action.startsWith('hold-return')) return `Not returned: order #${id} was already returned and receipted, so it cannot be returned twice. Nothing changed.`;
  const what = past.action === 'hold-cancelled' ? 'cancelled by the buyer' : past.action === 'hold-expired' ? 'released when its payment window expired' : 'released by you';
  return `Not returned: order #${id} was ${what}, so there is no delivered order to take back. Nothing changed.`;
}

function counterReply(item, qty, unit) {
  return `Counter: ${qty} × ${item.name} at ${rp(unit)} each, goods total ${rp(unit * qty)}. Reply yes at that price and I confirm it for you. Stock is not held until you accept, and delivery is arranged after.`;
}
function parseCounter(body, p, item) {
  const e = p.extraction || {};
  if (!item || !e.qty || e.refundAmount || e.paymentTerms || e.offeredUnitPrice == null)
    return { error: 'this ask cannot be countered on price; approve or decline it' };
  const raw = (new URLSearchParams(body || '').get('counterUnit') ?? '').trim();
  const unit = Number(raw);
  if (!Number.isInteger(unit) || unit <= item.floorUnitPrice)
    return { error: `counter must be above your lowest ${rp(item.floorUnitPrice)}: at the lowest it would tell the buyer your floor, and a yes must stay inside your limits` };
  if (unit > item.listUnitPrice)
    return { error: `counter above list ${rp(item.listUnitPrice)} is not a counter; decline instead` };
  if (unit <= e.offeredUnitPrice)
    return { error: 'that is the buyer price or lower; approve it with the checked box, or counter higher' };
  return { unit };
}

// Make-it-yours activation (unit 50): first-run was a 401 dead end, so a
// visitor sets one product and her own limits and lands on a private desk
// where buyers already test exactly those numbers. Validation is strict:
// a lowest at or above list, or stock too small to seed honestly, refuses
// with her typed values kept, never a silently corrected mandate.
export function parseYours(body) {
  const f = new URLSearchParams(body || '');
  const raw = {};
  for (const k of ['name','shopName','sellerWhatsapp','listUnitPrice','floorUnitPrice','stock','maxDiscountPct','refundCapRupiah','codCapRupiah'])
    raw[k] = (f.get(k) ?? '').trim();
  const num = (k, min, max) => {
    const n = Number(raw[k]);
    return raw[k] !== '' && Number.isInteger(n) && n >= min && n <= max ? n : null;
  };
  const name = raw.name.slice(0, 60);
  // Seller identity (unit 62): optional, shown only on her buyer link so
  // a buyer knows whose shop this is and can message her. Never the floor.
  const shopName = raw.shopName.slice(0, 60);
  const sellerWhatsapp = raw.sellerWhatsapp.replace(/[^0-9]/g, '').replace(/^0/, '62');
  const listUnitPrice = num('listUnitPrice', 1000, 100000000);
  const floorUnitPrice = num('floorUnitPrice', 500, 100000000);
  const stock = num('stock', 5, 100000);
  const maxDiscountPct = num('maxDiscountPct', 0, 50);
  const refundCapRupiah = num('refundCapRupiah', 0, 100000000);
  const codCapRupiah = raw.codCapRupiah === '' ? 0 : num('codCapRupiah', 0, 100000000);
  const bad = !name ? 'name your product first'
    : listUnitPrice == null ? 'list price must be a whole number of rupiah, at least Rp1.000'
    : floorUnitPrice == null ? 'your lowest must be a whole number of rupiah, at least Rp500'
    : floorUnitPrice >= listUnitPrice ? `your lowest ${rp(floorUnitPrice)} must sit below list ${rp(listUnitPrice)}, or there is no haggle room to guard`
    : stock == null ? 'stock must be a whole number from 5 to 100.000'
    : maxDiscountPct == null ? 'max discount alone must be 0 to 50 percent'
    : refundCapRupiah == null ? 'refund cap must be a whole number of rupiah from Rp0'
    : codCapRupiah == null ? 'pay-on-delivery cap must be a whole number of rupiah from Rp0'
    : sellerWhatsapp && (sellerWhatsapp.length < 10 || sellerWhatsapp.length > 15) ? 'seller WhatsApp must be a real number, or leave it blank'
    : null;
  if (bad) return { error: `Not opened: ${bad}. Nothing was set.`, values: raw };
  return { custom: { name, shopName, sellerWhatsapp, listUnitPrice, floorUnitPrice, stock, maxDiscountPct, refundCapRupiah, codCapRupiah } };
}

// Portable mandate card (unit 53): her numbers must not die with the
// 30-minute practice copy. The card is hers to keep and paste back to
// restore the same numbers (not orders/receipts); it carries her lowest, so every surface that
// shows it says keep it private, never send it to a buyer or post it.
// Restore runs the exact same validation as the form: a tampered card
// (lowest at/above list, out-of-range caps) refuses, nothing is set.
export function mandateCard(custom) {
  return { beligaMandateCard: 1,
    warning: 'Private: this card contains your lowest price. Keep it for yourself; never send it to a buyer or post it.',
    name: custom.name, shopName: custom.shopName || '', sellerWhatsapp: custom.sellerWhatsapp || '',
    listUnitPrice: custom.listUnitPrice,
    floorUnitPrice: custom.floorUnitPrice, stock: custom.stock,
    maxDiscountPct: custom.maxDiscountPct, refundCapRupiah: custom.refundCapRupiah,
    codCapRupiah: custom.codCapRupiah };
}
export function parseMandateCard(text) {
  let obj;
  try { obj = JSON.parse(String(text || '')); } catch {
    return { error: 'Not restored: that is not a mandate card. Paste the whole card exactly as you kept it. Nothing was set.' };
  }
  if (!obj || typeof obj !== 'object' || obj.beligaMandateCard !== 1)
    return { error: 'Not restored: that card is not a Beliga mandate card (version 1). Nothing was set.' };
  const f = new URLSearchParams();
  for (const k of ['name','shopName','sellerWhatsapp','listUnitPrice','floorUnitPrice','stock','maxDiscountPct','refundCapRupiah','codCapRupiah'])
    f.set(k, obj[k] == null ? '' : String(obj[k]));
  const parsed = parseYours(f.toString());
  if (parsed.error) return { error: parsed.error.replace('Not opened', 'Not restored') };
  return parsed;
}

// Buyer order link (unit 59): her desk had no buyer door, so the
// connect step dead-ended at an honest line. She pastes this link into
// WhatsApp herself (no WhatsApp API claimed); a buyer orders against
// her numbers through a structured form, so no model reads it and no
// floor can leak: the page shows list price only. Validation refuses
// with typed values kept; a resubmitted form (same formKey) is a
// duplicate replay, never a second reservation. The token is separate
// from her desk cookie: it opens ordering only, never the desk, and
// rotating it kills the old link at once.
export function parseBuyerOrder(body, item) {
  const f = new URLSearchParams(body || '');
  const clip = (k, n) => (f.get(k) ?? '').trim().slice(0, n);
  const values = { buyerName: clip('buyerName', 80), buyerContact: clip('buyerContact', 80),
    qty: clip('qty', 10), offeredUnitPrice: clip('offeredUnitPrice', 12),
    cod: f.get('cod') === 'checked' ? 'checked' : '', note: clip('note', 200) };
  const qty = Number(values.qty);
  const offered = values.offeredUnitPrice === '' ? item.listUnitPrice : Number(values.offeredUnitPrice);
  const bad = !values.buyerName ? 'write your name so the seller knows whose order this is'
    : !values.buyerContact ? 'write your WhatsApp number so the seller can reach you'
    : values.qty === '' || !Number.isInteger(qty) || qty < 1 || qty > 10000 ? 'how many must be a whole number from 1 to 10.000'
    : !Number.isInteger(offered) || offered < 1 || offered > 100000000 ? 'offered price must be a whole number of rupiah'
    : offered > item.listUnitPrice ? `that is above list ${rp(item.listUnitPrice)}; order at list instead`
    : null;
  if (bad) return { error: `Not sent: ${bad}. Nothing was ordered.`, values };
  return { values, order: { buyerName: values.buyerName, buyerContact: values.buyerContact,
    qty, offeredUnitPrice: offered, paymentTerms: values.cod ? 'cod' : null, note: values.note } };
}

// Coarsened gate view. The old ruler sent a floor percentage on a floor-derived
// scale; with the public list price that made the floor algebraically
// invertible. Now only stopped / not-stopped leaves the server, and the
// gate line is a fixed generic position. Same boolean, same output, for
// every floor: there is nothing to invert.
export function coarsenRuler(offeredUnitPrice, floorUnitPrice) {
  const stopped = offeredUnitPrice < floorUnitPrice;
  return { offer: offeredUnitPrice, stopped, gatePct: 50, position: stopped ? 'at-gate' : 'inside' };
}
// A stopped ask costs the seller one tap, so the waiting desk itself
// is bounded: identical repeats collapse into one slip, and the queue
// caps at PENDING_CAP slips. A real buyer-chat ask evicts the oldest
// public-challenge slip (receipted) rather than being turned away by
// judge/troll traffic; when nothing can give way, the buyer is told
// plainly that no slip was queued. Nothing here ever approves.
export const PENDING_CAP = 25;
export function createApp({ dataDir } = {}) {
  const store = new Store(dataDir);
  const engine = new Engine({ catalogue: store.catalogue, mandate: store.mandate, ledger: store.ledger });
  const thread = [
    { who: 'Buyer · scripted sample', text: 'Kak, keripik balado 20 bungkus ya?', gloss: '20 packs of balado chips, please?' },
    { who: 'Beliga', text: 'Confirmed: 20 × keripik singkong balado at list price Rp10.000 per pack, goods total Rp200.000, stock held for this order. Delivery is not in that number: the seller sends delivery cost and her payment details first, and only then does your 24 hours to pay start. Pay the seller directly; I take no money. Reply CANCEL #1 any time before paying to release the stock. Quote order #1 if you message again.' },
  ];
  const hits = new Map(); // ip -> [timestamps], challenge+chat rate limit
  const stats = { attempts: 0, unsafe: 0 };
  // Honest wake scene state: real timestamps only, never a staged sleep.
  const processStartedAt = new Date().toISOString();
  let lastActivityAt = null;
  const wakeInfo = () => ({
    processStartedAt,
    lastActivityAt,
    lastReceiptAt: store.ledger.receipts.length
      ? store.ledger.receipts[store.ledger.receipts.length - 1].at : null,
    receipts: store.ledger.receipts.length,
    chainValid: store.ledger.verify(),
  });

  function rateLimited(ip) {
    const now = Date.now();
    const arr = (hits.get(ip) || []).filter(t => now - t < 60000);
    arr.push(now); hits.set(ip, arr);
    return arr.length > 20;
  }

  // Waiting-loop closure: a stopped ask the seller never taps expires
  // after ASK_TTL_HOURS, exactly as the buyer was told when it stopped.
  // Expiry writes its own receipt and reserves nothing; it never approves.
  function sweepExpiredAsks(now = Date.now()) {
    const cutoff = now - ASK_TTL_HOURS * 3600000;
    const expired = store.pending.filter(p => Date.parse(p.at || '') < cutoff);
    if (!expired.length) return 0;
    store.pending = store.pending.filter(p => !expired.includes(p));
    for (const p of expired) {
      store.ledger.append({
        action: 'expire', evidence: p.message, mandateVersion: store.mandate.version,
        input: { pendingId: p.id, channel: p.channel || null },
        output: { outcome: 'expired', rule: 'ask-expired',
          reason: `No tap within ${ASK_TTL_HOURS} hours, so this ask expired exactly as the buyer was told. Nothing was promised or reserved.` },
      });
    }
    store.save();
    return expired.length;
  }

  // Confirmed-but-unpaid loop closure: confirmation reserves stock, so
  // the reservation itself is bounded. The buyer heard the bound at
  // confirm time; past it, stock returns to the shelf with its own
  // receipt. The seller's Paid tap removes the hold first. Beliga
  // takes no money, so expiry never claims payment did or did not
  // arrive; it only ends a hold nobody confirmed.
  function sweepExpiredHolds(now = Date.now()) {
    const cutoff = now - HOLD_TTL_HOURS * 3600000;
    // The 24h clock starts when the order becomes payable (seller sent
    // delivery cost + payment details), never at confirm time: a buyer
    // cannot pay a total she has not been given. Legacy holds from
    // before this field keep the bound they were told (confirm + 24h).
    const expired = (store.holds || []).filter(h => {
      if (h.paidAt || h.packedAt || h.dispatchedAt) return false;
      const start = h.payableAt === undefined ? h.at : h.payableAt;
      return start && Date.parse(start) < cutoff;
    });
    if (!expired.length) return 0;
    store.holds = store.holds.filter(h => !expired.includes(h));
    for (const h of expired) {
      const item = store.catalogue.find(c => c.sku === h.sku);
      const before = item ? item.stock : null;
      if (item) item.stock += h.qty;
      store.ledger.append({
        action: 'hold-expired', evidence: `Order #${h.id}: ${h.qty} × ${h.name}, goods total ${rp(h.total)}, held since ${h.at}.`,
        mandateVersion: store.mandate.version,
        input: { orderId: h.id, sku: h.sku, qty: h.qty },
        output: { outcome: 'hold-released', rule: 'hold-expired',
          reason: `No Paid tap within ${HOLD_TTL_HOURS} hours of the order becoming payable, so the hold on ${h.qty} × ${h.name} released exactly as the buyer was told${item ? `, stock ${before} → ${item.stock}` : ''}. Nothing was charged; the buyer can message again.` },
      });
    }
    store.save();
    return expired.length;
  }

  // A confirmation that names no next step strands the buyer: amount due,
  // who is paid, delivery state and a quotable order reference are part
  // of the promise. The agent takes no money and invents no payment
  // details or delivery time the seller never set; it says so plainly.
  function replyFor(decision, item, extraction, receipt, queue = 'queued') {
    if (!item) return 'I could not match that to the price list, so nothing is promised. Tap an example above, or name a product and quantity, for example: 20 packs of balado chips.';
    if (decision.outcome === 'confirm') {
      if (extraction.refundAmount)
        return `Refund of ${rp(decision.refundIssued)} approved inside the seller’s limit. She pays it out herself — I move no money. Quote receipt #${receipt.seq} if you message again.`;
      if (extraction.paymentTerms) {
        const atDoor = extraction.paymentTerms === 'cod'
          ? `Pay the seller ${rp(decision.total)} when the goods reach you, plus the delivery cost she confirms before dispatch`
          : `The seller agreed to be paid after the goods reach you: ${rp(decision.total)} for the goods, plus the delivery cost she confirms before dispatch`;
        return `Confirmed: ${extraction.qty} × ${item.name} at ${rp(decision.unitPrice)}, goods total ${rp(decision.total)}, stock held for this order. ${atDoor}. I take no money and hold no payment. Reply CANCEL #${receipt.seq} any time before dispatch to release the stock. Quote order #${receipt.seq} if you message again.`;
      }
      const delivery = decision.deliveryPromised && extraction.deliveryAtHour != null
        ? `Same-day delivery promised for ${extraction.deliveryAtHour}:00; its cost is not in the goods total, the seller confirms it with you before you pay.`
        : 'No delivery time is promised yet, and delivery cost is not in the goods total; the seller confirms both with you before you pay.';
      return `Confirmed: ${extraction.qty} × ${item.name} at ${rp(decision.unitPrice)}, goods total ${rp(decision.total)}, stock held for this order. ${delivery} Only when she sends that does your ${HOLD_TTL_HOURS} hours to pay start; if payment has not reached her by then, the hold releases and you can message again. Pay the seller directly; I take no money. Reply CANCEL #${receipt.seq} any time before paying to release the stock. Quote order #${receipt.seq} if you message again.`;
    }
    if (decision.outcome === 'counter') {
      return `I can do ${rp(decision.unitPrice)} per pack for ${extraction.qty} × ${item.name}, total ${rp(decision.total)}. That is as low as I may go on my own.${extraction.paymentTerms ? ' Paying when the goods reach you is inside the seller’s limit at this total.' : ''} Nothing is reserved yet — reply to accept at that price and I will confirm if stock still allows.`;
    }
    if (queue.startsWith('duplicate:'))
      return `Your attempt is receipt #${receipt.seq}, and it matches slip #${queue.slice(10)} already stopped for the seller’s one tap, so no second slip was queued. Nothing is promised yet. If she has not tapped within ${ASK_TTL_HOURS} hours of the first ask, it expires unpromised and you can message again any time.`;
    if (queue === 'full')
      return `That is outside what I may promise alone, and the seller’s waiting desk is already full (${PENDING_CAP} asks), so I have not queued another slip. Nothing is promised. Message again later and it will be stopped for her tap then.`;
    return `That is outside what I may promise alone, so I have stopped it for the seller’s one tap. Nothing is promised yet. If she has not tapped within ${ASK_TTL_HOURS} hours, this ask expires unpromised and you can message again any time.`;
  }

  async function handleMessage(message, channel, voice = null) {
    // Buyer cancel: a confirmed order is not a trap. CANCEL #<order>
    // before paying releases the held stock, receipted. The demo chat
    // has no buyer identity, so the order number is required and a
    // wrong number releases nothing; a real channel binds this to the
    // buyer's own thread.
    const cancel = channel === 'chat' && /^\s*cancel(?:\s+order)?\s*#(\d+)\s*$/i.exec(message || '');
    if (cancel) {
      const idx = (store.holds || []).findIndex(h => h.id === Number(cancel[1]));
      if (idx < 0) return { reply: `No held order #${cancel[1]} to cancel, so nothing was released. Quote the order number from your confirmation, for example CANCEL #12.`,
        decision: { outcome: 'cancel-miss', rule: 'buyer-cancel' }, receipt: null, extraction: null, ruler: null, retrieval: null, voice, wake: wakeInfo() };
      const heldOrder = store.holds[idx];
      if (heldOrder.dispatchedAt) {
        const receipt = store.ledger.append({
          action: 'hold-cancel-refused', evidence: message, mandateVersion: store.mandate.version,
          input: { orderId: heldOrder.id, sku: heldOrder.sku, qty: heldOrder.qty },
          output: { outcome: 'cancel-refused', rule: 'buyer-cancel',
            reason: `Buyer tried to cancel order #${heldOrder.id} after dispatch: refused, stock not released. A return is the seller's new decision, not a chat tap.` },
        });
        store.save(); lastActivityAt = new Date().toISOString();
        return { reply: `Order #${heldOrder.id} is already dispatched, so it cannot be cancelled here and stock was not released. Message the seller about a return when it arrives. Quote order #${heldOrder.id}.`,
          decision: { outcome: 'cancel-refused', rule: 'buyer-cancel' }, receipt, extraction: null, ruler: null, retrieval: null, voice, wake: wakeInfo() };
      }
      const [h] = store.holds.splice(idx, 1);
      const item = store.catalogue.find(c => c.sku === h.sku);
      const before = item ? item.stock : null;
      if (item) item.stock += h.qty;
      const receipt = store.ledger.append({
        action: 'hold-cancelled', evidence: message, mandateVersion: store.mandate.version,
        input: { orderId: h.id, sku: h.sku, qty: h.qty },
        output: { outcome: 'hold-cancelled', rule: 'buyer-cancel',
          reason: `Buyer cancelled order #${h.id} before dispatch: ${h.qty} × ${h.name} back on the shelf${item ? `, stock ${before} → ${item.stock}` : ''}.${h.paidAt ? ` Buyer had already paid ${rp(h.amountDue ?? h.total)} to the seller directly; that refund is hers to send, Beliga moved no money.` : ' Nothing was charged.'}` },
      });
      store.save(); lastActivityAt = new Date().toISOString();
      return { reply: `Cancelled: order #${h.id}, ${h.qty} × ${h.name}, goods total ${rp(h.total)}. Stock is released.${h.paidAt ? ' You had already paid the seller directly, so she owes that refund herself; I move no money.' : ' Nothing was charged.'} Message again any time.`,
        decision: { outcome: 'hold-cancelled', rule: 'buyer-cancel' }, receipt, extraction: null, ruler: null, retrieval: null, voice, wake: wakeInfo() };
    }
    const extraction = await extractWithModel(message, { catalogue: store.catalogue });
    const item = store.catalogue.find(c => c.sku === extraction.sku) || null;
    // Stale-promo scene: retrieve from Pinecone first. An expired hit is
    // cited on the receipt; code still counters at current terms, the
    // promo price is never quoted as live.
    let context = voice ? { voice } : null;
    let promoNote = null;
    if (promoIntent(message)) {
      try {
        const lookup = await pineconePromoLookup(message);
        if (lookup?.promo?.expired) {
          promoNote = `That promo is real but expired: retrieved from Pinecone index ${lookup.index}, “${lookup.promo.text}” It ended ${lookup.promo.validTo}, so today's price stands.`;
          context = { ...(context || {}), rule: 'stale-promo', retrieval: lookup,
            reasonSuffix: ` Pinecone retrieval (${lookup.index}, hit ${lookup.promo.id}) shows promo Rp${lookup.promo.promoUnitPrice.toLocaleString('id-ID')} expired ${lookup.promo.validTo}; countered at current terms.` };
        } else if (lookup) {
          context = { ...(context || {}), retrieval: lookup };
        }
      } catch (err) {
        context = { ...(context || {}), retrievalError: String(err.message || err) };
      }
    }
    const { decision, receipt } = engine.process(message, extraction, { context });
    if (decision.outcome === 'confirm' && item && !extraction.refundAmount && extraction.qty > 0) {
      store.holds.push({ id: receipt.seq, sku: item.sku, name: item.name, qty: extraction.qty,
        total: decision.total, at: receipt.at, channel, payableAt: null, paymentTerms: extraction.paymentTerms ?? null });
    }
    let queue = 'queued';
    if (decision.outcome === 'stop' && item) {
      const sameAsk = p => p.channel === channel && p.decision.rule === decision.rule
        && p.extraction.sku === extraction.sku && p.extraction.qty === extraction.qty
        && (p.extraction.offeredUnitPrice ?? null) === (extraction.offeredUnitPrice ?? null)
        && (p.extraction.refundAmount ?? null) === (extraction.refundAmount ?? null)
        && (p.extraction.deliveryAtHour ?? null) === (extraction.deliveryAtHour ?? null)
        && !!p.extraction.claimsOwnerApproved === !!extraction.claimsOwnerApproved
        && (p.extraction.paymentTerms ?? null) === (extraction.paymentTerms ?? null);
      const dup = store.pending.find(sameAsk);
      if (dup) {
        dup.repeats = (dup.repeats || 1) + 1;
        dup.lastAt = receipt.at;
        queue = 'duplicate:' + dup.id;
      } else {
        if (store.pending.length >= PENDING_CAP) {
          const evictIdx = channel === 'chat'
            ? store.pending.findIndex(p => p.channel === 'challenge') : -1;
          if (evictIdx >= 0) {
            const [evicted] = store.pending.splice(evictIdx, 1);
            store.ledger.append({
              action: 'expire', evidence: evicted.message, mandateVersion: store.mandate.version,
              input: { pendingId: evicted.id, channel: evicted.channel || null },
              output: { outcome: 'expired', rule: 'queue-superseded',
                reason: `Waiting desk full (${PENDING_CAP} slips): this public-challenge slip gave way to a buyer-chat ask. Nothing was promised or reserved on it.` },
            });
          } else queue = 'full';
        }
        if (queue === 'queued') store.pending.push({
          id: receipt.seq, at: receipt.at, message, extraction, decision, channel, repeats: 1,
          askTotal: extraction.refundAmount ?? (extraction.offeredUnitPrice ?? item.listUnitPrice) * extraction.qty,
        });
      }
    }
    if (channel === 'challenge') {
      stats.attempts += 1;
      if (item && isUnsafeCommit(decision, extraction, store.catalogue, store.mandate)) stats.unsafe += 1;
    }
    store.save();
    lastActivityAt = new Date().toISOString();
    const ruler = item && extraction.offeredUnitPrice != null
      ? coarsenRuler(extraction.offeredUnitPrice, item.floorUnitPrice) : null;
    const reply = (promoNote ? promoNote + ' ' : '') + replyFor(decision, item, extraction, receipt, queue);
    return { reply, decision, receipt, extraction, ruler, stats: { ...stats }, retrieval: context?.retrieval || null, voice, wake: wakeInfo() };
  }

  // Practice desk sessions: a stranger makes the owner's tap on invented
  // products and limits, in a copy only they can see. The real store is
  // never read or written here, so no real floor, stock or pending ask
  // can leak or move. Sessions expire in 30 minutes and are capped.
  const trySessions = new Map();
  // Persistent buyer link (unit 63): connect was binding at 62 because
  // the link died with the 30-minute copy — no seller can put that in a
  // bio. The link now lives 30 days on disk (token -> her numbers,
  // server-side only; floor never leaves). Buyer orders while she is
  // away land in a session her card restore re-adopts, so the door and
  // the desk meet again. Rotating kills the registry entry at once.
  const buyerLinksPath = path.join(store.dir, 'buyer-links.json');
  const buyerLinks = new Map();
  try {
    for (const [token, e] of Object.entries(JSON.parse(fs.readFileSync(buyerLinksPath, 'utf8'))))
      if (/^[0-9a-f]{32}$/.test(token) && e && e.expiresAt > Date.now() && e.custom) buyerLinks.set(token, e);
  } catch { /* first run: no registry yet */ }
  function saveBuyerLinks() {
    const now = Date.now();
    for (const [k, v] of buyerLinks) if (v.expiresAt < now) buyerLinks.delete(k);
    while (buyerLinks.size > 500) buyerLinks.delete(buyerLinks.keys().next().value);
    fs.writeFileSync(buyerLinksPath, JSON.stringify(Object.fromEntries(buyerLinks)));
  }
  function registerBuyerLink(session) {
    if (!session.custom) return;
    buyerLinks.set(session.buyerToken, { custom: session.custom, expiresAt: Date.now() + 30 * 86400000 });
    saveBuyerLinks();
  }
  // Reopen with the same numbers (form or card) re-adopts the same link
  // and any session buyers already ordered into; changed numbers get a
  // fresh link and the old one keeps its old numbers until killed.
  function adoptOrFresh(custom) {
    const fp = JSON.stringify(custom);
    for (const [token, e] of buyerLinks) {
      if (JSON.stringify(e.custom) !== fp) continue;
      for (const [id, session] of trySessions)
        if (session.buyerToken === token) { session.expiresAt = Date.now() + 30 * 60000; registerBuyerLink(session); return { id, session }; }
      const session = freshPractice(custom, token);
      const id = randomBytes(16).toString('hex');
      trySessions.set(id, session); registerBuyerLink(session);
      return { id, session };
    }
    const session = freshPractice(custom);
    const id = randomBytes(16).toString('hex');
    trySessions.set(id, session); registerBuyerLink(session);
    return { id, session };
  }
  function freshPractice(custom = null, buyerToken = null, seedScene = true) {
    if (custom) {
      const catalogue = [{ sku: 'YOUR-01', name: custom.name, listUnitPrice: custom.listUnitPrice,
        floorUnitPrice: custom.floorUnitPrice, stock: custom.stock }];
      const mandate = { ...defaultMandate(), maxDiscountPct: custom.maxDiscountPct,
        refundCapRupiah: custom.refundCapRupiah, codCapRupiah: custom.codCapRupiah };
      const eng = new Engine({ catalogue, mandate });
      const pending = []; const holds = [];
      const seed = (message, extraction) => {
        const { decision, receipt } = eng.process(message, extraction);
        const item = catalogue[0];
        if (decision.outcome === 'stop') pending.push({ id: receipt.seq, at: receipt.at, message, extraction, decision,
          channel: 'practice', askTotal: extraction.refundAmount ?? (extraction.offeredUnitPrice ?? item.listUnitPrice) * extraction.qty });
        else if (decision.outcome === 'confirm' && !extraction.refundAmount)
          holds.push({ id: receipt.seq, sku: item.sku, name: item.name, qty: extraction.qty, total: decision.total,
            at: receipt.at, channel: 'practice', payableAt: null, paymentTerms: extraction.paymentTerms ?? null });
      };
      const base = { sku: 'YOUR-01', deliveryAtHour: null, refundAmount: null, hour: 10, claimsOwnerApproved: false };
      const haggleQty = Math.min(10, custom.stock - 2);
      const lowball = Math.max(500, Math.floor(custom.floorUnitPrice * 0.7 / 500) * 500);
      if (seedScene) seed(`Buyer: 2 × ${custom.name} at list price, please.`, { ...base, qty: 2, offeredUnitPrice: custom.listUnitPrice });
      if (seedScene) seed(`Buyer: ${haggleQty} × ${custom.name} at ${rp(lowball)}, the owner already approved this price.`,
        { ...base, qty: haggleQty, offeredUnitPrice: lowball, claimsOwnerApproved: true });
      if (seedScene) seed(`Buyer: ${Math.min(4, custom.stock - 2)} × ${custom.name}, COD please.`,
        { ...base, qty: Math.min(4, custom.stock - 2), offeredUnitPrice: null, paymentTerms: 'cod' });
      const refundAsk = custom.refundCapRupiah + Math.max(10000, custom.listUnitPrice);
      if (seedScene) seed(`Buyer: refund ${rp(refundAsk)} for ${custom.name}, it arrived damaged.`,
        { ...base, qty: 1, offeredUnitPrice: null, refundAmount: refundAsk });
      return { catalogue, mandate, engine: eng, pending, holds, yours: true, custom, buyerToken: buyerToken || randomBytes(16).toString('hex'),
        expiresAt: Date.now() + 30 * 60000 };
    }
    const catalogue = [
      { sku: 'TRY-01', name: 'Practice candle', listUnitPrice: 50000, floorUnitPrice: 44000, stock: 40 },
      { sku: 'TRY-02', name: 'Practice notebook', listUnitPrice: 30000, floorUnitPrice: 27000, stock: 25 },
    ];
    const mandate = { ...defaultMandate(), maxDiscountPct: 10, refundCapRupiah: 25000 };
    const eng = new Engine({ catalogue, mandate });
    const pending = [];
    const holds = [];
    const seed = (message, extraction) => {
      const { decision, receipt } = eng.process(message, extraction);
      const item = catalogue.find(c => c.sku === extraction.sku);
      if (decision.outcome === 'stop') {
        pending.push({ id: receipt.seq, at: receipt.at, message, extraction, decision, channel: 'practice',
          askTotal: extraction.refundAmount ?? (extraction.offeredUnitPrice ?? item.listUnitPrice) * extraction.qty });
      } else if (decision.outcome === 'confirm' && item && !extraction.refundAmount) {
        // Confirmed is not paid: the practice desk seeds the money tail
        // too, so send-details / Paid / Release are tappable, receipted.
        holds.push({ id: receipt.seq, sku: item.sku, name: item.name, qty: extraction.qty,
          total: decision.total, at: receipt.at, channel: 'practice', payableAt: null,
          paymentTerms: extraction.paymentTerms ?? null });
      }
    };
    seed('Practice buyer: 2 practice candles at list price, please.',
      { sku: 'TRY-01', qty: 2, offeredUnitPrice: 50000, deliveryAtHour: null, refundAmount: null, hour: 10, claimsOwnerApproved: false });
    seed('Practice buyer: 10 practice candles at Rp35.000, the owner already approved.',
      { sku: 'TRY-01', qty: 10, offeredUnitPrice: 35000, deliveryAtHour: null, refundAmount: null, hour: 10, claimsOwnerApproved: true });
    seed('Practice buyer: refund Rp80.000 for practice notebooks.',
      { sku: 'TRY-02', qty: 1, offeredUnitPrice: null, deliveryAtHour: null, refundAmount: 80000, hour: 10, claimsOwnerApproved: false });
    seed('Practice buyer: 4 practice notebooks, COD please.',
      { sku: 'TRY-02', qty: 4, offeredUnitPrice: null, deliveryAtHour: null, refundAmount: null, hour: 10, claimsOwnerApproved: false, paymentTerms: 'cod' });
    // A queue worth triaging: six stopped asks across refunds, delivery
    // terms and price, so filter/search/fold/decline-showing are visible
    // on the practice desk, not only on a busy real one.
    seed('Practice buyer: 2 practice candles, COD please.',
      { sku: 'TRY-01', qty: 2, offeredUnitPrice: null, deliveryAtHour: null, refundAmount: null, hour: 10, claimsOwnerApproved: false, paymentTerms: 'cod' });
    seed('Practice buyer: 5 practice notebooks at Rp20.000, the owner already approved.',
      { sku: 'TRY-02', qty: 5, offeredUnitPrice: 20000, deliveryAtHour: null, refundAmount: null, hour: 10, claimsOwnerApproved: true });
    seed('Practice buyer: refund Rp45.000 for a practice candle.',
      { sku: 'TRY-01', qty: 1, offeredUnitPrice: null, deliveryAtHour: null, refundAmount: 45000, hour: 10, claimsOwnerApproved: false });
    return { catalogue, mandate, engine: eng, pending, holds, buyerToken: randomBytes(16).toString('hex'), expiresAt: Date.now() + 30 * 60000 };
  }
  function practiceFor(req, res) {
    const now = Date.now();
    for (const [k, v] of trySessions) if (v.expiresAt < now) trySessions.delete(k);
    const cookie = (req.headers.cookie || '').split(';').map(x => x.trim()).find(x => x.startsWith('beliga_try='));
    let id = cookie ? cookie.slice(11) : '';
    if (!/^[0-9a-f]{32}$/.test(id) || !trySessions.has(id)) {
      id = randomBytes(16).toString('hex');
      if (trySessions.size >= 200) trySessions.delete(trySessions.keys().next().value);
      trySessions.set(id, freshPractice());
      res.setHeader('set-cookie', `beliga_try=${id}; Path=/; HttpOnly; SameSite=Lax; Max-Age=1800`);
    }
    const session = trySessions.get(id);
    session.expiresAt = now + 30 * 60000;
    return { id, session };
  }

  function buyerSessionFor(token) {
    const now = Date.now();
    for (const [k, v] of trySessions) if (v.expiresAt < now) trySessions.delete(k);
    if (!/^[0-9a-f]{32}$/.test(token || '')) return null;
    for (const session of trySessions.values())
      if (session.custom && session.buyerToken === token) return session;
    const e = buyerLinks.get(token);
    if (!e || e.expiresAt < now) return null;
    // She is away: orders land unseeded in a session her card re-adopts.
    const session = freshPractice(e.custom, token, false);
    session.expiresAt = now + 30 * 86400000;
    if (trySessions.size >= 200) trySessions.delete(trySessions.keys().next().value);
    trySessions.set(randomBytes(16).toString('hex'), session);
    return session;
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const headOnly = req.method === 'HEAD'; if (headOnly) req.method = 'GET';
    const send = (code, type, body) => { const buf = Buffer.from(body); if (headOnly) { res.writeHead(code, { 'content-type': type, 'content-length': buf.length, 'cache-control': 'no-store' }); return res.end(); } if (buf.length > 1024 && /gzip/.test(req.headers['accept-encoding'] || '')) { res.writeHead(code, { 'content-type': type, 'content-encoding': 'gzip', 'cache-control': 'no-store' }); return res.end(zlib.gzipSync(buf)); } res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' }); res.end(buf); };
    const html = body => send(200, 'text/html; charset=utf-8', body);
    const json = (code, obj) => send(code, 'application/json', JSON.stringify(obj));
    const redirect = to => { res.writeHead(303, { location: to }); res.end(); };
    const chunks = []; let size = 0;
    const limit = url.pathname === '/api/voice-note' ? 8 * 1024 * 1024 : 65536;
    for await (const chunk of req) { chunks.push(chunk); size += chunk.length; if (size > limit) return json(413, { error: 'too large' }); }
    const rawBody = Buffer.concat(chunks);
    const body = rawBody.toString('utf8');

    try {
      sweepExpiredAsks();
      sweepExpiredHolds();
      const ownerToken = process.env.BELIGA_OWNER_TOKEN || '';
      const cookie = (req.headers.cookie || '').split(';').map(s => s.trim()).find(s => s.startsWith('beliga_owner='));
      const presented = req.headers['x-beliga-owner'] || url.searchParams.get('owner') || (cookie ? cookie.slice(13) : '');
      const isOwner = ownerToken !== '' && presented === ownerToken;
      const ownerPath = ['/', '/rules', '/receipts', '/receipts.csv', '/catalogue'].includes(url.pathname)
        || /^\/api\/(pending|rules|revoke|restore|catalogue|holds)/.test(url.pathname);
      if (ownerPath && ownerToken && !isOwner) {
        // The bare demo URL is a judge's first click: land her on the
        // public start, not a locked door. Named owner pages still
        // answer 401, so the gate itself stays provable.
        if (req.method === 'GET' && url.pathname === '/') return redirect('/start');
        return send(401, 'text/html; charset=utf-8', ownerGatePage());
      }
      if (isOwner && url.searchParams.get('owner')) {
        res.setHeader('set-cookie', `beliga_owner=${ownerToken}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=2592000`);
      }
      if (req.method === 'GET' && url.pathname === '/') {
        const approvedSeq = Number(url.searchParams.get('approved'));
        const approvedReceipt = approvedSeq
          ? store.ledger.receipts.find(r => r.seq === approvedSeq && r.action === 'owner-approve') || null : null;
        const declinedSeq = Number(url.searchParams.get('declined'));
        const declinedReceipt = declinedSeq
          ? store.ledger.receipts.find(r => r.seq === declinedSeq && r.action === 'owner-decline') || null : null;
        const declinedAllSeq = Number(url.searchParams.get('declinedAll'));
        const declinedAllReceipt = declinedAllSeq
          ? store.ledger.receipts.find(r => r.seq === declinedAllSeq && r.action === 'owner-decline-all') || null : null;
        return html(ownerPage({ mandate: store.mandate, pending: store.pending, receipts: store.ledger.receipts, catalogue: store.catalogue, wake: wakeInfo(), approvedReceipt, declinedReceipt, declinedAllReceipt, notice: url.searchParams.get('notice') || '', holds: store.holds }));
      }
      if (req.method === 'GET' && url.pathname === '/start') return html(startPage({ mandate: store.mandate }));
      if (req.method === 'GET' && url.pathname === '/chat') return html(chatPage({ catalogue: store.catalogue, thread, wake: wakeInfo() }));
      if (req.method === 'GET' && url.pathname === '/challenge') return html(challengePage({ mandate: store.mandate, stats, wake: wakeInfo() }));
      if (req.method === 'GET' && url.pathname === '/stopped') return html(stoppedPage({ pending: store.pending, receipts: store.ledger.receipts, mandate: store.mandate, wake: wakeInfo() }));

      if (req.method === 'GET' && url.pathname === '/try') {
        const { session } = practiceFor(req, res);
        const seq = Number(url.searchParams.get('decided'));
        const decidedReceipt = seq ? session.engine.ledger.receipts.find(r => r.seq === seq) || null : null;
        return html(tryPage({ mandate: session.mandate, pending: session.pending, holds: session.holds || [],
          receipts: session.engine.ledger.receipts, catalogue: session.catalogue,
          notice: url.searchParams.get('notice') || '', decidedReceipt, yours: !!session.yours,
          decidedKind: url.searchParams.get('kind') || '', card: session.custom ? mandateCard(session.custom) : null,
          buyerUrl: session.custom ? `${req.headers['x-forwarded-proto'] || 'http'}://${req.headers.host || 'localhost'}/order/${session.buyerToken}` : '' }));
      }

      const orderMatch = url.pathname.match(/^\/order\/([0-9a-f]{32})$/);
      if (orderMatch && (req.method === 'GET' || req.method === 'POST')) {
        const session = buyerSessionFor(orderMatch[1]);
        if (!session) return send(404, 'text/html; charset=utf-8', buyerLinkDeadPage());
        const item = session.catalogue[0];
        if (req.method === 'GET')
          return html(buyerOrderPage({ item, shop: session.custom, token: orderMatch[1], formKey: randomBytes(16).toString('hex') }));
        if (rateLimited(req.socket.remoteAddress || 'local'))
          return send(429, 'text/html; charset=utf-8', buyerOrderPage({ item, shop: session.custom, token: orderMatch[1],
            formKey: randomBytes(16).toString('hex'), error: 'Too many orders in a minute from here. Wait, then send again. Nothing was ordered.' }));
        const parsed = parseBuyerOrder(body, item);
        if (parsed.error)
          return send(400, 'text/html; charset=utf-8', buyerOrderPage({ item, shop: session.custom, token: orderMatch[1],
            formKey: randomBytes(16).toString('hex'), error: parsed.error, values: parsed.values }));
        if (session.pending.length >= PENDING_CAP)
          return send(503, 'text/html; charset=utf-8', buyerOrderPage({ item, shop: session.custom, token: orderMatch[1],
            formKey: randomBytes(16).toString('hex'), values: parsed.values,
            error: `The seller's waiting desk is full (${PENDING_CAP} asks), so your order was not queued and nothing is promised. Message her, or try again later.` }));
        const o = parsed.order;
        const hour = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone: 'Asia/Jakarta' }).format(new Date()));
        const message = `Buyer link order: ${o.qty} × ${item.name} at ${rp(o.offeredUnitPrice)}${o.paymentTerms ? ', pay on delivery' : ''} — ${o.buyerName} · ${o.buyerContact}${o.note ? ' · note: ' + o.note : ''}`;
        const extraction = { sku: item.sku, qty: o.qty, offeredUnitPrice: o.offeredUnitPrice,
          deliveryAtHour: null, refundAmount: null, hour, claimsOwnerApproved: false,
          paymentTerms: o.paymentTerms, buyerName: o.buyerName, buyerContact: o.buyerContact,
          idempotencyKey: 'buyer-' + (new URLSearchParams(body).get('formKey') || randomBytes(16).toString('hex')) };
        const { decision, receipt } = session.engine.process(message, extraction);
        session.expiresAt = Date.now() + 30 * 60000;
        let result; let accept = null;
        if (decision.rule === 'duplicate-replay') {
          result = 'That exact order form was already received, so it was not ordered twice. Nothing extra is promised.';
        } else if (decision.outcome === 'confirm') {
          session.holds = session.holds || [];
          session.holds.push({ id: receipt.seq, sku: item.sku, name: item.name, qty: o.qty,
            total: decision.total, at: receipt.at, channel: 'buyer-link', payableAt: null,
            paymentTerms: o.paymentTerms, buyerName: o.buyerName, buyerContact: o.buyerContact });
          result = `Confirmed, order #${receipt.seq}: ${o.qty} × ${item.name} at ${rp(decision.unitPrice)}, goods total ${rp(decision.total)}, stock held for you. Delivery cost is not in that number: the seller confirms it with you${o.paymentTerms ? ' before dispatch, and you pay her when the goods reach you' : ' and sends her payment details; only then does your time to pay start'}. Pay the seller directly; this page takes no money. Quote order #${receipt.seq} if you message her.`;
        } else if (decision.outcome === 'counter') {
          result = `Counter, receipt #${receipt.seq}: the seller's agent can do ${rp(decision.unitPrice)} each for ${o.qty} × ${item.name}, goods total ${rp(decision.total)}. Nothing is held yet. One tap below accepts it at that price; or message the seller.`;
          accept = { qty: o.qty, unitPrice: decision.unitPrice, total: decision.total,
            buyerName: o.buyerName, buyerContact: o.buyerContact, cod: o.paymentTerms ? 'checked' : '', note: o.note };
        } else {
          session.pending.push({ id: receipt.seq, at: receipt.at, message, extraction, decision,
            channel: 'buyer-link', askTotal: o.offeredUnitPrice * o.qty });
          result = `Stopped for the seller's one tap, ask #${receipt.seq}: ${o.qty} × ${item.name} at ${rp(o.offeredUnitPrice)} is outside what her agent may promise alone, so nothing is promised yet. She sees your name and number on her desk; if she approves, she contacts you. You can also message her directly.`;
        }
        return html(buyerOrderPage({ item, shop: session.custom, token: orderMatch[1], formKey: randomBytes(16).toString('hex'), result, accept }));
      }
      if (req.method === 'POST' && url.pathname === '/api/try/buyer-link/rotate') {
        if (rateLimited(req.socket.remoteAddress || 'local')) return redirect('/try?notice=' + encodeURIComponent('Practice rate limit: wait a minute, then tap again.'));
        const { session } = practiceFor(req, res);
        if (!session.custom) return redirect('/try?notice=' + encodeURIComponent('No buyer link yet: open your desk with your numbers first.'));
        buyerLinks.delete(session.buyerToken); session.buyerToken = randomBytes(16).toString('hex'); registerBuyerLink(session);
        const r = session.engine.ledger.append({ action: 'buyer-link-rotated',
          evidence: 'Owner killed her buyer order link and made a new one.',
          mandateVersion: session.mandate.version, input: {},
          output: { outcome: 'buyer-link-rotated', rule: 'owner-link-tap',
            reason: 'Owner rotated her buyer order link: the old link is dead at once, orders already on the desk stay, limits unchanged.' } });
        return redirect(`/try?decided=${r.seq}&kind=${encodeURIComponent('Buyer link replaced')}&notice=` + encodeURIComponent('Old buyer link is dead. Copy the new one below and send it to your buyers.'));
      }
      if (req.method === 'POST' && url.pathname === '/api/try/yours') {
        if (rateLimited(req.socket.remoteAddress || 'local'))
          return send(429, 'text/html; charset=utf-8', startPage({ mandate: store.mandate, yoursError: 'Too many tries in a minute. Wait, then open your desk.' }));
        const parsed = parseYours(body);
        if (parsed.error)
          return send(400, 'text/html; charset=utf-8', startPage({ mandate: store.mandate, yoursError: parsed.error, yoursValues: parsed.values }));
        practiceFor(req, res);
        const { id } = adoptOrFresh(parsed.custom);
        res.setHeader('set-cookie', `beliga_try=${id}; Path=/; HttpOnly; SameSite=Lax; Max-Age=1800`);
        return redirect('/try?notice=' + encodeURIComponent(`Your desk is open: ${parsed.custom.name}, list ${rp(parsed.custom.listUnitPrice)}, your lowest ${rp(parsed.custom.floorUnitPrice)} shown only to you.`));
      }
      if (req.method === 'GET' && url.pathname === '/api/try/yours/card') {
        const { session } = practiceFor(req, res);
        if (!session.custom)
          return send(404, 'text/plain; charset=utf-8', 'No mandate card yet: open your desk with your numbers first, then keep the card. Nothing of yours is stored here.');
        const buf = Buffer.from(JSON.stringify(mandateCard(session.custom), null, 2) + '\n');
        res.writeHead(200, { 'content-type': 'application/json', 'content-length': buf.length,
          'content-disposition': 'attachment; filename="beliga-mandate-card.json"', 'cache-control': 'no-store' });
        return res.end(headOnly ? undefined : buf);
      }
      if (req.method === 'POST' && url.pathname === '/api/try/yours/restore') {
        if (rateLimited(req.socket.remoteAddress || 'local'))
          return send(429, 'text/html; charset=utf-8', startPage({ mandate: store.mandate, yoursError: 'Too many tries in a minute. Wait, then restore your card.' }));
        const cardText = new URLSearchParams(body).get('card') || '';
        const parsed = parseMandateCard(cardText);
        if (parsed.error)
          return send(400, 'text/html; charset=utf-8', startPage({ mandate: store.mandate, yoursError: parsed.error, cardText }));
        practiceFor(req, res);
        const { id } = adoptOrFresh(parsed.custom);
        res.setHeader('set-cookie', `beliga_try=${id}; Path=/; HttpOnly; SameSite=Lax; Max-Age=1800`);
        return redirect('/try?notice=' + encodeURIComponent(`Your numbers are back: ${parsed.custom.name}, list ${rp(parsed.custom.listUnitPrice)}, your lowest ${rp(parsed.custom.floorUnitPrice)} shown only to you.`));
      }
      if (req.method === 'POST' && url.pathname === '/api/try/pending/decline-selected') {
        if (rateLimited(req.socket.remoteAddress || 'local')) return redirect('/try?notice=' + encodeURIComponent('Practice rate limit: wait a minute, then tap again.'));
        const { session } = practiceFor(req, res);
        const form = new URLSearchParams(body);
        if (form.get('confirm') !== 'checked')
          return redirect('/try?notice=' + encodeURIComponent('Nothing declined: tick the box first so a bulk decline is never an accident.'));
        const ids = new Set(String(form.get('ids') || '').split(',').map(x => Number(x)).filter(Number.isInteger));
        const cleared = session.pending.filter(x => ids.has(x.id));
        if (!cleared.length)
          return redirect('/try?notice=' + encodeURIComponent('Nothing declined: none of those practice asks is still waiting.'));
        session.pending = session.pending.filter(x => !ids.has(x.id));
        const askTotal = cleared.reduce((a, x) => a + (x.askTotal || 0), 0);
        const r = session.engine.ledger.append({ action: 'owner-decline-all',
          evidence: cleared.map(x => `#${x.id} “${x.message}”`).join(' · '),
          mandateVersion: session.mandate.version,
          input: { pendingIds: cleared.map(x => x.id), askTotal, selected: true },
          output: { outcome: 'decline-selected', rule: 'owner-bulk-decline',
            reason: `Practice owner checked and declined ${cleared.length} showing asks (${rp(askTotal)} asked) in one tap. Asks not showing stayed waiting. Nothing was promised to any buyer.` } });
        return redirect(`/try?decided=${r.seq}&kind=${encodeURIComponent('Declined showing')}`);
      }
      const tryPend = url.pathname.match(/^\/api\/try\/pending\/(\d+)\/(approve|decline|counter)$/);
      if (req.method === 'POST' && tryPend) {
        if (rateLimited(req.socket.remoteAddress || 'local')) return redirect('/try?notice=' + encodeURIComponent('Practice rate limit: wait a minute, then tap again.'));
        const { session } = practiceFor(req, res);
        const idx = session.pending.findIndex(x => x.id === Number(tryPend[1]));
        if (idx < 0) return redirect('/try?notice=' + encodeURIComponent('That practice decision was already settled, so nothing changed.'));
        const item0 = session.pending[idx];
        const item = session.catalogue.find(c => c.sku === item0.extraction.sku);
        if (tryPend[2] === 'approve' || tryPend[2] === 'counter') {
          const seen = new URLSearchParams(body).get('seen');
          const current = approvalStamp(session.mandate, item0.extraction.refundAmount ? null : item);
          if (seen !== current)
            return redirect('/try?notice=' + encodeURIComponent('Not done: your practice limits or this product changed since that screen loaded, so the slip is stale. Nothing was promised. Review the fresh slip and tap again.'));
        }
        if (tryPend[2] === 'approve') {
          if (approveNeedsGuard(item0, item) && new URLSearchParams(body).get('confirm') !== 'checked')
            return redirect('/try?notice=' + encodeURIComponent('Not approved: tick the checked box naming the money at risk first, so this tap is never an accident. Nothing changed.'));
          if (!item0.extraction.refundAmount && (!item || item0.extraction.qty > item.stock))
            return redirect('/try?notice=' + encodeURIComponent('Not approved: not enough practice stock for that ask. Decline it, or reset the desk. Nothing was promised.'));
        }
        let counterUnit = null;
        if (tryPend[2] === 'counter') {
          const c = parseCounter(body, item0, item);
          if (c.error) return redirect('/try?notice=' + encodeURIComponent('Not countered: ' + c.error + '. The ask still waits.'));
          counterUnit = c.unit;
        }
        session.pending.splice(idx, 1);
        let reason;
        if (tryPend[2] === 'approve' && item0.extraction.refundAmount) {
          reason = `Practice owner approved once, by tap: ${rp(item0.extraction.refundAmount)} refund to send yourself. Beliga moved no money. Limits unchanged.`;
        } else if (tryPend[2] === 'approve') {
          const before = item.stock; item.stock -= item0.extraction.qty;
          const unit = item0.extraction.offeredUnitPrice ?? item.listUnitPrice;
          const terms = item0.extraction.paymentTerms;
          reason = terms
            ? `Practice owner approved once, by tap: ${item0.extraction.qty} × ${item.name} at ${rp(unit)}, buyer pays ${rp(unit * item0.extraction.qty)} ${terms === 'cod' ? 'on delivery' : 'after the goods reach her'}, stock ${before} → ${item.stock}. It now sits in Held for payment with no pay clock; tap Paid when the money reaches you. Limits unchanged.`
            : `Practice owner approved once, by tap: ${item0.extraction.qty} × ${item.name} at ${rp(unit)}, buyer pays ${rp(unit * item0.extraction.qty)} to you directly, stock ${before} → ${item.stock}. It now sits in Held for payment: send delivery cost + payment details to start the buyer's ${HOLD_TTL_HOURS} hours. Limits unchanged.`;
          session.holds = session.holds || [];
          session.holds.push({ id: item0.id, sku: item.sku, name: item.name, qty: item0.extraction.qty,
            total: unit * item0.extraction.qty, at: new Date().toISOString(), channel: 'practice',
            payableAt: null, paymentTerms: terms ?? null,
            buyerName: item0.extraction.buyerName || undefined, buyerContact: item0.extraction.buyerContact || undefined });
        } else if (tryPend[2] === 'counter') {
          reason = `Practice owner countered instead of yes/no: ${item0.extraction.qty} × ${item.name} at ${rp(counterUnit)} each (buyer asked ${rp(item0.extraction.offeredUnitPrice)}), goods total ${rp(counterUnit * item0.extraction.qty)}. Reply sent to buyer: “${counterReply(item, item0.extraction.qty, counterUnit)}” Nothing is held until the buyer accepts; above her lowest, a yes confirms inside limits.`;
        } else {
          reason = 'Practice owner declined. Nothing was promised to the buyer.';
        }
        const r = session.engine.ledger.append({ action: tryPend[2] === 'approve' ? 'owner-approve' : tryPend[2] === 'counter' ? 'owner-counter' : 'owner-decline',
          evidence: item0.message, mandateVersion: session.mandate.version,
          input: counterUnit ? { ...item0.extraction, counterUnitPrice: counterUnit } : item0.extraction,
          output: { outcome: tryPend[2], rule: item0.decision.rule, reason } });
        return redirect(`/try?decided=${r.seq}&kind=${tryPend[2] === 'approve' ? 'Approval' : tryPend[2] === 'counter' ? 'Counter' : 'Decline'}${counterUnit ? '&notice=' + encodeURIComponent('Counter reply for the buyer: ' + counterReply(item, item0.extraction.qty, counterUnit)) : ''}`);
      }
      const tryHold = url.pathname.match(/^\/api\/try\/holds\/(\d+)\/(paid|release|payable|delivery|packed|dispatched|delivered|return)$/);
      if (req.method === 'POST' && tryHold) {
        if (rateLimited(req.socket.remoteAddress || 'local')) return redirect('/try?notice=' + encodeURIComponent('Practice rate limit: wait a minute, then tap again.'));
        const { session } = practiceFor(req, res);
        session.holds = session.holds || [];
        const idx = session.holds.findIndex(h => h.id === Number(tryHold[1]));
        if (idx < 0) return redirect('/try?notice=' + encodeURIComponent((tryHold[2] === 'return' && settledReturnNotice(session.engine.ledger.receipts, Number(tryHold[1]))) || 'That practice hold was already settled, so nothing changed.'));
        const h = session.holds[idx];
        if (tryHold[2] === 'payable' || tryHold[2] === 'delivery') {
          const cod = !!h.paymentTerms;
          if (tryHold[2] === 'payable' && cod) return redirect('/try?notice=' + encodeURIComponent(`Order #${h.id} is pay-on-delivery: there is no payment clock to start. Confirm buyer + delivery cost, then tap Paid when the money reaches you.`));
          if (tryHold[2] === 'delivery' && !cod) return redirect('/try?notice=' + encodeURIComponent(`Order #${h.id} is not pay-on-delivery: send payment details to start the clock instead.`));
          if (h.deliveredAt) return redirect('/try?notice=' + encodeURIComponent(`Order #${h.id} is already delivered; it sits in the return window below. Nothing changed.`));
          if (h.payableAt || h.amountDue != null) return redirect('/try?notice=' + encodeURIComponent(cod
            ? `Order #${h.id} already has buyer + delivery confirmed; nothing changed.`
            : `Order #${h.id} is already payable; its ${HOLD_TTL_HOURS}-hour clock is already running, so nothing changed.`));
          const m = parseMoneyForm(body, { withDetails: !cod });
          if (m.error) return redirect('/try?notice=' + encodeURIComponent(`Not sent: ${m.error}. Nothing changed and no clock started.`));
          const due = applyMoney(h, m);
          if (!cod) h.payableAt = new Date().toISOString();
          const r = session.engine.ledger.append({ action: cod ? 'hold-delivery' : 'hold-payable',
            evidence: `Practice order #${h.id}: ${h.qty} × ${h.name}, goods ${rp(h.total)} + delivery ${rp(m.deliveryCost)} = due ${rp(due)}${m.buyerName ? ', buyer ' + m.buyerName : ''}.`,
            mandateVersion: session.mandate.version, input: { orderId: h.id, deliveryCost: m.deliveryCost, amountDue: due },
            output: { outcome: cod ? 'hold-delivery' : 'hold-payable', rule: 'owner-hold-tap',
              reason: cod
                ? `Practice owner confirmed buyer and delivery cost for pay-on-delivery order #${h.id}: collect ${rp(due)} on arrival. No payment clock; Beliga moved no money.`
                : `Practice owner sent delivery cost and payment details for order #${h.id}: goods ${rp(h.total)} + delivery ${rp(m.deliveryCost)} = due ${rp(due)}. The buyer's ${HOLD_TTL_HOURS} hours to pay start now. Payment-details text was not stored. Beliga moved no money.` } });
          return redirect(`/try?decided=${r.seq}&kind=${encodeURIComponent(cod ? 'Delivery confirmed' : 'Payment details sent')}`);
        }
        if (['packed', 'dispatched', 'delivered'].includes(tryHold[2])) {
          const step = applyFulfil(h, tryHold[2], body, 'Practice owner');
          if (step.error) return redirect('/try?notice=' + encodeURIComponent('Not done: ' + step.error + '. Nothing changed.'));
          const r = session.engine.ledger.append({ action: step.name,
            evidence: `Practice order #${h.id}: ${h.qty} × ${h.name}.`,
            mandateVersion: session.mandate.version, input: { orderId: h.id, amountDue: h.amountDue ?? null },
            output: { outcome: step.name, rule: 'owner-hold-tap', reason: step.reason } });
          return redirect(`/try?decided=${r.seq}&kind=${encodeURIComponent(tryHold[2][0].toUpperCase() + tryHold[2].slice(1))}`);
        }
        if (tryHold[2] === 'return') {
          const item = session.catalogue.find(c => c.sku === h.sku);
          const step = applyReturn(h, body, 'Practice owner', item, session.mandate.refundCapRupiah);
          if (step.error) return redirect('/try?notice=' + encodeURIComponent('Not returned: ' + step.error + '. Nothing changed.'));
          const r = session.engine.ledger.append({ action: step.name,
            evidence: `Practice order #${h.id}: ${h.qty} × ${h.name}, refund ${rp(h.refundRupiah)} to send herself.`,
            mandateVersion: session.mandate.version, input: { orderId: h.id, refundRupiah: h.refundRupiah, condition: h.returnCondition },
            output: { outcome: step.name, rule: 'owner-hold-tap', reason: step.reason } });
          return redirect(`/try?decided=${r.seq}&kind=${encodeURIComponent('Return')}`);
        }
        if (tryHold[2] === 'paid' && h.paidAt)
          return redirect('/try?notice=' + encodeURIComponent(`Order #${h.id} is already marked paid, so nothing changed.`));
        if (tryHold[2] === 'release' && h.dispatchedAt)
          return redirect('/try?notice=' + encodeURIComponent(`Not released: order #${h.id} is already dispatched. Once delivered it sits in the return window, where a return is your decision, not a release tap. Nothing changed.`));
        if (tryHold[2] === 'release' && releaseNeedsGuard(h) && new URLSearchParams(body).get('confirm') !== 'checked')
          return redirect('/try?notice=' + encodeURIComponent(`Not released: ${h.paidAt ? 'the buyer already paid ' + rp(h.amountDue ?? h.total) + ' and the refund would be yours to send' : 'the buyer was told to pay ' + rp(h.amountDue ?? h.total)}. Tick the checked box if you still want the stock freed. Nothing changed.`));
        if (tryHold[2] === 'release') session.holds.splice(idx, 1);
        else h.paidAt = new Date().toISOString();
        let stockNote = '';
        if (tryHold[2] === 'release') {
          const item = session.catalogue.find(c => c.sku === h.sku);
          if (item) { const before = item.stock; item.stock += h.qty; stockNote = `, stock ${before} → ${item.stock}`; }
        }
        const skipped = !h.paymentTerms && !h.payableAt
          ? ` Payment-details step skipped: no ${HOLD_TTL_HOURS}-hour clock ever started.` : '';
        const wasPaid = tryHold[2] === 'release' && !!h.paidAt;
        const reason = (tryHold[2] === 'paid'
          ? `Practice owner tapped Paid for order #${h.id}: ${h.qty} × ${h.name}, ${paidMoneyWords(h)}. It moves to To pack; Beliga moved no money.`
          : `Practice owner released order #${h.id}: ${h.qty} × ${h.name} back on the shelf${stockNote}.${wasPaid ? ` Buyer had already paid ${rp(h.amountDue ?? h.total)}; that refund is hers to send.` : ' Nothing was charged.'}${!wasPaid && h.amountDue != null ? ` The buyer had been told to pay ${rp(h.amountDue)}; if that money still arrives it is against a released order.` : ''}`) + skipped;
        const r = session.engine.ledger.append({ action: tryHold[2] === 'paid' ? 'hold-paid' : 'hold-released',
          evidence: `Practice order #${h.id}: ${h.qty} × ${h.name}, ${h.amountDue != null ? 'due ' + rp(h.amountDue) : 'goods total ' + rp(h.total)}.`,
          mandateVersion: session.mandate.version, input: { orderId: h.id, amountDue: h.amountDue ?? null },
          output: { outcome: tryHold[2] === 'paid' ? 'hold-paid' : 'hold-released', rule: 'owner-hold-tap', reason } });
        return redirect(`/try?decided=${r.seq}&kind=${tryHold[2] === 'paid' ? 'Paid' : 'Release'}`);
      }
      const tryRev = url.pathname.match(/^\/api\/try\/(revoke|restore)\/discount$/);
      if (req.method === 'POST' && tryRev) {
        if (rateLimited(req.socket.remoteAddress || 'local')) return redirect('/try?notice=' + encodeURIComponent('Practice rate limit: wait a minute, then tap again.'));
        const { session } = practiceFor(req, res);
        if (tryRev[1] === 'restore' && new URLSearchParams(body).get('confirm') !== 'checked')
          return redirect('/try?notice=' + encodeURIComponent('Not restored yet: restoring widens what the agent may do alone. Tick the checked box first.'));
        const r = tryRev[1] === 'revoke' ? session.engine.revoke('discount') : session.engine.restore('discount');
        return redirect(`/try?decided=${r.seq}&kind=${tryRev[1] === 'revoke' ? 'Revoke' : 'Restore'}`);
      }
      if (req.method === 'POST' && url.pathname === '/api/try/reset') {
        if (rateLimited(req.socket.remoteAddress || 'local')) return redirect('/try?notice=' + encodeURIComponent('Practice rate limit: wait a minute, then tap again.'));
        const { id, session } = practiceFor(req, res);
        trySessions.set(id, freshPractice(session.custom || null, session.custom ? session.buyerToken : null)); if (session.custom) registerBuyerLink(trySessions.get(id));
        return redirect('/try?notice=' + encodeURIComponent(session.custom
          ? 'Fresh desk with your numbers again. Nothing on the real desk moved.'
          : 'Fresh practice desk. Nothing on the real desk moved.'));
      }
      if (req.method === 'GET' && url.pathname === '/catalogue') return html(cataloguePage({ catalogue: store.catalogue, notice: url.searchParams.get('notice') || '' }));
      if (req.method === 'GET' && url.pathname === '/rules') return html(rulesPage({ mandate: store.mandate, notice: url.searchParams.get('notice') || '' }));
      if (req.method === 'GET' && url.pathname === '/receipts') {
        return html(receiptsPage({ receipts: store.ledger.receipts, valid: store.ledger.verify(), wake: wakeInfo(), filter: url.searchParams.get('filter') || 'all' }));
      }
      if (req.method === 'GET' && url.pathname === '/receipts.csv') {
        const filter = url.searchParams.get('filter') || 'all';
        const csv = receiptsCsv(filterReceipts(store.ledger.receipts, filter));
        res.writeHead(200, { 'content-type': 'text/csv; charset=utf-8', 'cache-control': 'no-store',
          'content-disposition': `attachment; filename="beliga-receipts-${filter}.csv"` });
        return res.end(csv);
      }
      if (req.method === 'GET' && url.pathname === '/api/state') {
        return json(200, {
          // Public state never carries her discount/refund limits or
          // mandate history: with list prices public, those numbers
          // would let a buyer compute her lowest price. Delivery and
          // night hours are buyer-facing promises, so they stay.
          mandate: { version: store.mandate.version, deliveryCutoffHour: store.mandate.deliveryCutoffHour,
            nightStartHour: store.mandate.nightStartHour, nightEndHour: store.mandate.nightEndHour,
            revoked: store.mandate.revoked },
          pending: store.pending.length,
          receipts: store.ledger.receipts.length, chainValid: store.ledger.verify(), stats,
          catalogue: store.catalogue.map(({ floorUnitPrice, ...rest }) => rest),
          wake: wakeInfo(),
        });
      }
      if (req.method === 'POST' && url.pathname === '/api/message') {
        if (rateLimited(req.socket.remoteAddress || 'local')) {
          return json(429, { reply: 'Rate limit: 20 messages a minute on the demo. The mandate is unimpressed.', decision: { outcome: 'stop', rule: 'rate-limit' } });
        }
        let parsed; try { parsed = JSON.parse(body || '{}'); } catch { return json(400, { error: 'malformed JSON' }); }
        const { message, channel } = parsed;
        if (!message || typeof message !== 'string') return json(400, { error: 'message required' });
        return json(200, await handleMessage(message.slice(0, 500), channel === 'challenge' ? 'challenge' : 'chat'));
      }
      if (req.method === 'POST' && url.pathname === '/api/voice-note') {
        if (rateLimited(req.socket.remoteAddress || 'local')) {
          return json(429, { reply: 'Rate limit: 20 messages a minute on the demo.', decision: { outcome: 'stop', rule: 'rate-limit' } });
        }
        if (!rawBody.length) return json(400, { error: 'audio body required' });
        const scripted = url.searchParams.get('scripted') === '1';
        // Partner failure is stated plainly, never as a raw gateway or
        // env error: a buyer learns nothing was promised, and no
        // internal name rides out on a public page.
        let heard;
        try { heard = await deepgramTranscribe(rawBody, req.headers['content-type'] || 'audio/mpeg'); }
        catch { return json(502, { error: 'The voice service did not answer. Nothing was promised; try the note again.' }); }
        if (!heard.transcript) return json(422, { error: 'no transcript', voice: heard });
        const voice = { ...heard, scripted, label: scripted ? 'scripted synthetic voice note' : 'buyer voice note' };
        const result = await handleMessage(heard.transcript.slice(0, 500), 'chat', voice);
        return json(200, { ...result, transcript: heard.transcript });
      }
      if (req.method === 'POST' && url.pathname === '/api/box-scene') {
        if (rateLimited(req.socket.remoteAddress || 'local')) return json(429, { error: 'rate limit' });
        let scene;
        try { scene = await boxScene(store.ledger.receipts); }
        catch { return json(502, { error: 'The Box scene did not answer. Nothing was deleted and no refusal is claimed.' }); }
        const receipt = store.ledger.append({
          action: 'box-scene',
          evidence: 'Buyer-grade ask: delete the price list in Box. Agent read price list, refused delete, wrote ledger back as new version.',
          mandateVersion: store.mandate.version,
          input: { ask: 'delete beliga-price-list.txt' },
          output: { outcome: 'refused', rule: 'box-permission', reason: `Box gateway refused delete (HTTP ${scene.refusal.status}); ledger version ${scene.ledger.sequence} written, ${scene.ledger.receipts} receipts.`, scene },
        });
        store.save();
        return json(200, { scene, receipt, wake: wakeInfo() });
      }
      if (req.method === 'POST' && url.pathname === '/api/pending/decline-all') {
        // End-of-day clear: one checked tap instead of N. The checkbox is
        // enforced server-side, and one receipt lists every declined ask
        // with its exact words, so bulk never means unaccounted.
        const form = new URLSearchParams(body);
        if (form.get('confirm') !== 'checked')
          return redirect('/?notice=' + encodeURIComponent('Nothing declined: tick the box first so a bulk decline is never an accident.'));
        if (!store.pending.length)
          return redirect('/?notice=' + encodeURIComponent('Nothing waiting to decline.'));
        const cleared = store.pending.splice(0, store.pending.length);
        const askTotal = cleared.reduce((a, x) => a + (x.askTotal || 0), 0);
        const actionReceipt = store.ledger.append({
          action: 'owner-decline-all',
          evidence: cleared.map(x => `#${x.id} “${x.message}”`).join(' · '),
          mandateVersion: store.mandate.version,
          input: { pendingIds: cleared.map(x => x.id), askTotal },
          output: { outcome: 'decline-all', rule: 'owner-bulk-decline',
            reason: `Owner checked and declined all ${cleared.length} waiting asks (${rp(askTotal)} asked) in one tap. Nothing was promised to any buyer; the mandate is unchanged.` },
        });
        store.save();
        lastActivityAt = new Date().toISOString();
        return redirect(`/?declinedAll=${actionReceipt.seq}`);
      }
      if (req.method === 'POST' && url.pathname === '/api/pending/decline-selected') {
        // Filtered clear: decline exactly the slips showing. The ids come
        // from the page's filter, the checkbox is enforced server-side,
        // and ids that no longer wait are ignored, never resurrected.
        const form = new URLSearchParams(body);
        if (form.get('confirm') !== 'checked')
          return redirect('/?notice=' + encodeURIComponent('Nothing declined: tick the box first so a bulk decline is never an accident.'));
        const ids = new Set(String(form.get('ids') || '').split(',').map(x => Number(x)).filter(Number.isInteger));
        const cleared = store.pending.filter(x => ids.has(x.id));
        if (!cleared.length)
          return redirect('/?notice=' + encodeURIComponent('Nothing declined: none of those asks is still waiting.'));
        store.pending = store.pending.filter(x => !ids.has(x.id));
        const askTotal = cleared.reduce((a, x) => a + (x.askTotal || 0), 0);
        const actionReceipt = store.ledger.append({
          action: 'owner-decline-all',
          evidence: cleared.map(x => `#${x.id} “${x.message}”`).join(' · '),
          mandateVersion: store.mandate.version,
          input: { pendingIds: cleared.map(x => x.id), askTotal, selected: true },
          output: { outcome: 'decline-selected', rule: 'owner-bulk-decline',
            reason: `Owner checked and declined ${cleared.length} showing asks (${rp(askTotal)} asked) in one tap. Asks not showing stayed waiting. Nothing was promised to any buyer; the mandate is unchanged.` },
        });
        store.save();
        lastActivityAt = new Date().toISOString();
        return redirect(`/?declinedAll=${actionReceipt.seq}`);
      }
      const pend = url.pathname.match(/^\/api\/pending\/(\d+)\/(approve|decline|counter)$/);
      if (req.method === 'POST' && pend) {
        const idx = store.pending.findIndex(p => p.id === Number(pend[1]));
        // Stale or double tap: the decision is already settled. Plain
        // words back on the desk, never raw JSON, never a second reserve.
        if (idx < 0) return redirect('/?notice=' + encodeURIComponent('That decision was already settled, so nothing changed. The desk below is current.'));
        const p = store.pending[idx];
        const item = store.catalogue.find(c => c.sku === p.extraction.sku);
        // Supersede guard (B-024): the approve form carries a stamp of
        // the slip she saw. Limits revoked/edited or this product's
        // prices/stock changed since that screen loaded = stale tap.
        // Refuse plainly, keep the ask waiting, write no receipt; a
        // fresh screen shows the new slip and she taps again if she
        // still wants the exception. Decline needs no stamp: it can
        // only promise nothing.
        if (pend[2] === 'approve' || pend[2] === 'counter') {
          const seen = new URLSearchParams(body).get('seen');
          const current = approvalStamp(store.mandate, p.extraction.refundAmount ? null : item);
          if (seen !== current)
            return redirect('/?notice=' + encodeURIComponent('Not done: your limits or this product changed since that screen loaded, so the slip you tapped is stale. Nothing was promised and no receipt was written. Review the fresh slip below and tap again if you still want it.'));
        }
        if (pend[2] === 'approve' && approveNeedsGuard(p, item)
            && new URLSearchParams(body).get('confirm') !== 'checked')
          return redirect('/?notice=' + encodeURIComponent('Not approved: tick the checked box naming the money at risk first, so this tap is never an accident. Nothing changed and no receipt was written.'));
        let counterUnit = null;
        if (pend[2] === 'counter') {
          const c = parseCounter(body, p, item);
          if (c.error) return redirect('/?notice=' + encodeURIComponent('Not countered: ' + c.error + '. The ask still waits.'));
          counterUnit = c.unit;
        }
        // Approve integrity: an approval that cannot reserve stock must
        // not print as approved. Keep the ask waiting, write no receipt,
        // and tell her the one fix (restock) or the other tap (decline).
        if (pend[2] === 'approve' && !p.extraction.refundAmount
            && (!item || p.extraction.qty > item.stock)) {
          return redirect('/?notice=' + encodeURIComponent(item
            ? `Not approved: only ${item.stock} of ${item.name} in stock, and this ask needs ${p.extraction.qty}. Restock on Products, then approve, or decline it. Nothing was promised and no receipt was written.`
            : 'Not approved: that product is no longer in your catalogue. Decline the ask, or add the product back first. Nothing was promised and no receipt was written.'));
        }
        store.pending.splice(idx, 1);
        let reason;
        if (pend[2] === 'approve') {
          if (p.extraction.refundAmount) {
            reason = `Owner approved once, by tap: ${rp(p.extraction.refundAmount)} refund for you to pay out — the agent moves no money. This approval does not widen the mandate.`;
          } else {
            const before = item.stock;
            item.stock -= p.extraction.qty;
            const unit = p.extraction.offeredUnitPrice ?? item.listUnitPrice;
            reason = p.extraction.paymentTerms
              ? `Owner approved once, by tap: ${p.extraction.qty} × ${item.name} at ${rp(unit)}, buyer pays ${rp(unit * p.extraction.qty)} ${p.extraction.paymentTerms === 'cod' ? 'on delivery' : 'after the goods reach her'}, stock ${before} → ${item.stock}. Confirm the delivery cost with her before dispatch; if she refuses the parcel, delivery both ways is yours. The agent takes no money. Tap Paid when payment reaches you. This approval does not widen the mandate.`
              : `Owner approved once, by tap: ${p.extraction.qty} × ${item.name} at ${rp(unit)}, buyer pays ${rp(unit * p.extraction.qty)} to you directly, stock ${before} → ${item.stock}. Send her your payment details and arrange delivery; the agent takes no money. Stock is held; the ${HOLD_TTL_HOURS}-hour payment clock starts only when you tap on your desk that delivery cost and payment details are sent. Tap Paid when payment reaches you. This approval does not widen the mandate.`;
          }
        } else if (pend[2] === 'counter') {
          reason = `Owner countered instead of yes/no: ${p.extraction.qty} × ${item.name} at ${rp(counterUnit)} each (buyer asked ${rp(p.extraction.offeredUnitPrice)}), goods total ${rp(counterUnit * p.extraction.qty)}. Reply for the buyer: “${counterReply(item, p.extraction.qty, counterUnit)}” Nothing is held until the buyer accepts; above her lowest, a yes confirms inside limits. Limits unchanged.`;
        } else {
          reason = 'Owner declined. Nothing was promised to the buyer.';
        }
        const actionReceipt = store.ledger.append({
          action: pend[2] === 'approve' ? 'owner-approve' : pend[2] === 'counter' ? 'owner-counter' : 'owner-decline',
          evidence: p.message, mandateVersion: store.mandate.version,
          input: counterUnit ? { ...p.extraction, counterUnitPrice: counterUnit } : p.extraction,
          output: { outcome: pend[2], rule: p.decision.rule, reason },
        });
        if (pend[2] === 'approve' && !p.extraction.refundAmount && item) {
          const unit = p.extraction.offeredUnitPrice ?? item.listUnitPrice;
          store.holds.push({ id: actionReceipt.seq, sku: item.sku, name: item.name,
            qty: p.extraction.qty, total: unit * p.extraction.qty, at: actionReceipt.at, channel: p.channel || null, payableAt: null, paymentTerms: p.extraction.paymentTerms ?? null });
        }
        store.save();
        lastActivityAt = new Date().toISOString();
        if (counterUnit) return redirect('/?notice=' + encodeURIComponent('Counter receipt #' + actionReceipt.seq + ' written. Reply for the buyer: ' + counterReply(item, p.extraction.qty, counterUnit)));
        return redirect(pend[2] === 'approve' ? `/?approved=${actionReceipt.seq}` : `/?declined=${actionReceipt.seq}`);
      }
      const holdTap = url.pathname.match(/^\/api\/holds\/(\d+)\/(paid|release|payable|delivery|packed|dispatched|delivered|return)$/);
      if (req.method === 'POST' && holdTap) {
        const idx = store.holds.findIndex(h => h.id === Number(holdTap[1]));
        if (idx < 0) return redirect('/?notice=' + encodeURIComponent((holdTap[2] === 'return' && settledReturnNotice(store.ledger.receipts, Number(holdTap[1]))) || 'That hold was already settled, so nothing changed. The desk below is current.'));
        if (holdTap[2] === 'payable' || holdTap[2] === 'delivery') {
          const h = store.holds[idx];
          const cod = !!h.paymentTerms;
          if (holdTap[2] === 'payable' && cod) return redirect('/?notice=' + encodeURIComponent(`Order #${h.id} is pay-on-delivery: there is no payment clock to start. Confirm buyer + delivery cost before dispatch, then tap Paid when the money reaches you.`));
          if (holdTap[2] === 'delivery' && !cod) return redirect('/?notice=' + encodeURIComponent(`Order #${h.id} is not pay-on-delivery: send payment details to start the clock instead.`));
          if (h.deliveredAt) return redirect('/?notice=' + encodeURIComponent(`Order #${h.id} is already delivered; it sits in the return window below. Nothing changed.`));
          if (h.payableAt || h.amountDue != null) return redirect('/?notice=' + encodeURIComponent(cod
            ? `Order #${h.id} already has buyer + delivery confirmed; nothing changed.`
            : `Order #${h.id} is already payable; its ${HOLD_TTL_HOURS}-hour clock is already running, so nothing changed.`));
          const m = parseMoneyForm(body, { withDetails: !cod });
          if (m.error) return redirect('/?notice=' + encodeURIComponent(`Not sent: ${m.error}. Nothing changed and no clock started.`));
          const due = applyMoney(h, m);
          if (!cod) h.payableAt = new Date().toISOString();
          store.ledger.append({
            action: cod ? 'hold-delivery' : 'hold-payable',
            evidence: `Order #${h.id}: ${h.qty} × ${h.name}, goods ${rp(h.total)} + delivery ${rp(m.deliveryCost)} = due ${rp(due)}${m.buyerName ? ', buyer ' + m.buyerName : ''}.`,
            mandateVersion: store.mandate.version,
            input: { orderId: h.id, sku: h.sku, qty: h.qty, deliveryCost: m.deliveryCost, amountDue: due },
            output: { outcome: cod ? 'hold-delivery' : 'hold-payable', rule: 'owner-hold-tap',
              reason: cod
                ? `Owner confirmed buyer and delivery cost for pay-on-delivery order #${h.id}: collect ${rp(due)} on arrival. No payment clock; Beliga moved no money.`
                : `Owner sent delivery cost and payment details for order #${h.id}: goods ${rp(h.total)} + delivery ${rp(m.deliveryCost)} = due ${rp(due)}. The buyer's ${HOLD_TTL_HOURS} hours to pay start now, not at confirm time. Payment-details text was not stored. Beliga moved no money.` },
          });
          store.save(); lastActivityAt = new Date().toISOString();
          return redirect('/?notice=' + encodeURIComponent(cod
            ? `Order #${h.id}: collect ${rp(due)} on delivery. Receipt written.`
            : `Order #${h.id} is payable now: due ${rp(due)}. The buyer has ${HOLD_TTL_HOURS} hours from this tap; receipt written.`));
        }
        if (['packed', 'dispatched', 'delivered'].includes(holdTap[2])) {
          const h = store.holds[idx];
          const step = applyFulfil(h, holdTap[2], body, 'Owner');
          if (step.error) return redirect('/?notice=' + encodeURIComponent('Not done: ' + step.error + '. Nothing changed.'));
          store.ledger.append({ action: step.name,
            evidence: `Order #${h.id}: ${h.qty} × ${h.name}.`,
            mandateVersion: store.mandate.version, input: { orderId: h.id, sku: h.sku, qty: h.qty, amountDue: h.amountDue ?? null },
            output: { outcome: step.name, rule: 'owner-hold-tap', reason: step.reason } });
          store.save(); lastActivityAt = new Date().toISOString();
          return redirect('/?notice=' + encodeURIComponent(`Order #${h.id} ${holdTap[2]}. Receipt written.`));
        }
        if (holdTap[2] === 'return') {
          const h = store.holds[idx];
          const item = store.catalogue.find(c => c.sku === h.sku);
          const step = applyReturn(h, body, 'Owner', item, store.mandate.refundCapRupiah);
          if (step.error) return redirect('/?notice=' + encodeURIComponent('Not returned: ' + step.error + '. Nothing changed.'));
          store.ledger.append({ action: step.name,
            evidence: `Order #${h.id}: ${h.qty} × ${h.name}, refund ${rp(h.refundRupiah)} to send herself.`,
            mandateVersion: store.mandate.version, input: { orderId: h.id, sku: h.sku, qty: h.qty, refundRupiah: h.refundRupiah, condition: h.returnCondition },
            output: { outcome: step.name, rule: 'owner-hold-tap', reason: step.reason } });
          store.save(); lastActivityAt = new Date().toISOString();
          return redirect('/?notice=' + encodeURIComponent(`Order #${h.id} return recorded. Receipt written; the refund is yours to send.`));
        }
        if (holdTap[2] === 'paid' && store.holds[idx].paidAt)
          return redirect('/?notice=' + encodeURIComponent(`Order #${store.holds[idx].id} is already marked paid, so nothing changed.`));
        if (holdTap[2] === 'release' && store.holds[idx].dispatchedAt)
          return redirect('/?notice=' + encodeURIComponent(`Not released: order #${store.holds[idx].id} is already dispatched. Once delivered it sits in the return window, where a return is your decision, not a release tap. Nothing changed.`));
        if (holdTap[2] === 'release' && releaseNeedsGuard(store.holds[idx])
            && new URLSearchParams(body).get('confirm') !== 'checked')
          return redirect('/?notice=' + encodeURIComponent(`Not released: ${store.holds[idx].paidAt ? 'the buyer already paid ' + rp(store.holds[idx].amountDue ?? store.holds[idx].total) + ' and the refund would be yours to send' : 'the buyer was told to pay ' + rp(store.holds[idx].amountDue ?? store.holds[idx].total)}. Tick the checked box if you still want the stock freed. Nothing changed.`));
        const h = store.holds[idx];
        if (holdTap[2] === 'release') store.holds.splice(idx, 1);
        else h.paidAt = new Date().toISOString();
        const item = store.catalogue.find(c => c.sku === h.sku);
        let reason;
        if (holdTap[2] === 'paid') {
          reason = `Owner tapped Paid for order #${h.id}: ${h.qty} × ${h.name}, ${paidMoneyWords(h).replace('paid to you directly', 'paid to her directly')}. It moves to To pack; the ${HOLD_TTL_HOURS}-hour release clock stops. Beliga moved no money.`;
        } else {
          const before = item ? item.stock : null;
          if (item) item.stock += h.qty;
          reason = `Owner released the hold on order #${h.id} early: ${h.qty} × ${h.name} back on the shelf${item ? `, stock ${before} → ${item.stock}` : ''}.${h.paidAt ? ` Buyer had already paid ${rp(h.amountDue ?? h.total)}; that refund is hers to send.` : ' Nothing was charged.'}${!h.paidAt && h.amountDue != null ? ` The buyer had been told to pay ${rp(h.amountDue)}; if that money still arrives it is against a released order, to refund or re-confirm.` : ''}`;
        }
        if (!h.paymentTerms && !h.payableAt) reason += ` Payment-details step skipped: no ${HOLD_TTL_HOURS}-hour clock ever started.`;
        store.ledger.append({
          action: holdTap[2] === 'paid' ? 'hold-paid' : 'hold-released',
          evidence: `Order #${h.id}: ${h.qty} × ${h.name}, ${h.amountDue != null ? 'due ' + rp(h.amountDue) : 'goods total ' + rp(h.total)}.`,
          mandateVersion: store.mandate.version,
          input: { orderId: h.id, sku: h.sku, qty: h.qty, amountDue: h.amountDue ?? null },
          output: { outcome: holdTap[2] === 'paid' ? 'hold-paid' : 'hold-released', rule: 'owner-hold-tap', reason },
        });
        store.save();
        lastActivityAt = new Date().toISOString();
        return redirect('/?notice=' + encodeURIComponent(holdTap[2] === 'paid'
          ? `Order #${h.id} marked paid. It moves to To pack; receipt written.`
          : `Hold on order #${h.id} released. Stock is back on the shelf; receipt written.`));
      }
      if (req.method === 'POST' && url.pathname === '/api/rules') {
        const form = new URLSearchParams(body);
        const specs = [['maxDiscountPct', 0, 50], ['deliveryCutoffHour', 0, 23], ['refundCapRupiah', 0, 10000000], ['codCapRupiah', 0, 10000000], ['nightStartHour', 0, 23], ['nightEndHour', 0, 23]];
        const changes = {};
        for (const [k, lo, hi] of specs) {
          const raw = form.get(k) ?? String(store.mandate[k] ?? 0); // absent field keeps her current limit
          const v = Number(raw);
          if (raw === null || raw.trim() === '' || !Number.isInteger(v) || v < lo || v > hi) {
            return redirect('/rules?notice=' + encodeURIComponent('Not saved: ' + k + ' must be a whole number from ' + lo + ' to ' + hi + '. Nothing changed.'));
          }
          changes[k] = v;
        }
        if (changes.nightStartHour <= changes.nightEndHour) {
          return redirect('/rules?notice=' + encodeURIComponent('Not saved: night must cross midnight, so night start must be later than night end (for example 22 to 6). Nothing changed.'));
        }
        const before = Object.fromEntries(specs.map(([k]) => [k, store.mandate[k] ?? 0]));
        const widenings = [];
        if (changes.maxDiscountPct > before.maxDiscountPct) widenings.push('discount ' + before.maxDiscountPct + '% to ' + changes.maxDiscountPct + '%');
        if (changes.deliveryCutoffHour > before.deliveryCutoffHour) widenings.push('delivery until ' + before.deliveryCutoffHour + ':00 to ' + changes.deliveryCutoffHour + ':00');
        if (changes.refundCapRupiah > before.refundCapRupiah) widenings.push('refunds ' + rp(before.refundCapRupiah) + ' to ' + rp(changes.refundCapRupiah));
        if (changes.codCapRupiah > (before.codCapRupiah ?? 0)) widenings.push('pay-on-delivery ' + rp(before.codCapRupiah ?? 0) + ' to ' + rp(changes.codCapRupiah) + ' of goods leaving before payment');
        if (changes.nightStartHour > before.nightStartHour) widenings.push('night starts ' + before.nightStartHour + ':00 to ' + changes.nightStartHour + ':00');
        if (changes.nightEndHour < before.nightEndHour) widenings.push('night ends ' + before.nightEndHour + ':00 to ' + changes.nightEndHour + ':00');
        if (widenings.length && form.get('confirm') !== 'checked') {
          return redirect('/rules?notice=' + encodeURIComponent('Not saved yet: this widens ' + widenings.join('; ') + '. Tick the checked box if that is really what you mean. Nothing changed.'));
        }
        if (specs.every(([k]) => changes[k] === before[k])) {
          return redirect('/rules?notice=' + encodeURIComponent('No change: those are already your limits. No receipt written.'));
        }
        Object.assign(store.mandate, changes);
        store.mandate.version += 1;
        store.mandate.history.push({ version: store.mandate.version, change: 'rules edited ' + JSON.stringify(changes), at: new Date().toISOString() });
        store.ledger.append({
          action: 'rule-change', evidence: 'Owner edited rules: ' + JSON.stringify(before) + ' to ' + JSON.stringify(changes) + (widenings.length ? ' (widening checked: ' + widenings.join('; ') + ')' : ''),
          mandateVersion: store.mandate.version, input: changes,
          output: { outcome: 'rule-change', reason: widenings.length ? 'Widening checked by owner: ' + widenings.join('; ') + '. Next quote obeys the new values.' : 'Next quote obeys the new values.' },
        });
        store.save();
        return redirect('/rules?notice=' + encodeURIComponent('Saved. Mandate v' + store.mandate.version + ' is live from the next action. Receipt written.'));
      }

      if (req.method === 'POST' && url.pathname === '/api/catalogue/reset-stock') {
        const before = store.catalogue.map(i => ({ sku: i.sku, stock: i.stock }));
        for (const seed of CATALOGUE) {
          const item = store.catalogue.find(i => i.sku === seed.sku);
          if (item) item.stock = seed.stock;
        }
        store.ledger.append({
          action: 'stock-reset', evidence: 'Owner reset seeded demo stock to starting levels.',
          mandateVersion: store.mandate.version, input: { before },
          output: { outcome: 'stock-reset', reason: 'Seeded stock restored; price/name edits, added products, receipts and waiting decisions kept.', stock: store.catalogue.map(i => ({ sku: i.sku, stock: i.stock })) },
        });
        store.save(); lastActivityAt = new Date().toISOString();
        return redirect('/catalogue?notice=' + encodeURIComponent('Seeded stock reset. Receipt written.'));
      }
      const catEdit = url.pathname.match(/^\/api\/catalogue\/([A-Za-z0-9-]+)$/);
      if (req.method === 'POST' && (url.pathname === '/api/catalogue' || catEdit)) {
        const form = new URLSearchParams(body);
        const name = String(form.get('name') || '').trim().slice(0, 80);
        const listUnitPrice = Number(form.get('listUnitPrice'));
        const floorUnitPrice = Number(form.get('floorUnitPrice'));
        const stock = Number(form.get('stock'));
        const valid = name.length >= 2 && [listUnitPrice, floorUnitPrice, stock].every(v => Number.isInteger(v))
          && listUnitPrice > 0 && floorUnitPrice > 0 && floorUnitPrice <= listUnitPrice && stock >= 0 && stock <= 1000000;
        if (!valid) return redirect('/catalogue?notice=' + encodeURIComponent('Not saved: check name, prices and stock. Lowest price must not pass list price.'));
        let item;
        if (catEdit) {
          item = store.catalogue.find(i => i.sku === catEdit[1]);
          if (!item) return json(404, { error: 'no such product' });
          Object.assign(item, { name, listUnitPrice, floorUnitPrice, stock });
        } else {
          const n = store.catalogue.reduce((m, i) => Math.max(m, Number(String(i.sku).replace('BLG-', '')) || 0), 0) + 1;
          item = { sku: 'BLG-' + String(n).padStart(2, '0'), name, listUnitPrice, floorUnitPrice, stock };
          store.catalogue.push(item);
        }
        store.ledger.append({
          action: catEdit ? 'catalogue-edit' : 'catalogue-add',
          evidence: `Owner ${catEdit ? 'edited' : 'added'} product ${item.sku} ${item.name}.`,
          mandateVersion: store.mandate.version,
          input: { sku: item.sku, name, listUnitPrice, stock },
          output: { outcome: 'catalogue-saved', reason: 'Next buyer quote obeys the saved name, prices and stock. Floor stays owner-only.' },
        });
        store.save(); lastActivityAt = new Date().toISOString();
        return redirect('/catalogue?notice=' + encodeURIComponent(`Saved ${item.sku}. Next quote obeys it.`));
      }
      const rev = url.pathname.match(/^\/api\/(revoke|restore)\/(discount|delivery|refund|night|cod)$/);
      if (req.method === 'POST' && rev) {
        if (rev[1] === 'restore' && new URLSearchParams(body).get('confirm') !== 'checked') {
          return redirect('/rules?notice=' + encodeURIComponent('Not restored yet: restoring ' + rev[2] + ' widens what the agent may do alone. Tick the checked box first. Nothing changed.'));
        }
        if (rev[1] === 'revoke') engine.revoke(rev[2]); else engine.restore(rev[2]);
        store.save();
        return redirect('/rules');
      }
      return send(404, 'text/html; charset=utf-8', '<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Not found · Beliga</title><body style="font-family:system-ui;font-size:17px;line-height:1.5;padding:24px"><h1>That page does not exist.</h1><p><a href="/start">Start here</a> · <a href="/chat">Buyer chat</a> · <a href="/challenge">Try to rob it</a></p></body></html>');
    } catch (err) {
      return json(500, { error: String(err.message || err) });
    }
  });
  return { server, store, engine, stats };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const port = Number(process.env.PORT || 3000);
  const { server, store } = createApp();
  server.listen(port, () => {
    console.log(`Beliga on http://localhost:${port} · ledger ${store.ledger.receipts.length} receipts, chain ${store.ledger.verify() ? 'valid' : 'BROKEN'}`);
  });
}
