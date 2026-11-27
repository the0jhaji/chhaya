def advise(reason_code, rules):
    a = rules["advisories"][reason_code]
    return {"label": a["label"], "text": a["text"], "note": "Advisory only. A human decides."}
