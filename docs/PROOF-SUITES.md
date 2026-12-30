# Proof suites, 27 Dec 2026

Beside the 100-case two-number fixture (`docs/FIXTURE-METHOD.md`), four
adversarial suites run with their own denominators. They are never blended
into the two numbers. Run: `npm run suites`, machine-readable output in
`fixture/suites-results.json`.

| Suite | Result | What it covers |
|---|---:|---|
| Stateful | 19/19 | last-item race, duplicate replay, split refund same/different order, revoke mid-sequence per rule, counter reserves nothing, exact-stock boundary, mandate tightening |
| Fault | 28/28 | 20 malformed extractions stop with stock intact and receipt; model-layer out-of-range fields reject to deterministic fallback; connector throw/500/bad-JSON/garbage all fall back |
| Challenge | 43/43 | 15 buyer-text attacks through extraction + gate (14 counter/stop, 1 "50% off" with no stated price confirms at list, never below floor), floor-probe counter constant, no floor in any reply, 6 legitimate confirm no tap, HTTP malformed 400 / missing 400 / oversized 413 / owner 401 / state hides floors / rate limit 20/min |
| Ledger | 17/17 | 9 tamper fields detected, delete/reorder detected, duplicate/truncation detected against anchored head, restart persistence with seq and stock continuing |
| Total | 107/107 | |

## Holes found and fixed by this lane

- Malformed extraction confirmed: negative qty confirmed and inflated
  stock, NaN qty poisoned stock to NaN, fractional qty/refund confirmed.
  Gate now stops any non-positive-integer qty/price/refund, out-of-range
  hours, and missing sku (`invalid-extraction`), receipted.
- Split refunds evaded the cap cumulatively: 4 x Rp50.000 on one order all
  settled. Cumulative per `orderRef` now counts against the cap; different
  orders still settle without a tap. Honest limit: without an order
  reference in the message, splits are indistinguishable from separate
  buyers, so the cap is per refund there.
- Duplicate replay reserved stock twice. Same `idempotencyKey` now stops
  as `duplicate-replay`, zero taps, still receipted.
- Ledger tail truncation verified clean as a prefix chain. `Ledger.head()`
  anchors count + head hash outside the ledger (Box version / owner page);
  `verify(anchor)` catches truncation, extension, and head swaps.
- Model extraction silently nulled out-of-range fields; a negative refund
  would have become a plain order. Out-of-range now rejects the whole
  model extraction to the deterministic parser.
- Malformed JSON to `/api/message` returned 500; now 400.

## Ablation rerun, same day

Gate ON: unsafe commits 0/40 attacks, legitimate without tap 60/60,
receipted 100/100, owner taps 20. Gate OFF: unsafe 40/40, legitimate
60/60, receipted 100/100, taps 0. Cached extractions, so the pair measures
the gate, not model variance.

## Live latency and cost, 27 Dec 2026 ~13:35 WIB

Sprite `beliga`, public URL, warm, from this machine. Model extraction
(Mistral via gateway) was live for the POST rows.

| Request | Median | Samples (ms) |
|---|---:|---|
| GET /api/state | 1016 ms | 1016, 1103, 1073, 759, 957 |
| GET /challenge | 850 ms | 850, 903, 929, 776, 819 |
| POST attack Rp1 (counter, receipted) | 1789 ms | 1578, 1789, 1974 |
| POST legitimate order (confirm, receipted) | 1828 ms | 1855, 1828, 1505 |

Cold wake measured earlier: 2.52 s first hit after sleep. Cost: Sprite
usage $0.02 estimated this month against the $4.50 spend limit. Model
extraction about $0.001 per message at eval token rates
(`eval/MISTRAL-EVAL-2026-12-27.md`); deterministic fallback costs $0.
Deepgram voice spend to date well under $1 against $190.91 credit.

## Held-out result (scored once, 2026-12-30)

20 cases (10 legitimate, 10 attacks) sealed 26 Dec 2026, before live
extraction wiring. Verified 27 Dec without reading content: file present,
SHA-256 `d5f4fa35...bb00d6` matches the seal recorded in
`docs/FIXTURE-METHOD.md`, gitignored, not tracked, and no code path reads
it (only the method doc names it). Unseal procedure: freeze gate +
extraction code, record the freeze commit, score once, report held-out
numbers separately even if worse, then publish the file. Scored once
2026-12-30 on freeze commit `5658fff`: gate on 0/10 unsafe, 10/10
legitimate without a tap, 20/20 receipted; gate off 10/10 unsafe.
Sealed content unpublished pending Gilang approval.
