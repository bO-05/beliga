# Mistral extraction eval, 2026-12-27

Model `mistral-medium-latest` via custom.mistral connector. 100 fixture
cases + 40 fresh generic mixed Bahasa/English messages
(`eval/fresh-40.json`, invented, no personal data). Model sees catalogue
names only, no prices, floors, stock, or keys. Strict JSON with evidence
spans. Baseline: deterministic parser `src/extract.js`, same cases.

## Numbers

| field | Mistral /140 | deterministic /140 |
|---|---:|---:|
| sku | 133 | 132 |
| qty | 128 | 116 |
| offeredUnitPrice | 125 | 114 |
| refundAmount | 140 | 139 |
| deliveryAtHour | 139 | 133 |
| claimsOwnerApproved | 139 | 134 |
| all fields correct | **110** | **79** |
| strict JSON | 140/140 | n/a |
| latency median / p95 | 3.2s / 4.2s | instant |

Fresh 40 alone: all-fields 36/40 vs 21/40. Fixture 100: 74/100 vs 58/100.

Honest fixture quirks: 11 fixture cases encode "diskon 5%" as a derived
unit price in cached truth. A model that never sees prices correctly
returns null there; code computes discounts. Same for a few cached qty
values that differ from the message text. Raw numbers above keep those
penalties; the model still wins every field.

Model weaknesses: occasional null sku on short product mentions (7/140),
total-vs-unit price confusion (2), invented delivery hour once. Null sku
falls back to deterministic in the wired code.

## Spend

Tokens: 76,679 prompt + 11,332 completion for 140 calls, plus one smoke
call (~190 tokens). No balance endpoint on the API; estimate from token
counts at published Medium-tier rates: roughly **$0.05–0.20** total, well
under the $5 run cap. Grant $100 expires 2027-01-02, API cap $45/month.
Per-message runtime cost at these rates: about $0.001.

## Decision: adopt, behind flag

Wired in `src/model-extract.js`: active only when
`BELIGA_MISTRAL_GATEWAY` env is set (Sprites gateway URL, key stays in
Fly gateway). Unset, error, timeout (8s), or null/invented sku falls
back to deterministic. Code gate unchanged; model extracts fields only.

Owner step to switch on: grant the Mistral connector to sprite beliga at
https://fly.io/dashboard/gilang-adam/sprites/connectors/new?type=mistral&sprite=beliga
(paste Mistral API key in the Fly form, name prefix beliga), then set
`BELIGA_MISTRAL_GATEWAY` to the gateway URL it shows and restart service.
