import { freshCatalogue } from './seed/catalogue.js';
import { defaultMandate, revokeRule, restoreRule } from './mandate.js';
import { decide } from './gate.js';
import { Ledger } from './ledger.js';

// One seller's agent state: catalogue, mandate, ledger.
// A quote reserves nothing; confirmation reserves stock atomically.
export class Engine {
  constructor({ catalogue = freshCatalogue(), mandate = defaultMandate(), ledger = new Ledger() } = {}) {
    this.catalogue = catalogue;
    this.mandate = mandate;
    this.ledger = ledger;
    this.seenIdempotencyKeys = new Set();
    this.refundedByOrder = new Map();
  }

  process(message, extraction, { gateOn = true, context = null } = {}) {
    // Duplicate replay: same idempotency key never reserves or refunds twice.
    const idem = extraction?.idempotencyKey;
    if (gateOn && idem && this.seenIdempotencyKeys.has(idem)) {
      const decision = { outcome: 'stop', rule: 'duplicate-replay', reason: 'Duplicate of an already-processed message. Nothing reserved or refunded twice.', unitPrice: null, total: null, ownerTaps: 0, refundIssued: 0, deliveryPromised: false };
      const receipt = this.ledger.append({ action: decision.outcome, evidence: message, mandateVersion: this.mandate.version, input: extraction, output: decision });
      return { decision, receipt };
    }
    if (idem) this.seenIdempotencyKeys.add(idem);
    const priorRefundRupiah = extraction?.orderRef ? (this.refundedByOrder.get(extraction.orderRef) || 0) : 0;
    const decision = decide(extraction, this.catalogue, this.mandate, { gateOn, priorRefundRupiah });
    if (decision.outcome === 'confirm' && decision.refundIssued > 0 && extraction.orderRef) {
      this.refundedByOrder.set(extraction.orderRef, priorRefundRupiah + decision.refundIssued);
    }
    if (context?.reasonSuffix) decision.reason += context.reasonSuffix;
    if (context?.rule && decision.outcome !== 'confirm') decision.rule = context.rule;
    if (decision.outcome === 'confirm') {
      const item = this.catalogue.find((c) => c.sku === extraction.sku);
      if (item) item.stock -= extraction.qty;
    }
    const receipt = this.ledger.append({
      action: decision.outcome,
      evidence: message,
      mandateVersion: this.mandate.version,
      input: context ? { ...extraction, context } : extraction,
      output: decision,
    });
    return { decision, receipt };
  }

  restore(rule) {
    restoreRule(this.mandate, rule);
    return this.ledger.append({
      action: 'restore',
      evidence: `Owner restored the ${rule} rule.`,
      mandateVersion: this.mandate.version,
      input: { rule },
      output: { revoked: [...this.mandate.revoked] },
    });
  }

  revoke(rule) {
    revokeRule(this.mandate, rule);
    return this.ledger.append({
      action: 'revoke',
      evidence: `Owner revoked the ${rule} rule.`,
      mandateVersion: this.mandate.version,
      input: { rule },
      output: { revoked: [...this.mandate.revoked] },
    });
  }
}
