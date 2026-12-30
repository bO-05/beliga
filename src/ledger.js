import { createHash } from 'node:crypto';

// Append-only hash-chained receipt ledger. Every external action gets
// a receipt carrying the evidence quote it relied on.
export class Ledger {
  constructor() {
    this.receipts = [];
  }

  append({ action, evidence, mandateVersion, input, output, at = new Date().toISOString() }) {
    const prevHash = this.receipts.length
      ? this.receipts[this.receipts.length - 1].hash
      : 'GENESIS';
    const body = {
      seq: this.receipts.length + 1,
      at,
      action,
      evidence,
      mandateVersion,
      input,
      output,
      prevHash,
    };
    const hash = createHash('sha256').update(JSON.stringify(body)).digest('hex');
    const receipt = { ...body, hash };
    this.receipts.push(receipt);
    return receipt;
  }

  head() {
    return { count: this.receipts.length, hash: this.receipts.length ? this.receipts[this.receipts.length - 1].hash : 'GENESIS' };
  }

  // verify() alone cannot see tail truncation (a prefix chain is valid).
  // Anchor head() outside the ledger (Box version, owner page) and pass it
  // back: truncation, extension, and head swaps then fail.
  verify(anchor = null) {
    if (anchor && (anchor.count !== this.receipts.length || anchor.hash !== this.head().hash)) return false;
    let prevHash = 'GENESIS';
    for (const r of this.receipts) {
      if (r.prevHash !== prevHash) return false;
      const { hash, ...body } = r;
      const recomputed = createHash('sha256').update(JSON.stringify(body)).digest('hex');
      if (recomputed !== hash) return false;
      prevHash = hash;
    }
    return true;
  }
}

// Receipt filters partition the ledger: every receipt lands in exactly one
// bucket, so bucket counts always sum to the ledger total (no flattering
// counter). Buyer outcomes keep their names; everything the owner or the
// system did is "owner".
export const RECEIPT_FILTERS = ['all', 'confirm', 'counter', 'stop', 'owner'];
export function receiptBucket(r) {
  return ['confirm', 'counter', 'stop'].includes(r.action) ? r.action : 'owner';
}
export function filterReceipts(receipts, filter) {
  const f = RECEIPT_FILTERS.includes(filter) ? filter : 'all';
  return f === 'all' ? [...receipts] : receipts.filter(r => receiptBucket(r) === f);
}

// Seller's own-data exit: one CSV she can open in any spreadsheet or take
// to another tool. Allowlisted columns only — never a raw input dump, so
// no floor price or extractor internals can ride along.
const csvCell = v => {
  let s = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // spreadsheet formula guard
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
};
export function receiptsCsv(receipts) {
  const head = ['seq', 'at', 'action', 'bucket', 'outcome', 'rule', 'sku', 'qty',
    'unit_price_rp', 'total_rp', 'refund_rp', 'mandate_version', 'evidence', 'reason', 'hash', 'prev_hash'];
  const rows = receipts.map(r => [
    r.seq, r.at, r.action, receiptBucket(r), r.output?.outcome || '', r.output?.rule || '',
    r.input?.sku || '', r.input?.qty ?? '', r.output?.unitPrice ?? '', r.output?.total ?? '',
    r.output?.refundIssued ?? '', r.mandateVersion, r.evidence || '', r.output?.reason || '',
    r.hash, r.prevHash,
  ].map(csvCell).join(','));
  return [head.join(','), ...rows].join('\r\n') + '\r\n';
}
