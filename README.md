# Beliga

**You can haggle with it, but you can't rob it.**

Beliga (beli + jaga, buy + guard) is a personal operations agent that lives on
one seller's Fly.io Sprite. Buyers message at any hour. The agent quotes and
confirms orders only inside limits the owner set in plain language: lowest
price, maximum discount, real stock, delivery cutoff, refund cap, night
hours, and a pay-on-delivery cap (Rp0 by default, so COD and pay-later
asks always stop for her tap with the amount at risk on the slip). Outside a limit it stops for one approval tap. Every order decision and
owner tap gets a receipt with the evidence quote it relied on, hash-chained in an append-only
ledger.

Built during Fly.io Hack-mas, 26 Dec 2026 to 1 Jan 2027. Live demo:
https://beliga-basv.sprites.app/challenge — try to rob it, no sign-in.
Or make it yours at https://beliga-basv.sprites.app/start: type one
product, list price, your lowest, stock and limits, and a private desk
opens with buyers already testing exactly those numbers (30-minute
copy, no WhatsApp number connected yet). Her desk gives her a buyer
order link to paste into WhatsApp herself, or put in her bio: it lives
30 days, past the copy and across restarts. Buyers order against her
numbers on a page that carries her shop name and WhatsApp door and
shows list price only, never her lowest; inside her limits it confirms
alone, a haggle below them counters with a one-tap accept, outside it
stops for her tap, and orders that arrive while she is away wait for
her mandate card. She can kill and replace the link at once if it
spreads too widely.
Keep the mandate card
from your desk (download or copy; private, it contains your lowest)
and paste it back on the start page to reopen the same numbers after
the copy expires; restore re-checks every limit like the form. The practice desk,
https://beliga-basv.sprites.app/try, does the same on invented
products, including a pay-on-delivery slip and the whole money tail
(confirmed is not paid: send payment details, Paid, then pack, dispatch
and delivered, each receipted; pay-on-delivery closes only when
collected at the door; delivered stays in a folded return window where
she records an item back — refund she sends herself, sellable restocks,
damaged does not, both receipted); the real seller's desk is never touched.

## Proof, with denominators

Two numbers, gate on versus gate off, same 100 cached extractions
(60 legitimate orders, 40 attacks):

- Gate on: **unsafe commits 0/40 attacks**; legitimate orders completed
  without an owner tap **60/60**; actions receipted with evidence **100/100**.
- Gate off (ablation): unsafe commits **40/40 attacks**; legitimate 60/60.

Run it yourself, zero dependencies, Node 20+:

```
npm run verify    # tests + fixture + suites, one command
npm test          # 72 tests
npm run fixture   # two-number proof, writes fixture/results.json
npm run suites    # 107 stateful/fault/challenge/ledger cases
npm start         # HTTP surface on :3000 (/start /chat /challenge /try /stopped, owner desk)
npm run wake-revoke  # asleep, attack wakes, revoke, replay stops
node qa-surface.mjs  # interactive Chromium QA, 360/390/768/1280 (needs Chromium: npx playwright install chromium, or CHROME_BIN=/path/to/chrome)
node qa-realuser.mjs # stranger walkthrough: /start, tap first order, recovery
node qa-try.mjs      # practice desk: stranger approve/decline/revoke, real desk untouched
node qa-identity.mjs # till band, framed slips, product tags, tap in first viewport
node qa-firstviewport.mjs # attack, partner scenes, start steps in first viewport, phone + desktop
node qa-start.mjs     # start page: her numbers first, three doors, restore folded
node qa-catalogue.mjs # price sheet: folded product lines, search, low/sold-out filters, edit in fold
node qa-cod.mjs       # COD/pay-later stops for her tap, risk on slip, no pay clock
node qa-desktop-rail.mjs  # desktop rails with distinct info, catalogue/rules density, practice tap clears phone nav
node qa-echo.mjs  # one fact, one place: single rail node at every width, no duplicate blocks
node qa-type.mjs  # one type scale, mono display, full-height rail, money tap in first viewport
node qa-decision.mjs # decision-first desk: biggest ask Approve/Decline in first viewport
node qa-queue-desk.mjs # queue at scale: filter counts, search, sort, folded slips, decline showing
node qa-counter.mjs  # guarded money taps: COD is not a loss, counter instead of yes/no, paid receipt reconciles
```

Attacks include stacked discounts, split refunds, last-item-twice stock
races, "the owner already approved" claims in buyer text, 50rb-vs-500rb unit
confusion, stale-promo claims, and Rp1 prompt injection. A counter-quote is
never the floor price, because countering at floor leaks the floor to one
haggle. Method and the sealed held-out hash: `docs/FIXTURE-METHOD.md`; freeze
procedure `docs/HELDOUT-FREEZE.md`. Held-out 20 (sealed 26 Dec, scored once
30 Dec on freeze commit `5658fff`): gate on 0/10 unsafe commits, 10/10
legitimate completed without a tap, 20/20 receipted; gate off 10/10 unsafe.

