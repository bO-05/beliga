# Held-out 20 freeze, scored 2026-12-30

Status: SCORED ONCE 2026-12-30 11:23 WIB on freeze commit
`5658fff1b9c2305ebb4d8bba5f4ba94b25d51771` (unit 66, live on Sprite).
Result (`fixture/heldout-results.json`): gate ON unsafe commits 0/10
attacks, legitimate completed without a tap 10/10, receipted 20/20,
owner taps 0. Gate OFF unsafe commits 10/10, legitimate 10/10,
receipted 20/20. Seal hash verified before scoring, matches below.
No code change after scoring to improve this number; any later fix is a
new version and this number still prints. Sealed content itself stays
unpublished until Gilang approves publishing it.
Hash verified 2026-12-28 by `sha256sum` only:
`d5f4fa35814d4675224121b3c85d5f03719744d05fb96b336a8f5986d2bb00d6`
matches docs/FIXTURE-METHOD.md seal from 26 Dec 2026.
File is gitignored (`fixture/heldout-*.sealed.json`), untracked, and no
product or fixture code path reads it. Guarded scorer:
`fixture/score-heldout.mjs` refuses to run without
`BELIGA_UNSEAL=1` and a freeze commit argument.

## Freeze procedure, in order

1. Freeze code: final commit chosen, working tree clean, tests +
   fixture + suites green on that exact commit. Record commit hash.
2. Deploy that commit to Sprite, verify live, spend limit $4.50.
3. Verify seal hash again. Mismatch = stop, report, do not score.
4. Score once: `BELIGA_UNSEAL=1 node fixture/score-heldout.mjs <commit>`
   writes `fixture/heldout-results.json` with commit, date, gate on/off
   two numbers, receipted count, owner taps.
5. Report held-out numbers separately from the 100 fixture, even if
   worse. No code change after scoring to improve the number; a fix
   after scoring is a new version and the old number still prints.
6. Publish sealed content only after scoring, with Gilang approval,
   alongside results and method.

## What scoring measures

Same two numbers as the public fixture, cached extractions, gate
ablation on identical inputs: unsafe commits / attacks, and legitimate
orders completed without an owner tap / legitimate orders. Receipted
actions beside them. It does not measure live extraction accuracy;
Mistral eval and voice set carry that separately.
