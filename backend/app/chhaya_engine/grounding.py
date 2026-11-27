import re

def _ints(text):
    return {int(x) for x in re.findall(r"\d+", text)}

def check_brief(brief, payload_json):
    """Every number in the brief must appear somewhere in the engine JSON.
    This is a coarse check, not proof of correctness."""
    bad = sorted(_ints(brief) - _ints(payload_json))
    return {"grounded": not bad, "unsupported_numbers": bad}

def template_brief(result):
    """Rule-based fallback if the LLM fails or is not grounded."""
    lines = [f"Exposure score (next {result['hours']} h): {result['exposure_score']}/100."]
    nw = result.get("next_quiet_window")
    if nw:
        lines.append(f"Next window with no effective sensor access: {nw['start_utc']} to {nw['end_utc']}.")
    for w in result["windows"][:3]:
        lines.append(f"{w['satellite']} ({w['sensor']}) {w['start_utc']}: {w['advisory']['label']}.")
    lines.append("Advisory only. Confidence labels apply.")
    return "\n".join(lines)
