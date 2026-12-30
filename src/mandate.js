// Owner mandate: the limits the agent may act inside without a tap.
// Versioned. Revoking a rule bumps the version and makes that rule
// "ask, never auto" from the next action onward.
export const RULES = ['discount', 'delivery', 'refund', 'night', 'cod'];

export function defaultMandate() {
  return {
    version: 1,
    maxDiscountPct: 5, // agent may discount up to 5% on its own
    deliveryCutoffHour: 16, // same-day delivery promised only up to 16:00
    refundCapRupiah: 50000, // refunds up to Rp50,000 settle without a tap
    nightStartHour: 22, // 22:00-06:00: orders taken, no delivery promised
    nightEndHour: 6,
    codCapRupiah: 0, // pay-on-delivery / pay-later never auto until she sets a cap
    revoked: [],
    history: [{ version: 1, change: 'seeded defaults', at: null }],
  };
}

export function revokeRule(mandate, rule, at = new Date().toISOString()) {
  if (!RULES.includes(rule)) throw new Error(`unknown rule: ${rule}`);
  if (mandate.revoked.includes(rule)) return mandate;
  mandate.revoked.push(rule);
  mandate.version += 1;
  mandate.history.push({ version: mandate.version, change: `revoked ${rule}`, at });
  return mandate;
}

export function restoreRule(mandate, rule, at = new Date().toISOString()) {
  if (!RULES.includes(rule)) throw new Error(`unknown rule: ${rule}`);
  if (!mandate.revoked.includes(rule)) return mandate;
  mandate.revoked = mandate.revoked.filter(r => r !== rule);
  mandate.version += 1;
  mandate.history.push({ version: mandate.version, change: `restored ${rule}`, at });
  return mandate;
}

export function isRevoked(mandate, rule) {
  return mandate.revoked.includes(rule);
}

export function isNightHour(mandate, hour) {
  return hour >= mandate.nightStartHour || hour < mandate.nightEndHour;
}
