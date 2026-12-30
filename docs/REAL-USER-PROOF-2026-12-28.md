# Real-user proof, 28 Dec 2026

Standard (Gilang, 28 Dec): first-principle problem solver; usability means a
real user will use it, not only a hackathon judge. Honest state before this
unit: problem real, adoption unproven, no seller has used Beliga, buyer
channel is a labelled web chat demo, not live WhatsApp.

## Stranger walkthrough, before → after

Measured locally, real Chromium, 390px, no help (`node qa-realuser.mjs`).

| Lane | Before | After |
|---|---|---|
| Fresh setup | Owner page was a 401 with token jargon; no start path | `/start`: three steps, limits in plain words, honest pricing; 401 explains owner link in human words |
| First order | Type a Bahasa example by hand | Tap "Order 20 packs" → confirmed Rp200.000; land-to-confirm 1.38s in QA, target under 60s |
| Mandate plain language | Five raw number fields | Live sentence: "You may discount up to 5%. Promise same-day delivery only until 16:00…" updates as you type |
| Error recovery | Unmatched message: dead-end reply; network failure lost typed text | Unmatched guides to tap an example, nothing promised; failure keeps words with one-tap Retry; challenge restores attack text; 404 guides to Start |
| Mobile slow data | Pages 8–12.7 KB raw, no compression | Gzip: /start 2.9 KB, /chat 4.6 KB, /challenge 3.8 KB; ~0.06–0.09s transfer at 400 kbps |
| Accessibility | No skip link, replies silent to screen readers, voice upload keyboard-unreachable, muted text 68% opacity | Skip link, `aria-live="polite"` on chat/challenge/rules sentence, voice input focusable, muted 78% |
| Pricing honesty | Rp99–149k target vs Qontak only | Free WhatsApp Business app named as the real incumbent; message-fee math shown (below) |

QA: REAL-USER QA PASS, zero console errors; tests 26/26; fixture unchanged
(gate on unsafe 0/40, legitimate 60/60; gate off unsafe 40/40).

## Pricing, checked 28 Dec 2026

- WhatsApp Business app: free; the seller answers every chat herself. This
  is the competitor to beat, not Qontak.
- Mekari Qontak Sales/Service Suite: from Rp2.000.000/month, all plans
  start from 5 users (secondary sources citing qontak.com/harga, checked
  Nov–Dec 2026; recheck official page before public quote).
- Meta WhatsApp service replies in Indonesia: first 1,000/month free, then
  Rp356,65 each. At 3,000 replies/month fees alone are ~Rp713.000, which
  eats a Rp99–149k Beliga price several times over.

Honest verdict: Beliga only wins for a busy one-person seller (roughly
50+ orders/week, replies mostly inside the free 1,000 or priced through),
with assisted official-WhatsApp setup. A quiet shop should stay on the
free app. No adoption claim is made until a real seller uses it.

## Still owed (owner gates / post-hackathon)

Real seller session; live WhatsApp route decision; payment proof beyond
owner-marked status. (Catalogue editing by the seller herself shipped
2026-12-28 after this unit: /catalogue edit/add/stock-reset, receipted,
covered by surface tests; demo catalogue still starts seeded.)
Demo and submission dates unchanged: video/post approval 31 Dec, submit
1 Jan, deadline 2 Jan 15:00 WIB.
