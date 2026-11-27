import json, time
from pathlib import Path

CACHE = Path(__file__).resolve().parent.parent / "data" / "cache"
CACHE.mkdir(parents=True, exist_ok=True)

def read(key, max_age_s=None):
    p = CACHE / f"{key}.json"
    if not p.exists():
        return None
    age = time.time() - p.stat().st_mtime
    if max_age_s is not None and age > max_age_s:
        return None
    return {"data": json.loads(p.read_text()), "age_s": age}

def write(key, data):
    (CACHE / f"{key}.json").write_text(json.dumps(data))
