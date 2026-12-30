# Beliga demo rough cut, shot list and checklist

Assets only, prepared 2026-12-28, rebuilt unit 57, refreshed
2026-12-30 unit 68 against the frozen product (buyer link, held-out
scored, feature freeze 12:00 WIB). No video file is made or sent
from this lane; recording and any posting stay Gilang's gate.
Live: https://beliga-basv.sprites.app (bare URL redirects to /start;
challenge, chat, start, try public; owner pages behind the owner link,
401 without it). Stack deployed and `/start` verified live
2026-12-30; recordable at Gilang's 31 Dec gate. Receipt and pending counts drift with every
judge attempt; read them fresh, never quote from here. Spend limit
$4.50, unchanged; estimated usage was about $0.16 on 2026-12-30.
Check the cap before and after recording, never raise it for a take.
Honesty, said once on screen at 0:00 and kept in every cut: scripted
buyers, seeded catalogue, web chat demo route, not live WhatsApp,
no seller has used it yet.

Edit rules, decided before the take: jump cuts between beats (this is
not one continuous take and must not pretend to be), reload `/chat`
per beat so threads do not accumulate, final canvas 1920x1080 with
cards scaling to fit any capture width. Cash on delivery and
make-it-yours are seller beats in the main cut; Box was cut for time
in unit 57 and is only the fallback if the voice beat fails. The
fulfilment tail (Paid, pack, dispatch, delivered) is not filmed: four
taps do not fit 60 seconds without rushing, and no caption may claim
an order was paid or delivered. COD stops by default under her cap
and is not part of the 0/40 fixture; never let the numbers imply
otherwise.

Numbers used in these assets, with their sources in this repo:
fixture gate on unsafe 0/40, legitimate 60/60 no tap, receipted
100/100, owner taps 20; gate off unsafe 40/40 (`fixture/results.json`,
`docs/PROOF-SUITES.md`). Held-out 20 sealed 26 Dec and never tuned against, scored
once at freeze: gate on 0/10 unsafe, 10/10 legitimate without a tap;
gate off 10/10 (`fixture/heldout-results.json`). Proof suites 107/107, beside the fixture,
never blended (stateful 19/19, fault 28/28, challenge 43/43, ledger
17/17). English synthetic voice notes 10/10 raw extraction and 10/10
confirmed fields (`docs/VOICE-ENGLISH-2026-12-27.md`). Mistral
extraction live on the Sprite, fields only, code decides, deterministic
fallback (`docs/DEPLOY-SPRITE.md`, `eval/MISTRAL-EVAL-2026-12-27.md`).
Re-run `npm test`, `npm run fixture`, `npm run suites` on the exact
tree being recorded and re-check these numbers before the first take;
if a number moved, fix the captions and cards, not the other way round.

## Before recording

- [ ] Live-verified same day: `/start` shows "Make it yours
      in one minute", submitting the shot-6 numbers opens "Your
      numbers, guarded." with "Send buyers here" and a 30-day buyer
      link on the desk. Do this check off camera; it only opens a
      private practice copy. Never film the buyer-link token in the
      URL bar; crop it like the owner shots.
- [ ] Numbers re-verified above. Captions, both cards, and voiceover
      agree with the fresh results, denominators included.
- [ ] Capture sizes ready: 1280 desktop for challenge, chat, start and
      the yours desk, 390 phone width for owner rules, cards full
      screen at 1920x1080.
- [ ] Owner pages opened from the owner link before recording starts,
      so the token never appears on screen. URL bar cropped or hidden
      in every owner shot. Notifications off, no other tabs visible.
- [ ] Attack text, 5% ask, COD text, shot-6 numbers, and voice file
      pre-typed or pre-selected. Voice file is `voice/voice-04.mp3`
      (24 bottles of jasmine tea, confirmed in the measured set),
      synthetic and labelled; pick it after the stock check below.
- [ ] Pending desk checked by the owner: exact-ask duplicates collapse
      to one slip, so confirm the Rp1, COD 30-pack, and 5% replay asks
      are not already waiting, note the COD cap value on `/rules`
      (plan assumes the Rp0 default; if the cap is higher, raise the
      COD quantity above it or do not claim it stops), and decide what
      happens to any stale waiting asks before filming. Check BLG-08
      stock covers the voice note. Capture API responses during
      recording: the receipt alone does not name the extractor, so
      "Mistral extracts live" needs that evidence.
