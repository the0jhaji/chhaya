import re
from datetime import datetime, timedelta, timezone
from .impact import impact

FMT = "%Y-%m-%dT%H:%M:%SZ"
DISCLAIMER = "Advisory only. Shows what CAN observe a site, not what IS observing."

def _dt(s):
    return datetime.strptime(s, FMT).replace(tzinfo=timezone.utc)

def _reply(intent, text, data=None):
    return {"intent": intent, "answer": text, "data": data or {},
            "source": "engine", "grounded": True, "disclaimer": DISCLAIMER}

def answer(question, result):
    q = question.lower()
    gen = _dt(result["generated_utc"])
    end_h = gen + timedelta(hours=result["hours"])
    imp = result.get("impact")
    if not imp:
        imp = impact(result)

    m = re.search(r"\b(\d{1,2})[:.](\d{2})\b", q)
    if m:
        hh, mm = int(m.group(1)), int(m.group(2))
        if hh > 23 or mm > 59:
            return _reply("time", "That time is not valid. Use HH:MM, for example 05:00.")
        offset = 330 if re.search(r"\bist\b", q) else 0
        t = gen.replace(hour=hh, minute=mm, second=0, microsecond=0) - timedelta(minutes=offset)
        while t < gen:
            t += timedelta(days=1)
        if t > end_h:
            return _reply("time", "That time is outside the analysed window.")
        hits = []
        for w in result["windows"]:
            u = timedelta(seconds=w.get("uncertainty_s", 0))
            if _dt(w["start_utc"]) - u <= t <= _dt(w["end_utc"]) + u:
                hits.append(w)
        label = t.strftime("%d %b %H:%M UTC")
        if not hits:
            return _reply("time", f"At {label} no modelled sensor access window overlaps this site.")
        parts = [f"{h['satellite']} ({h['sensor']}): {h['advisory']['label']}" for h in hits]
        return _reply("time", f"At {label}: " + "; ".join(parts) + ".", {"windows": hits})

    if re.search(r"how many|count|number of|passes", q):
        return _reply("count",
            f"In {imp['hours_analysed']} hours: {imp['optical_passes']} optical passes "
            f"({imp['optical_usable_under_forecast_cloud']} usable under forecast cloud), "
            f"{imp['sar_passes']} SAR passes, {imp['rf_sensing_passes']} RF-sensing passes.", imp)
    if re.search(r"score", q):
        return _reply("score", f"The exposure score is {result['exposure_score']} out of 100.")
    if re.search(r"quiet|safe|blind|no access|hidden", q):
        nw = result.get("next_quiet_window")
        if not nw:
            return _reply("quiet", "No window without effective sensor access in the analysed period.")
        return _reply("quiet", f"Next window with no effective sensor access: {nw['start_utc']} to {nw['end_utc']}.", nw)
    if re.search(r"next|high|exposed|exposure|watch", q):
        n = result.get("next_high_exposure_utc")
        return _reply("next_high", f"Next high-exposure window starts at {n}." if n
                      else "No high-exposure window in the analysed period.")
    return _reply("help", "Try: 'next quiet window', 'how many passes', 'exposure score', "
                          "'next exposure', or 'am I exposed at 05:00 IST?'")
