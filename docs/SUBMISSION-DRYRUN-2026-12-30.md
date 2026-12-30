# Submission dry run — 30 Dec 2026, unit 69 (post-freeze)

Purpose: prove the submission surface end to end before Gilang's gates
(repo public / post / form / recording 31 Dec, submit target 1 Jan
10:00 WIB). Nothing published, posted, or submitted in this unit.

## Snapshot publish route: proven locally

`git archive HEAD` (commit 338c779) extracted to a clean directory
with no `.git`:

- 103 files, 2.9 MB. Sealed held-out content absent (only
  `fixture/heldout-results.json` with seal hash and scores), voice
  MP3s absent, `data/` absent, `.env.example` names only, all values
  empty (length-checked).
- `npm run verify` from the snapshot, zero dependencies, no install:
  tests 72/72, fixture gate on 0/40 unsafe + 60/60 legitimate,
  gate off 40/40, suites 107/107. Wall time 4.5 s.
- `npm start` from the snapshot boots; `/`, `/start`, `/chat`,
  `/challenge`, `/try`, `/stopped`, `/rules`, `/receipts` all 200
  locally (owner pages are token-gated on the live Sprite, open in a
  local boot with no owner token set — judge-local behaviour, stated
  here so nobody mistakes it for the live posture).

So the snapshot route works if Gilang picks it. What it loses versus
full history: the in-window commit history (97 commits, 26–30 Dec)
that proves the app was built during Hack-mas. Full history leak
scan re-run this unit: 97 commits, 687 unique blobs, 0 hits.
Evidence for his choice, not a decision: history is the stronger
compliance proof and is leak-clean; snapshot is the proven fallback
if the history route stalls.

## Judge cold-start path, timed live

Live https://beliga-basv.sprites.app, 30 Dec ~14:25 WIB:

- First `/start` hit: 200 in 7.0 s (Sprite waking).
- Warm: `/start` 3.8 s, `/challenge` 1.3 s, `/try` 1.6 s,
  `/stopped` 1.4 s. All 200.

Bark B-068 (S2, open): a judge's first click can take ~7 s and warm
pages still take 1.3–3.8 s. No code change post-freeze for this;
mitigation is operational — warm the Sprite (open `/start` and
`/challenge`) right before recording on 31 Dec and right before
posting/submitting on 1 Jan, so the first public clicks land warm.
Do not claim fast anywhere in copy; no copy currently does.

## Claim check against final texts

Form/post drafts in `~/workspace/fly-hackmas/SUBMISSION-PREP-2026-12-27.md`
(final exact texts section) re-read against this dry run: fixture
0/40 + 60/60, gate off 40/40, held-out 0/10 + 10/10 scored once,
30-day buyer link pasted by seller herself, connectors Box/Pinecone/
Deepgram/Mistral, honest limits (demo chat not live WhatsApp, seeded
catalogue, scripted buyers, no seller yet) — all still true.
Repo link in drafts is the target name only; it must resolve public
before posting or submitting, per the draft's own note.

## Remaining, all Gilang gates

1. Publish-route choice (snapshot / hybrid / laptop push), then repo
   public exact approval.
2. Post exact text, form exact text.
3. Recording 31 Dec (warm Sprite first, per B-068).
4. Submit 1 Jan 10:00 WIB target, hard deadline 2 Jan 15:00 WIB.

Spend $0 this unit, cap $4.50, est. usage ~$0.16. Scores unchanged:
cold seller/art under 85 both, no pass claimed.