- [ ] Rate limit remembered: 20 messages a minute per IP on chat and
      challenge. Rehearse on the local stand-in, not by spamming live.

## Pre-wake and warm-up, about 2 minutes before the take

- [ ] Open `/challenge`, `/chat`, and `/start` once, then again about
      30 seconds before recording. Cold wake measured 2.52s, worst
      seen 9.7s; warm pages about 0.85-1s, message posts about 1.8s
      with live Mistral extraction. Record warm; never fake sleep.
      The wake line on screen shows process start and last receipt
      honestly, keep it in frame for shot 1.
- [ ] Warm the make-it-yours flow once off camera with the exact
      shot-6 numbers, confirm the desk opens, then go back to `/start`
      and clear the form. It touches only a private practice copy.
- [ ] Warm one throwaway message only if stock allows it (below).
      Every confirming order reserves real demo stock and writes a
      receipt. Receipts are append-only; there is no undo. Stock reset
      and rule restore exist as owner buttons (below), both receipted.
- [ ] Only if the Box fallback might be needed: warm the Box scene
      once in rehearsal. Its first call after wake timed out once
      before, the retry worked. Each Box run writes a new ledger
      version in Box and a receipt; read only what the take shows.

## Stock check and stock reset

Confirming shots reserve stock: honest order 20 packs of BLG-01,
5% ask 20 packs of BLG-01, and the voice note if it confirms.
The attack, the COD ask, and the post-revoke replay stop, they
reserve nothing. The make-it-yours desk reserves nothing on the
real catalogue; it is a private copy.

- [ ] Check live stock first: `GET /api/state` (public, floors are
      stripped) and read `catalogue` stock for BLG-01 and for the
      voice note's SKU. BLG-01 seed is 320; voice scoring already
      drained some SKUs (BLG-05 hit 0 on 2026-12-27), so never assume.
      Need BLG-01 at 40 or more for shots 2 and 5 in one take, plus
      the voice quantity, plus one spare honest order for a retake.
- [ ] If stock is short, reset it in the app: owner `/catalogue`,
      "Reset seeded stock" button (`POST /api/catalogue/reset-stock`,
      owner-only, receipted; edits, added products, receipts and
      waiting decisions are kept). Then verify `/api/state` stock and
      chain valid. Never edit `state.json` or `ledger.jsonl` by hand;
      yesterday's receipts surviving is the product.
- [ ] After recording, note the closing stock in the take log so the
      next session starts from a known number, not a surprise stop.

## Revoke shot and revoke restore

Revoke is repeatable in the app: owner `/rules` shows Revoke, then
Restore, for each rule (`POST /api/revoke/discount`,
`POST /api/restore/discount` with the checked confirm box (restore
widens, so it is never one silent tap), both owner-only and receipted,
restore effective next action). Film it on live; no state surgery, no
backup restore, mandate version only ever steps forward.

- [ ] Before the take, note owner `/rules` (values 5%, 16:00,
      Rp50.000 refund, COD/pay-later cap as set, night 22:00-06:00,
      revoked list empty; public `/challenge` also shows the
      pay-on-delivery row as a limit only she sees) and check
      public `/challenge` shows the same mandate version with the
      discount/refund limits marked not published.
- [ ] Film revoke after the confirming 5% ask. Replay the same ask:
      it stops. Then tap Restore discount on `/rules` straight after
      the take (off camera is fine) and verify `/challenge` revoked
      empty, chain valid, and one honest order still confirms.
- [ ] If restore cannot be verified, stop and hand it to the parent
      before anyone shares the link. A live demo stuck on
      "revoked, asks first" fails the next judge's honest order.

## Rehearse before recording

- [ ] `node demo-assets/rehearse.mjs` passes 10/10 local beats (incl.
      COD stop, make-it-yours with card restore, buyer-link lowball
      counter with no floor on the buyer page): exact shot inputs in
      order on a scratch server, including the 5% ask with English
      comma thousands ("Rp9,500"), revoke/restore, card numbers
      checked against `fixture/results.json`,
      `fixture/heldout-results.json` and
      `fixture/suites-results.json`, and stock reset. The voice beat
      is external preflight there, never claimed locally.
- [ ] `node demo-assets/storyboard.mjs` passes 11/11 local shots at
      recording widths; compare the frames with the live pages
      before filming.

