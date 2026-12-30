# English-global voice notes, 2026-12-27

Synthetic, labelled: 10 buyer voice notes generated with ElevenLabs
(eleven_flash_v2_5, free tier, ~130 credits each, ~1,300 total, no payment),
varied English voices (American, Australian, Indian, British, neutral,
New Zealand, Arabic-accented). Scripts in voice/README.md, audio in
voice/voice-01..10.mp3 (gitignored media), generation record
voice/generation.json, scores voice/results.json.

Structure mirrors the earlier 10: five mid-note quantity corrections
(1, 3, 5, 7, 9), size-vs-quantity trap (6: 600 ml, qty 100), past-stock
order (8: 50 chocolate bars, stock 18, 5% ask), delivery ask (10).

## Scores, live Sprite path (POST /api/voice-note?scripted=1)

Run 1, Deepgram nova-3 pinned language=id: raw extraction **8/10**
(sku+qty). Failures were transcription, not extraction: "wafer" heard as
"wyver" (note 2, sku null), note 7 lost its first clause entirely.
File: voice/results-run1-language-id.json.

Fix: nova-3 language=multi with language_hint=en and id (55-language
multilingual model, includes English and Indonesian), redeployed,
service restarted, spend limit $4.50 unchanged ($0.02 estimated).

Run 2, same 10 files: raw extraction **10/10**, confirmed-fields **10/10**
(no field needed an owner edit). Orders: 7 confirmed inside mandate,
3 stopped on stock: note 8 by design, notes 9 and 10 because run 1 had
already reserved that stock. Receipts 32-51 across both runs, chain valid.

Honest limits: synthetic studio voices, not real buyers in noise; the
corrections are scripted; quantities were scaled down from the earlier
set so scoring would not drain demo stock, and two scoring runs still
reserved real demo stock (BLG-05 now 0, BLG-09 12, BLG-12 18 at last check).
