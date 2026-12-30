# Repo public-readiness, 28 Dec 2026

The submission form requires a public GitHub repo. This unit proves the
repo can go public as-is; publishing itself stays Gilang's exact-approval
gate. Nothing was pushed or posted.

## Leak scan, full history

`node tools/leak-scan.mjs` scans every unique blob in git history for
private keys, bearer/sk/Fly/AWS/GitHub token shapes, secret assignments,
long owner-token values, personal emails, Indonesian phone numbers,
token-bearing URLs, and env values. It prints pattern names and locations
only, never matched values, and exits 1 on any hit.

Result 28 Dec 2026: 20 commits, 124 unique blobs, 0 hits. Control: the
same scanner on a throwaway repo with a planted fake key reported the hit
and exited 1, value not printed.

Checked separately, not by pattern alone:

- The three `BELIGA_OWNER_TOKEN` assignments in test/QA files are short
  test dummies (8–16 chars); none equals the real owner token (compared
  by value in a script that printed only match/no-match).
- Commit author is Gilang Adam with his public email; that is the
  identity the submission form already names.
- `.env.example` holds names only. Held-out sealed file is gitignored and
  absent from a fresh clone; only its hash is published.
- Largest blob in history is 146 KB (eval results). No binaries, no
  voice media, no seller data.

## Clean-clone proof

Fresh `git clone` to a clean directory, zero dependencies, Node 20+:

- `npm test`: 31/31 pass.
- `npm run fixture`: gate on unsafe 0/40, legitimate 60/60, receipted
  100/100; gate off unsafe 40/40.
- `npm run suites`: 107/107 (stateful 19, fault 28, challenge 43,
  ledger 17).
- Reruns dirty only the `date` field of the two results JSON files;
  every number reproduces.

## README claim audit

Fixed stale claims found by reading README against code: test count
30 → 31, suites command added, extraction described as a stub replaced
with the live Mistral path plus deterministic fallback, connectors
(Box/Pinecone/Deepgram) documented, live challenge link added. Honest
limits section unchanged and still true: demo chat route, not live
WhatsApp; scripted buyers; seeded catalogue; no seller yet.

## Remaining before publish (owner gate)

1. Gilang exact approval to create/publish the public repo.
2. Re-run `node tools/leak-scan.mjs` on the final freeze commit.
3. Fill the repo link into the submission draft and post draft.

## Re-run 29 Dec 2026 (prep pulled forward, Gilang approval for prep only)

HEAD 08e8502, tree clean at start. Fresh clone to scratch:
`node tools/leak-scan.mjs` 67 commits, 481 unique blobs, 0 hits
(scanner skips binary blobs and its own pattern-definition files;
tracked storyboard PNGs are seeded-demo frames, not text-scanned).
Tracked-text pattern grep clean. `npm run verify` in clone: tests
61/61, fixture gate on 0/40 + 60/60 receipted 100/100, gate off 40/40,
suites 107/107; rerun dirties only the `date` field of the two results
JSON files. Boot in clone: / 303, /start /chat /challenge /try
/stopped 200, /rules /receipts 401 without owner token. Sealed
held-out absent from clone (hash d5f4fa35... only, content unread).
89 tracked files, history 26-29 Dec 2026, author Gilang Adam,
LICENSE MIT and .env.example names-only present.

README audit fixes this run: test count 59 -> 61, start routes,
decision-first desk + completable money slip description, /stopped,
synthetic voice labelled in honest limits. No seller, no live
WhatsApp, scripted buyers: already stated, still true.

Publish path: full history. It is clean (0 hits), entirely in-window
(26 Dec onward, the compliance proof), and commit messages carry the
loop story. A fresh single-commit squash would throw away that proof
for no safety gain. Re-run scan + verify on the freeze commit before
publishing; held-out content publishes only after 30 Dec scoring
freezes. Publishing itself remains Gilang's exact-approval gate.
