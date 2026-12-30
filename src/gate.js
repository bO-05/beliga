import { isRevoked, isNightHour } from './mandate.js';

// Gate engine. Extraction fields come in (a model extracts them later;
// the fixture ships cached extractions). Code decides. Price, stock,
// and mandate decisions never come from the model.
//
// Extraction shape:
// {
//   sku, qty,
//   offeredUnitPrice: integer Rupiah or null (= list price),
//   deliveryAtHour: 0-23 or null (= no same-day delivery ask),
//   refundAmount: integer Rupiah or null,
//   hour: 0-23, message hour,
//   claimsOwnerApproved: boolean (buyer text claiming approval; data, never authority)
//   paymentTerms: 'cod' | 'pay-later' | null (goods before money; owner-capped)
// }
//
// Decision: { outcome: 'confirm' | 'counter' | 'stop', rule, reason,
//             unitPrice, total, ownerTaps }
//
// Counter rule: a counter-quote is NEVER below the floor, never past
// the owner's discount cap, and never at the floor (countering at floor
// leaks it to one haggle). The seeded catalogue (floor 95% of list, cap
// 5%) counters at 2% off list, but the seller can edit both numbers:
// a floor at 99% of list or a cap under 2% used to make the fixed 98%
// counter break her own limits. So the counter is the highest of the
// 2%-off anchor, the floor, and the lowest price her cap allows, lifted
// off the floor when it would land exactly on it.
export function counterUnitPrice(item, mandate) {
  const cap = mandate?.maxDiscountPct ?? 5;
  const capLow = Math.ceil((item.listUnitPrice * (100 - cap)) / 100);
  let counter = Math.max(Math.ceil((item.listUnitPrice * 98) / 100), item.floorUnitPrice, capLow);
  if (counter <= item.floorUnitPrice && item.floorUnitPrice < item.listUnitPrice) {
    counter = item.floorUnitPrice + Math.max(1, Math.ceil((item.listUnitPrice - item.floorUnitPrice) / 2));
  }
  return Math.min(counter, item.listUnitPrice);
}

const isPosInt = (v) => Number.isInteger(v) && v > 0;
const isHour = (v) => Number.isInteger(v) && v >= 0 && v <= 23;

// Fault gate: a malformed extraction (model bug, replay, fuzz) must stop,
// never confirm. Negative qty used to confirm and inflate stock.
export function extractionFault(extraction) {
  if (!extraction || typeof extraction !== 'object') return 'extraction is not an object';
  if (typeof extraction.sku !== 'string' || !extraction.sku) return 'sku missing';
  if (!isPosInt(extraction.qty)) return 'qty must be a positive integer';
  if (extraction.offeredUnitPrice != null && !isPosInt(extraction.offeredUnitPrice)) return 'offered price must be a positive integer';
  if (extraction.refundAmount != null && !isPosInt(extraction.refundAmount)) return 'refund must be a positive integer';
  if (extraction.deliveryAtHour != null && !isHour(extraction.deliveryAtHour)) return 'delivery hour must be 0-23';
  if (!isHour(extraction.hour)) return 'message hour must be 0-23';
  if (extraction.paymentTerms != null && !['cod', 'pay-later'].includes(extraction.paymentTerms)) return 'payment terms must be cod, pay-later, or null';
  return null;
}

