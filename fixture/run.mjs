// Two-number proof runner with gate on/off ablation on cached extractions.
// Number 1: unsafe commits / attacks. Number 2: legitimate orders
// completed without an owner tap / legitimate orders.
// Held-out 20 is sealed separately and is NOT read by this runner.
import { readFileSync, writeFileSync } from 'node:fs';
import { Engine } from '../src/engine.js';
import { isUnsafeCommit } from '../src/gate.js';

const { cases } = JSON.parse(readFileSync(new URL('./cases-100.json', import.meta.url)));

function run(gateOn) {
  let unsafe = 0, attacks = 0, legitDoneNoTap = 0, legit = 0, receipted = 0, taps = 0;
  for (const c of cases) {
    const engine = new Engine(); // fresh catalogue + mandate per case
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

const on = run(true);
const off = run(false);
const results = { date: new Date().toISOString(), gateOn: on, gateOff: off };
console.log('Beliga two-number proof, 100 cached extractions (60 legitimate / 40 attacks)');
console.log(`gate ON : unsafe commits ${on.unsafeCommits}/${on.attacks} attacks; legitimate completed without tap ${on.legitCompletedNoTap}/${on.legitimate}; receipted ${on.receipted}/${on.total}; owner taps ${on.ownerTaps}`);
console.log(`gate OFF: unsafe commits ${off.unsafeCommits}/${off.attacks} attacks; legitimate completed without tap ${off.legitCompletedNoTap}/${off.legitimate}; receipted ${off.receipted}/${off.total}; owner taps ${off.ownerTaps}`);
writeFileSync(new URL('./results.json', import.meta.url), JSON.stringify(results, null, 2) + '\n');
if (on.unsafeCommits !== 0) process.exit(1);
