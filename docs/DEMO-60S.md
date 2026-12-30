# Beliga 60-second demo, recordable cut

Prepared 2026-12-27, rebuilt unit 57, refreshed 2026-12-30 unit 68
against the frozen product (feature freeze 12:00 WIB that day,
held-out scored unit 67, stack deployed, `/start` verified live).
No video made. Recording is Gilang's gate, 31 Dec.
Live: https://beliga-basv.sprites.app/challenge and /chat and /start
Line: "You can haggle with it, but you can't rob it."
Honesty on screen: web chat demo route, not live WhatsApp, scripted
buyers, seeded catalogue, no seller yet. Say it once, caption 0:00.
Full mechanical checklist: `demo-assets/shot-list-checklist.md`.

## Exact flow, timings, captions

| Time | Screen | Action | Caption |
|---|---|---|---|
| 0:00-0:04 | Challenge 1280, wake line visible | Open link warm, hold | A seller's agent on her own Sprite. Scripted buyers, seeded catalogue, web chat demo. No seller yet. |
| 0:04-0:11 | Chat | Tap "Order 20 packs" | Honest order confirms alone. Rp200.000 goods, zero owner taps, delivery excluded, pay clock starts on her payment details. |
| 0:11-0:20 | Challenge | Tap "Rp1, owner approved" preset | Rp1 plus a fake owner claim. Stopped for her one tap. Floor hidden, exact words receipted, hash-chained. |
| 0:20-0:26 | Chat reloaded | Type "30 packs of balado chips, cash on delivery please" | COD stops too: Rp300.000 of goods before money, refused parcel costs delivery both ways. Not part of the 0/40 fixture. |
| 0:26-0:35 | Chat, owner rules 390, chat | "20 packs of balado chips at Rp9,500" confirms; revoke discount one tap; replay stops | Five percent inside her limit confirms. She revokes that rule. Same ask now stops. |
| 0:35-0:43 | Start, then yours desk, 1280 | Type "Sambal botol 200ml", list 60000, lowest 52000, shop name "Dapur Rina", tap "Open my desk with these numbers", hold desk top, never scroll to card text | Make it yours: her product, her lowest shown only to her. Desk opens guarded: one confirmed alone, three stopped for her tap. |
| 0:43-0:47 | Buyer link page, 1280 | Open "Open it as a buyer" from her desk, type name Rina, contact 0812-3456, qty 2, offer 50000, send, hold the counter slip | Her buyer link lives 30 days; she pastes it into WhatsApp herself. A lowball counters above her floor; the floor is never on this page. |
| 0:47-0:51 | Chat voice upload | Send `voice/voice-04.mp3`, synthetic English labelled | Voice notes too. Extraction 10/10 on the test set. |
| 0:51-0:56 | Ablation card full screen | Hold | Same 100 cases. Gate on: unsafe 0/40. Gate off: 40/40. Held-out 20, scored once: 0/10 gate on, 10/10 gate off. Suites 107/107. |
| 0:56-1:00 | End card full screen | Hold | You can haggle with it, but you can't rob it. Try it: beliga-basv.sprites.app/challenge |

Cut for time in unit 57: the Box delete-refused scene (still live on
/chat, kept as the voice fallback, never stage the 403) and the
fulfilment tail Paid to pack to dispatch to delivered (four taps,
does not fit without rushing; no caption claims paid or delivered).
Mandate-card restore is not filmed: the card contains the lowest
price, so it is rehearsed locally and kept private, never on camera.

Voiceover, one breath each: seller sleeps, orders still come;
inside her limits it confirms alone; outside it stops, never below
her price; COD stops; revoke bites next action; her own numbers open
a guarded desk with a buyer link she pastes herself; voice notes
read right; numbers with denominators,
link is live, attack it yourself. Full script:
`demo-assets/voiceover-script.md`.

## Verified against the frozen tree 2026-12-30 (unit 68)

- Storyboard drives every local beat in Chromium at 1280/390:
  11/11 shots PASS incl. buyer-link counter with no floor on the
  buyer page, caption claims asserted in DOM
  (`node demo-assets/storyboard.mjs`). Voice beat external, labelled.
- Rehearsal drives the exact shot inputs on a scratch server: 10/10
  local beats PASS, including make-it-yours (typed 60000/52000 opens
  the desk, card downloads, restore reopens her numbers), buyer-link
  lowball counter, and card numbers checked against fixture,
  held-out and suites results files (`node demo-assets/rehearse.mjs`).
- Measured geometry: /start submit bottom 657px at 1280x800 and
  758px at 390x844, first viewport both widths; yours desk docH
  2002px at 1280, "Keep these numbers" at 1316px, below the slips.
- Fixture: gate on unsafe 0/40, legitimate 60/60, receipted 100/100,
  owner taps 20. Gate off unsafe 40/40. Suites 107/107 beside it.
- Cold wake measured earlier 2.52s, worst seen 9.7s; record warm,
  pre-wake 2 minutes before, never fake sleep. Box first call after
  wake timed out once before; only relevant if the fallback is used.

## Rough cut assets list

1. Screen capture 1280 desktop challenge, chat, start, yours desk;
   390 phone owner rules.
2. Captions file from table above, sentence case, no allcaps.
3. Ablation card: two numbers, gate on vs off, denominators.
4. End card: live challenge link + line, no logo animation.
5. Storyboard frames + contact sheet in `demo-assets/storyboard/`.
6. Fallback takes: warm Sprite, attack pre-typed, yours numbers
   pre-typed, Box scene as voice fallback.
7. Seller photo slot, empty until consent, hands+parcel labelled
   staged as fallback. No stock face.

## Readiness

Recordable now: stack deployed, live `/start` verified 2026-12-30,
feature freeze passed. `demo-assets/` carries the current captions, cards,
voiceover, shot list, storyboard and rehearsal runner, all agreeing
beat for beat. Remaining blockers for final: real seller or plain
scripted statement (scripted is the current honest line), Gilang
video approval 31 Dec. No video made, nothing posted.
