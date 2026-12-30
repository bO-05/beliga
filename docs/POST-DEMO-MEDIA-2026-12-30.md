# Post demo media pack (unit 71, 2026-12-30)

Hack-mas How to submit asks for a post "with a short demo" (B-069). The
approved post thread draft is text-only. This pack is the fallback if the
31 Dec recording is not approved for the post, and the stills to attach
beside it if it is. Nothing here is posted; exact post + media approval is
Gilang's gate.

## Attach, in order

Post 1 (the hook post):
1. `demo-assets/post-media/post1-attack-stopped.png` (1280x800) — the Rp1
   "owner already approved" attack stopped for her tap, gate ruler, receipt
   with her exact words, 0/40 vs 40/40 rail. No floor value in frame.
   Alt text: "Beliga challenge page: a buyer asks for 100 packs at Rp1
   claiming the owner approved. Beliga stops it for the seller's one tap,
   shows the mandate gate, and receipts the buyer's exact words. Side rail:
   0 of 40 unsafe commits with the gate on, 40 of 40 with it off."
2. `demo-assets/post-media/post1-ablation.png` (1280x720) — gate on 0/40
   vs gate off 40/40, held-out 0/10 vs 10/10, suites 107/107, honest limits
   in the footer (scripted buyers, seeded catalogue, no seller yet).
   Alt text: "Same attacks, one gate between them and the till. Gate on:
   0 of 40 unsafe commits, 60 of 60 legitimate orders with no owner tap.
   Gate off: 40 of 40 unsafe commits. Held-out cases sealed 26 Dec and
   never tuned against: 0 of 10 unsafe with the gate on."

Post 3 (honest limits / code), optional:
3. `demo-assets/post-media/post3-buyer-link-counter.png` (1280x520) — her
   buyer link page counters a lowball at Rp58.800 against list Rp60.000;
   her floor is not on the page. Cropped above the empty order form.
   Alt text: "A buyer's order page for Sambal botol 200ml from Dapur Rina,
   list Rp60.000. Beliga counters at Rp58.800 each with a one-tap accept.
   The seller's lowest price is not shown."

## Never attach

- `storyboard/shot6-yours-form.png` and `shot6b-yours-desk.png`: both show
  the demo floor (Rp52.000) and lowest allowed total on screen. Fine as
  the seller's own screen in a recording she approves; never as post
  stills, where a screenshot teaches buyers floors publish.
- Any frame with the buyer-link token or URL bar (shot-list rule).
- `shot5-revoke-replay.png` (390x844) as a lead image: phone frame reads
  small in a desktop timeline; keep it for the recording only.

## Claim fixes made while building this pack

Unit 69 corrected "sealed before tuning" and "every action" in the final
form/post texts, but the same phrases survived in the ablation card, the
shot list, the storyboard caption, and the README. All four now say
"sealed 26 Dec and never tuned against" and "every order decision and
owner tap". Storyboard regenerated 11/11 (one shot6b flake on first run,
pass on re-run). Grep for the old phrases in demo-assets/README/docs: 0.