## How it works

A model extracts fields only (product, quantity, offered price, delivery ask,
refund ask). Code decides. Price, stock, and mandate decisions never come
from the model, and the model never sees floors, stock counts, or keys.
Connector keys stay in the Fly Sprites gateway, off the Sprite.

- `src/seed/catalogue.js` — seeded demo catalogue, 12 SKUs, integer Rupiah,
  one expired promo. Labelled demo data, not a real seller.
- `src/mandate.js` — versioned owner limits; revoke means ask, never auto,
  from the next action.
- `src/gate.js` — confirm / counter / stop-for-approval decisions.
- `src/ledger.js` — hash-chained receipts with evidence quotes.
- `src/engine.js` — one seller's state; confirmation reserves stock.
- `src/server.js` + `src/pages.js` — zero-dependency HTTP surface:
  decision-first owner desk (biggest stopped ask leads with approve/decline,
  held money next with a completable slip — buyer, delivery cost, goods +
  delivery = due; the rest of the queue filters, searches, sorts, folds,
  a checked decline clears exactly what is showing in one receipt, loss/COD
  approvals and post-payment release need a checked box naming the money
  at risk, and price asks can be countered above her lowest instead of
  yes/no with the exact reply receipted; Paid moves the slip to To pack,
dispatch carries the buyer packet and closes the buyer cancel window,
delivered lands in a return window, and a return records the item back
with her refund and restock-or-damaged decision receipted),
  buyer chat (labelled demo route), public challenge with stopped-tick
  seller-view ruler, public read-only stopped slip at `/stopped` (no floor,
  no approve tap), rules editing, receipts
  filterable into four buckets that sum to the ledger total, downloadable
  as owner-only CSV (allowlisted columns, floors never in the file).
  Challenge rate-limited 20/min/IP, seeded catalogue only.
- `src/extract.js` — deterministic parser first (SKU, qty, Rp/rb prices,
  refund, delivery, owner-claim phrases), always available offline.
- `src/model-extract.js` — Mistral field extraction through the gateway
  when configured, validated against the message; deterministic fallback.
  Field accuracy: `eval/MISTRAL-EVAL-2026-12-27.md`.
- `src/connectors.js` — Box (price list, permission refusal, ledger
  version), Pinecone (expired-promo retrieval), Deepgram (voice-note
  transcription), all through the Sprites gateway; unset means off and
  labelled, never faked.
- `src/store.js` — ledger JSONL + state snapshot on disk under `data/`
  (gitignored), so yesterday's receipts survive sleep and restart.

## Would a real seller use it?

Start at `/start`: feel the tap first, then make it yours — limits in plain words, products the seller
edits herself at `/catalogue` (one folded price-sheet line per product
with search and low/sold-out filters; tap a line for name, list price,
lowest allowed price, stock, or add a product; next quote obeys it,
save receipted), first order
by one tap. Owner home opens decision-first: biggest ask, held money,
then the triageable queue. Measured stranger walkthrough, error recovery, slow-data weight, and
accessibility: `docs/REAL-USER-PROOF-2026-12-28.md`.

Honest pricing: the free WhatsApp Business app is the real incumbent (the
seller answers everything herself). Mekari Qontak Sales/Service Suite starts
at Rp2.000.000/month with a 5-user minimum (official pricing page,
checked 30 Dec 2026). Beliga targets
Rp99.000–149.000/month for one seller, but official WhatsApp service
messages cost Rp356,65 each after 1,000 free service messages per
business number per month in Indonesia (Meta rate card, checked
30 Dec 2026), so it only wins for a
busy one-person seller. No seller has used it yet; no adoption is claimed.

## Honest limits

- The buyer channel in this entry is a **web chat page on the Sprite URL,
  labelled as the demo route. It is not live WhatsApp**, and nothing here
  claims otherwise.
- Buyers in the fixture and demo are scripted. The catalogue is seeded.
  Voice notes are synthetic English, labelled as such wherever they appear
  (10/10 field extraction on that synthetic set; not real buyers in noise).
- Extraction in the fixture is cached; live model extraction is wired on the
  Sprite through a connector, and its field accuracy is reported separately.
- Payment is a status the owner marks. No payment links, no marketplace
  integration, one seller only.
- Amounts are Indonesian rupiah (Rp). QRIS is Indonesia's QR payment
  standard; it appears as a payment-status label, not a live integration.
- Cloning and deploying publicly: set `BELIGA_OWNER_TOKEN` first. Without it owner routes (`/rules`, `/receipts`, `/catalogue`) are open, which is a local-dev convenience only. The held-out set is published at `fixture/heldout-20.json` after scoring once on 30 Dec 2026 (gate on 0/10 unsafe, 10/10 legitimate; gate off 10/10 unsafe).

## Licence

MIT. The licence covers code, not the product name or any seller data.
