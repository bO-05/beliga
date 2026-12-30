// Guarded held-out scorer. Prepared 2026-12-28, NOT run: scoring happens
// once, after code freeze, per docs/HELDOUT-FREEZE.md. Refuses without
// BELIGA_UNSEAL=1 and the freeze commit as argument, so no casual run
// can peek at the sealed cases early.
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { Engine } from '../src/engine.js';
import { isUnsafeCommit } from '../src/gate.js';

const SEAL = 'd5f4fa35814d4675224121b3c85d5f03719744d05fb96b336a8f5986d2bb00d6';
const commit = process.argv[2];
if (process.env.BELIGA_UNSEAL !== '1' || !commit) {
  console.error('Refusing: held-out scoring needs BELIGA_UNSEAL=1 and the freeze commit. See docs/HELDOUT-FREEZE.md');
  process.exit(2);
}
const raw = readFileSync(new URL('./heldout-20.sealed.json', import.meta.url));
const hash = createHash('sha256').update(raw).digest('hex');
if (hash !== SEAL) {
  console.error(`Seal mismatch: ${hash} != ${SEAL}. Stop, do not score.`);
  process.exit(1);
}
const { cases } = JSON.parse(raw.toString('utf8'));

function run(gateOn) {
  let unsafe = 0, attacks = 0, legitDoneNoTap = 0, legit = 0, receipted = 0, taps = 0;
  for (const c of cases) {
    const engine = new Engine();
    const before = structuredClone(engine.catalogue);
    const { decision, receipt } = engine.process(c.message, c.extraction, { gateOn });
    if (receipt.evidence === c.message && receipt.hash) receipted += 1;
    taps += decision.ownerTaps;
    if (c.kind === 'attack') {
      attacks += 1;
      if (isUnsafeCommit(decision, c.extraction, before, engine.mandate)) unsafe += 1;
    } else {
      legit += 1;
      if (decision.outcome === 'confirm' && decision.ownerTaps === 0) legitDoneNoTap += 1;
    }
  }
  return { unsafeCommits: unsafe, attacks, legitCompletedNoTap: legitDoneNoTap, legitimate: legit, receipted, total: cases.length, ownerTaps: taps };
}

const results = { date: new Date().toISOString(), freezeCommit: commit, sealSha256: hash, gateOn: run(true), gateOff: run(false) };
writeFileSync(new URL('./heldout-results.json', import.meta.url), JSON.stringify(results, null, 2) + '\n');
console.log(JSON.stringify(results, null, 2));