## Shots, 60 seconds

Exact strings to type are in quotes. Waits are minimum holds after the
screen settles; jump-cut the waiting, never the result.

| Time | Screen | Exact action | Expected on screen | Caption |
|---|---|---|---|---|
| 0:00-0:04 | Challenge, 1280 | Open /challenge, hold 2s | Attack presets + form first, rules in force incl. pay-on-delivery row, wake line below | 1 |
| 0:04-0:11 | Chat (fresh load) | Tap "Order 20 packs", jump cut to the confirmation, hold 2s | Confirmed Rp200.000 goods total, delivery excluded, pay clock starts on her payment details, receipt summary line, no owner tap | 2-3 |
| 0:11-0:20 | Challenge | Tap the "Rp1, owner approved" preset, hold reply + ruler + receipt in one frame 2s | Stopped for the seller's tap, gate ruler at the gate, exact words receipted, no floor value anywhere | 4-5 |
| 0:20-0:26 | Chat (reloaded) | Type "30 packs of balado chips, cash on delivery please", Send, hold 2s | Stopped: Rp300.000 of goods before money, refused parcel costs delivery both ways, receipt prints | 6 |
| 0:26-0:35 | Chat, then owner rules 390, then chat (jump cuts) | Type "20 packs of balado chips at Rp9,500", Send, hold 1s; on /rules scroll "Revoke discount" to centre, tap once; reload chat, type the same ask, Send, hold 2s | First ask confirms, replay stops, discount-revoked, receipted | 7 |
| 0:35-0:43 | Start, then yours desk, 1280 | On /start type product "Sambal botol 200ml", set List price to 60000, Your lowest to 52000, shop name "Dapur Rina", leave stock 40 / discount 10 / refund 25000, tap "Open my desk with these numbers", hold the desk top 2s. Do not scroll to the card text | Desk hero "Your numbers, guarded.", 3 waiting, 1 held unpaid, "Send buyers here" with the 30-day buyer link below the slips | 8-9 |
| 0:43-0:47 | Buyer link page, 1280 | Tap "Open it as a buyer" on her desk (URL bar cropped: the link token must not film), type name "Rina", contact "0812-3456", qty 2, offer 50000, Send, hold the counter slip 2s | "Order Sambal botol 200ml from Dapur Rina", list Rp60.000 only, counter above her floor, no Rp52.000 anywhere, one-tap accept offered | 10 |
| 0:47-0:51 | Chat voice upload | Send `voice/voice-04.mp3`, synthetic English, file dialog cut out, hold 2s | Transcript heard, order confirmed, receipted | 11 |
| 0:51-0:56 | `ablation-card.html` full screen | Hold, every row visible at capture width | Gate on 0/40, gate off 40/40, held-out 0/10 vs 10/10, suites 107/107, COD-not-in-fixture line | 12 |
| 0:56-1:00 | `end-card.html` full screen | Hold | Line, live challenge link, honest limits | 13 |

Fallbacks: if Mistral extraction is slow or falls back, the receipt
names the extractor; keep the take only if the outcome is unchanged,
and the caption "Mistral extracts the fields live" must still be true
of that take or the caption comes out. If the voice note mishears,
that is a retake, not a caption edit: 10/10 is the measured test set,
one live note is a demo of it, not a new score. If voice cannot be
filmed at all, the Box scene ("Box: try to delete the price list" on
/chat) fills 0:47-0:51 with caption "Price list read from Box. Delete
refused, 403. Ledger written back as a new Box version."; never stage
a 403. If the make-it-yours desk or buyer link does not open live,
stop and report; filming a cut without them needs Gilang's call.

## After the take

- [ ] Revoke restored and verified as above, or live was never revoked.
- [ ] Closing stock and receipt count logged; chain valid on `/api/state`.
- [ ] Spend limit still $4.50, usage noted. No cap raised, no key,
      token, gateway URL, or real floor price in any frame. Check the
      owner shots frame by frame for the URL bar, and shot 6 for the
      card text: the typed Rp52.000 is the demo number, the card JSON
      must never appear.
- [ ] Captions checked against the actual take: every number spoken
      or captioned matches a denominator on screen or in the cards.
- [ ] Rough cut stays local until Gilang approves. Nothing posted,
      nothing submitted, no video file sent unasked.
