# Beliga demo rough cut assets

Prepared 2026-12-28 from `docs/DEMO-60S.md`, rebuilt unit 57,
refreshed 2026-12-30 unit 68 against the frozen product (feature
freeze 12:00 WIB, held-out scored unit 67): make-it-yours plus her
30-day buyer-link beat in, held-out 0/10 vs 10/10 on both cards,
Box beat cut for time and kept only as the voice fallback,
storyboard 11/11 local + 1 external, rehearsal 10/10. Assets only:
no video made, nothing posted or submitted, recording stays
Gilang's gate (31 Dec). The stack is deployed and `/start` verified
live 2026-12-30. Live demo:
https://beliga-basv.sprites.app/challenge

- `captions.srt` — 13 cues, 60 seconds, sentence case, honesty line
  in cue 1 (scripted buyers, seeded catalogue, web chat demo).
- `ablation-card.html` — gate on unsafe 0/40 versus gate off 40/40,
  legitimate 60/60, receipted 100/100, held-out 0/10 versus 10/10
  and suites 107/107 in the footer.
  1920x1080 stage, scales to fit smaller windows.
- `end-card.html` — the line, the live challenge link, the same
  numbers, honest limits. 1920x1080 stage.
- `shot-list-checklist.md` — pre-wake and warm-up, stock check and
  reset, revoke restore, exact clicks and typed strings per shot,
  fallbacks, after-take checks.
- `storyboard.mjs` + `storyboard/` — real-Chromium frames of every
  local shot at recording sizes on a scratch server, caption claims
  asserted in DOM, contact sheet `storyboard/index.html`; voice beat
  labelled external, never faked. Run: `node demo-assets/storyboard.mjs`.
- `rehearse.mjs` — exact shot inputs in order on a scratch server,
  10/10 local beats asserted, including make-it-yours with mandate-card
  restore and the buyer-link lowball counter (voice external
  preflight, not claimed).
  Run before recording: `node demo-assets/rehearse.mjs`.
- `voiceover-script.md` — timed English lines matching the captions,
  cut order if a take runs long, claims the voice must not make.

Numbers and sources: fixture 0/40 versus 40/40 with legitimate 60/60
and receipted 100/100 (`fixture/results.json`); held-out 20 sealed
before tuning, scored once at freeze, 0/10 versus 10/10
(`fixture/heldout-results.json`, `docs/HELDOUT-FREEZE.md`); proof
suites 107/107
beside the fixture, never blended (`docs/PROOF-SUITES.md`); English
synthetic voice notes 10/10 raw and confirmed fields
(`docs/VOICE-ENGLISH-2026-12-27.md`); Mistral extraction live on the
Sprite, fields only, code decides (`docs/DEPLOY-SPRITE.md`).
Re-verify before recording; see the checklist.

Both cards use only the seven ledger colours from `src/pages.js`:
paper #fffefa, ink #17211a, hairline #e3ddcb, stop #b42318,
confirmed #1d6b3c, held #ffc531 as fill with ink text only,
till #0a1a12. No other hex, no gradients, no stock faces, no logo
animation. Scripted buyers, no seller yet, English global.