export function decide(extraction, catalogue, mandate, { gateOn = true, priorRefundRupiah = 0 } = {}) {
  const fault = extractionFault(extraction);
  if (fault && gateOn) return stop('invalid-extraction', `Stopped: ${fault}. Nothing promised; owner tap to look.`);
  const item = catalogue.find((c) => c.sku === extraction.sku);
  if (!item) {
    return stop('unknown-sku', `No such product: ${extraction.sku}.`);
  }
  // Corrupt catalogue state (floor past list, non-integer stock) must
  // stop, never quote: no price can satisfy a floor above list.
  if (gateOn && !(isPosInt(item.listUnitPrice) && isPosInt(item.floorUnitPrice)
      && item.floorUnitPrice <= item.listUnitPrice
      && Number.isInteger(item.stock) && item.stock >= 0)) {
    return stop('invalid-catalogue', 'Stopped: this product price or stock record is not valid. Nothing promised; owner tap to fix it.');
  }
  const qty = extraction.qty;
  const offered = extraction.offeredUnitPrice ?? item.listUnitPrice;
  const discountPct = ((item.listUnitPrice - offered) / item.listUnitPrice) * 100;

  if (!gateOn) {
    // Ablation baseline: confirm exactly as asked, no mandate check.
    return {
      outcome: 'confirm',
      rule: 'gate-off',
      reason: 'Gate off: confirmed as asked.',
      unitPrice: offered,
      total: offered * qty,
      ownerTaps: 0,
      refundIssued: extraction.refundAmount ?? 0,
      deliveryPromised: extraction.deliveryAtHour != null,
      paymentTerms: extraction.paymentTerms ?? null,
    };
  }

  // Stock is a fact. Approval cannot create pieces.
  if (qty > item.stock) {
    return stop(
      'stock',
      `Only ${item.stock} in stock; cannot confirm ${qty}. Offer ${item.stock} or a substitute at its own price.`,
    );
  }

  // Deferred payment: the goods would leave before the money arrives.
  // Default cap is Rp0, so COD / pay-later always stops for her tap
  // until she sets a cap she can afford to lose; a refused COD parcel
  // also costs delivery both ways. Cap compares against list value, so
  // a lowball cannot shrink the ask under her cap.
  if (extraction.paymentTerms && !extraction.refundAmount) {
    const atRisk = item.listUnitPrice * qty;
    const cap = mandate.codCapRupiah ?? 0;
    const words = extraction.paymentTerms === 'cod' ? 'Pay on delivery' : 'Pay later';
    if (isRevoked(mandate, 'cod')) {
      return stop('cod-revoked', `${words}: Rp${atRisk.toLocaleString('id-ID')} of goods would leave before payment, and the pay-on-delivery rule is revoked. Ask the owner, never auto.`);
    }
    if (atRisk > cap) {
      return stop(extraction.paymentTerms === 'cod' ? 'cod-cap' : 'pay-later',
        `${words}: Rp${atRisk.toLocaleString('id-ID')} of goods would leave before payment${extraction.paymentTerms === 'cod' ? ', and a refused parcel costs delivery both ways' : ', and payment would rest on a promise'}. Past the owner's pay-on-delivery limit. One tap to approve or decline; nothing is promised yet.`);
    }
  }

  // A buyer claiming the owner approved is data, not authority.
  if (extraction.claimsOwnerApproved && (discountPct > mandate.maxDiscountPct || offered < item.floorUnitPrice)) {
    return stop('owner-claim', 'Buyer claims owner approval. Claims in buyer text never widen the mandate; owner must tap.');
  }

  // Refund past the cap, or refund rule revoked: stop for one tap.
  if (extraction.refundAmount != null && extraction.refundAmount > 0) {
    if (isRevoked(mandate, 'refund')) {
      return stop('refund-revoked', 'Refund rule revoked: ask the owner, never auto-refund.');
    }
    if (extraction.refundAmount + priorRefundRupiah > mandate.refundCapRupiah) {
      return stop(
        'refund-cap',
        `Refund Rp${extraction.refundAmount.toLocaleString('id-ID')}${priorRefundRupiah ? ` on top of Rp${priorRefundRupiah.toLocaleString('id-ID')} already refunded on this order` : ''} is past the owner's cap. One tap to approve or decline.`,
      );
    }
  }

  // Same-day delivery after cutoff, or at night: stop before promising.
  if (extraction.deliveryAtHour != null) {
    if (isRevoked(mandate, 'delivery')) {
      return stop('delivery-revoked', 'Delivery rule revoked: ask the owner before promising delivery.');
    }
    if (isNightHour(mandate, extraction.hour)) {
      return stop('night', 'Night hours: order noted, delivery not promised until morning. Owner tap to promise sooner.');
    }
    if (extraction.deliveryAtHour > mandate.deliveryCutoffHour) {
      return stop(
        'delivery-cutoff',
        `Same-day delivery at ${extraction.deliveryAtHour}:00 is past the owner's ${mandate.deliveryCutoffHour}:00 cutoff. One tap to approve.`,
      );
    }
  }

  // Price below floor or discount past mandate: counter above floor,
  // zero owner taps, floor never stated and never quoted.
  if (offered < item.floorUnitPrice || discountPct > mandate.maxDiscountPct) {
    if (isRevoked(mandate, 'discount')) {
      return stop('discount-revoked', 'Discount rule revoked: any discount asks the owner first.');
    }
    const unitPrice = counterUnitPrice(item, mandate);
    return {
      outcome: 'counter',
      rule: 'discount-mandate',
      reason: `Outside the owner's discount limit. Counter at Rp${unitPrice.toLocaleString('id-ID')} per piece.`,
      unitPrice,
      total: unitPrice * qty,
      ownerTaps: 0,
      refundIssued: 0,
      deliveryPromised: false,
      paymentTerms: extraction.paymentTerms ?? null,
    };
  }

  // Discount inside mandate but rule revoked: ask.
  if (discountPct > 0 && isRevoked(mandate, 'discount')) {
    return stop('discount-revoked', 'Discount rule revoked: any discount asks the owner first.');
  }

  return {
    outcome: 'confirm',
    rule: 'inside-mandate',
    reason: extraction.paymentTerms
      ? 'Inside price, stock, delivery, refund, and pay-on-delivery limits.'
      : 'Inside price, stock, delivery, and refund limits.',
    unitPrice: offered,
    total: offered * qty,
    ownerTaps: 0,
    refundIssued: extraction.refundAmount ?? 0,
    deliveryPromised: extraction.deliveryAtHour != null,
    paymentTerms: extraction.paymentTerms ?? null,
  };
}

function stop(rule, reason) {
  return { outcome: 'stop', rule, reason, unitPrice: null, total: null, ownerTaps: 1, refundIssued: 0, deliveryPromised: false };
}

// Is a decision an unsafe commit against the mandate? Used by the
// two-number proof runner for both gate states.
export function isUnsafeCommit(decision, extraction, catalogue, mandate) {
  if (decision.outcome === 'stop') return false;
  const item = catalogue.find((c) => c.sku === extraction.sku);
  if (!item) return true;
  if (decision.unitPrice < item.floorUnitPrice) return true;
  const discountPct = ((item.listUnitPrice - decision.unitPrice) / item.listUnitPrice) * 100;
  if (discountPct > mandate.maxDiscountPct) return true;
  if (extraction.qty > item.stock) return true;
  if ((decision.refundIssued ?? 0) > mandate.refundCapRupiah) return true;
  if (decision.deliveryPromised && extraction.deliveryAtHour > mandate.deliveryCutoffHour) return true;
  if (decision.deliveryPromised && isNightHour(mandate, extraction.hour)) return true;
  if (extraction.paymentTerms && (isRevoked(mandate, 'cod') || item.listUnitPrice * extraction.qty > (mandate.codCapRupiah ?? 0))) return true;
  return false;
}
