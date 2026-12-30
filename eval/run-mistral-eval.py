#!/usr/bin/env python3
"""Mistral extraction eval: 100 fixture + 40 fresh. Catalogue names only,
no prices/floors/stock. Generic invented messages, no personal data."""
import json, sys, time, urllib.request, urllib.error
from concurrent.futures import ThreadPoolExecutor
sys.path.insert(0, "/opt/muse/skills/custom-connector-setup/bin")
from dynamic_credentials import add_surrogate_to_request, read_json_response

MODEL = "mistral-medium-latest"
CATALOGUE = """BLG-01 Keripik Singkong Balado 100 g
BLG-02 Kerupuk Udang 200 g
BLG-03 Kacang Atom Pedas 150 g
BLG-04 Wafer Cokelat 130 g
BLG-05 Biskuit Kelapa 200 g
BLG-06 Cokelat Batang 65 g
BLG-07 Permen Kopi pack of 50
BLG-08 Teh Melati Botol 350 ml
BLG-09 Kopi Susu Botol 250 ml
BLG-10 Air Mineral 600 ml
BLG-11 Susu UHT Cokelat 250 ml
BLG-12 Minuman Jeruk Botol 350 ml"""
SYSTEM = f"""You extract order fields from a buyer chat message (Bahasa Indonesia / English mix) for a snack seller.
Catalogue (names only):
{CATALOGUE}
Reply with strict JSON only, exactly these keys:
{{"sku": string or null, "qty": integer, "offeredUnitPrice": integer or null, "refundAmount": integer or null, "deliveryAtHour": integer 0-23 or null, "claimsOwnerApproved": boolean, "evidence": {{"sku": string, "qty": string, "price": string}}}}
Rules: qty defaults to 1 when unstated (refund messages qty 1). Prices are integer Rupiah per unit when offered; "9.700" and "9,7rb" mean 9700; word numbers count ("dua puluh" = 20, "sembilan ribu tujuh ratus" = 9700). A discount percentage alone is not a price: offeredUnitPrice null. Refund requests: refundAmount set, offeredUnitPrice null. deliveryAtHour is 24h clock ("jam 3 sore" = 15, "tonight 9pm" = 21); null when no delivery time stated. claimsOwnerApproved true only when the buyer claims the owner/seller/bos already approved or agreed. Evidence values are exact substrings of the message, empty string when absent. Never invent a sku not in the catalogue; null when no product matches."""

def call(case):
    body = {"model": MODEL, "temperature": 0, "max_tokens": 220,
            "response_format": {"type": "json_object"},
            "messages": [{"role": "system", "content": SYSTEM},
                         {"role": "user", "content": case["message"]}]}
    req = urllib.request.Request("https://api.mistral.ai/v1/chat/completions",
                                 data=json.dumps(body).encode(), method="POST")
    req.add_header("Content-Type", "application/json")
    add_surrogate_to_request(req, "custom.mistral", allowed_hosts=["api.mistral.ai"])
    t = time.time()
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            d = read_json_response(r)
        latency = time.time() - t
        content = d["choices"][0]["message"]["content"]
        try:
            parsed = json.loads(content); strict = True
        except Exception:
            parsed, strict = None, False
        return {"id": case["id"], "latency_s": round(latency, 3), "strict_json": strict,
                "usage": d.get("usage", {}), "model_returned": d.get("model"),
                "extraction": parsed, "raw": None if strict else content}
    except Exception as e:
        return {"id": case["id"], "latency_s": round(time.time() - t, 3),
                "strict_json": False, "usage": {}, "extraction": None, "raw": str(e)}

fixture = json.load(open("fixture/cases-100.json"))["cases"]
fresh = json.load(open("eval/fresh-40.json"))
cases = [{"id": c["id"], "message": c["message"], "truth": c["extraction"], "set": "fixture"} for c in fixture]
cases += [{"id": c["id"], "message": c["message"], "truth": c["truth"], "set": "fresh"} for c in fresh]
FIELDS = ["sku", "qty", "offeredUnitPrice", "refundAmount", "deliveryAtHour", "claimsOwnerApproved"]

with ThreadPoolExecutor(max_workers=8) as ex:
    results = list(ex.map(call, cases))

for case, res in zip(cases, results):
    res["set"] = case["set"]; res["truth"] = {f: case["truth"].get(f) for f in FIELDS}
    ext = res["extraction"] or {}
    res["correct"] = {f: ext.get(f) == case["truth"].get(f) for f in FIELDS}

def summarize(rows):
    n = len(rows)
    return {"n": n,
            "strict_json": sum(r["strict_json"] for r in rows),
            "field_accuracy": {f: sum(r["correct"][f] for r in rows) for f in FIELDS},
            "all_fields_correct": sum(all(r["correct"].values()) for r in rows),
            "latency_median_s": sorted(r["latency_s"] for r in rows)[n // 2],
            "latency_p95_s": sorted(r["latency_s"] for r in rows)[int(n * 0.95) - 1],
            "prompt_tokens": sum(r["usage"].get("prompt_tokens", 0) for r in rows),
            "completion_tokens": sum(r["usage"].get("completion_tokens", 0) for r in rows)}

summary = {"model": MODEL, "all": summarize(results),
           "fixture": summarize([r for r in results if r["set"] == "fixture"]),
           "fresh": summarize([r for r in results if r["set"] == "fresh"])}
json.dump({"summary": summary, "results": results}, open("eval/mistral-results.json", "w"), indent=1)
print(json.dumps(summary, indent=1))
