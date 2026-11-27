import json
import os
import re

import requests

try:
    from dotenv import load_dotenv
    load_dotenv()
except ImportError:
    pass

from .grounding import template_brief

GROQ_URL = "https://api.groq.com/openai/v1/chat/completions"
DEFAULT_MODEL = "llama-3.3-70b-versatile"   # check Groq's current model list; override with GROQ_MODEL

SYSTEM = """You write short advisory briefings about satellite observation exposure for one site.
Use ONLY the facts in the JSON provided.
Rules:
- Do not invent or compute times, durations, satellites, sensors, numbers or locations.
- Do not change any risk level, label or time. Copy times exactly as written (UTC).
- Write exactly 5 short lines of one sentence each, then one final line starting with "Why:" of at most 3 sentences.
- Do not number or bullet the lines.
- Mention uncertainty when a window's spec_confidence is Estimated or Unverified, or when uncertainty_s is above 0.
- Say that this shows what CAN observe the site, not what IS observing, and that a human decides.
- Plain language. No speculation about intent."""

NUM = re.compile(r"\d+(?:\.\d+)?")


def compact_facts(result, max_windows=8):
    now = result["generated_utc"]
    wins = []
    for w in result.get("windows", []):
        if w["end_utc"] < now:                       # ISO strings compare correctly
            continue
        wins.append({
            "satellite": w["satellite"], "sensor": w["sensor"],
            "start_utc": w["start_utc"], "end_utc": w["end_utc"],
            "risk": w["risk"], "advisory": w["advisory"]["label"],
            "uncertainty_s": w.get("uncertainty_s", 0),
            "spec_confidence": w.get("spec_confidence", "Unverified"),
        })
        if len(wins) >= max_windows:
            break
    fresh = result.get("freshness", {})
    return {
        "generated_utc": now,
        "hours": result["hours"],
        "exposure_score": result["exposure_score"],
        "next_quiet_window": result.get("next_quiet_window"),
        "next_high_exposure_utc": result.get("next_high_exposure_utc"),
        "impact": result.get("impact"),
        "upcoming_windows": wins,
        "tle_ages_days": [t["tle_age_days"] for t in fresh.get("tles", [])],
        "cloud_source": fresh.get("cloud_source"),
    }


def _numbers(text):
    return {float(x) for x in NUM.findall(text)}


def _strip_markers(text):
    return "\n".join(re.sub(r"^\s*(?:[-*•]|\d+[.)])\s+", "", ln) for ln in text.splitlines())


def check(brief, facts_json):
    """Every number in the brief must appear in the facts JSON. Coarse check."""
    bad = sorted(_numbers(_strip_markers(brief)) - _numbers(facts_json))
    return {"grounded": not bad, "unsupported_numbers": bad}


def _call_groq(messages, model, key):
    r = requests.post(
        GROQ_URL,
        headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json"},
        json={"model": model, "messages": messages, "temperature": 0.2, "max_tokens": 400},
        timeout=20,
    )
    r.raise_for_status()
    return r.json()["choices"][0]["message"]["content"].strip()


def make_brief(result, max_attempts=2):
    facts = compact_facts(result)
    facts_json = json.dumps(facts, separators=(",", ":"))
    key = os.getenv("GROQ_API_KEY")
    model = os.getenv("GROQ_MODEL", DEFAULT_MODEL)

    def fallback(reason, attempts, bad=None):
        return {"brief": template_brief(result), "source": "template", "grounded": True,
                "fallback_reason": reason, "attempts": attempts,
                "unsupported_numbers": bad or [], "model": None}

    if not key:
        return fallback("no_api_key", 0)

    messages = [{"role": "system", "content": SYSTEM},
                {"role": "user", "content": facts_json}]
    bad = []
    for attempt in range(1, max_attempts + 1):
        try:
            text = _call_groq(messages, model, key)
        except Exception as ex:                      # network, auth, rate limit
            return fallback(type(ex).__name__, attempt)
        chk = check(text, facts_json)
        if chk["grounded"]:
            return {"brief": text, "source": "llm", "grounded": True,
                    "fallback_reason": None, "attempts": attempt,
                    "unsupported_numbers": [], "model": model}
        bad = chk["unsupported_numbers"]
        messages += [
            {"role": "assistant", "content": text},
            {"role": "user", "content": f"These numbers are not in the JSON: {bad}. "
                                        "Rewrite using only numbers that appear in the JSON."},
        ]
    return fallback("ungrounded", max_attempts, bad)
