import json
import os
import threading
import time
from pathlib import Path
from typing import Any
import requests

CACHE_DIR = Path(__file__).resolve().parent.parent / "data" / "cache" / "spacetrack"
CACHE_DIR.mkdir(parents=True, exist_ok=True)

TLE_HISTORY_DIR = Path(__file__).resolve().parent.parent / "data" / "cache" / "tle_history"
TLE_HISTORY_DIR.mkdir(parents=True, exist_ok=True)

# Space-Track API allows max 30 req/min; enforce minimum 2.5s interval
_RATE_LIMIT_INTERVAL_S = 2.5
_last_request_time = 0.0
_lock = threading.Lock()


def get_tle_history_path(norad_id: int | str) -> Path:
    return TLE_HISTORY_DIR / f"{norad_id}.jsonl"


def append_to_tle_history(norad_id: int | str, records: list[dict[str, Any]]) -> int:
    """Appends records to tle_history/{norad}.jsonl, deduplicating by epoch. Returns new records count."""
    p = get_tle_history_path(norad_id)
    existing_epochs = set()
    if p.exists():
        for line in p.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if not line:
                continue
            try:
                row = json.loads(line)
                if "epoch" in row:
                    existing_epochs.add(row["epoch"])
            except Exception:
                continue

    new_count = 0
    with open(p, "a", encoding="utf-8") as f:
        for r in records:
            epoch = r.get("epoch")
            if epoch and epoch not in existing_epochs:
                f.write(json.dumps(r) + "\n")
                existing_epochs.add(epoch)
                new_count += 1
    return new_count


def load_local_tle_history(norad_id: int | str) -> list[dict[str, Any]]:
    """Loads all archived TLE records for a NORAD ID, sorted by epoch."""
    p = get_tle_history_path(norad_id)
    if not p.exists():
        return []
    records = []
    for line in p.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line:
            continue
        try:
            records.append(json.loads(line))
        except Exception:
            continue
    records.sort(key=lambda r: r.get("epoch", ""))
    return records


class SpaceTrackClient:
    BASE_URL = "https://www.space-track.org"
    LOGIN_URL = f"{BASE_URL}/ajaxauth/login"
    QUERY_URL = f"{BASE_URL}/basicspacedata/query"

    def __init__(self, username: str | None = None, password: str | None = None):
        self.username = username or os.getenv("SPACETRACK_USER")
        self.password = password or os.getenv("SPACETRACK_PASS")
        self.session: requests.Session | None = None

    def is_configured(self) -> bool:
        return bool(self.username and self.password)

    def _wait_rate_limit(self) -> None:
        global _last_request_time
        with _lock:
            now = time.time()
            elapsed = now - _last_request_time
            if elapsed < _RATE_LIMIT_INTERVAL_S:
                time.sleep(_RATE_LIMIT_INTERVAL_S - elapsed)
            _last_request_time = time.time()

    def _authenticate(self) -> bool:
        if not self.is_configured():
            return False
        self._wait_rate_limit()
        try:
            self.session = requests.Session()
            res = self.session.post(
                self.LOGIN_URL,
                data={"identity": self.username, "password": self.password},
                timeout=15,
            )
            return res.status_code == 200 and "set-cookie" in res.headers.get("Set-Cookie", "").lower() or bool(self.session.cookies)
        except Exception:
            self.session = None
            return False

    def fetch_gp_history(
        self,
        norad_id: int | str,
        start_date: str,
        end_date: str,
        cache_max_age_s: int = 86400 * 7,
    ) -> dict[str, Any]:
        """Queries gp_history for a norad_id between start_date and end_date (YYYY-MM-DD).

        Honours rate limits, checks disk cache, and updates local TLE history.
        """
        cache_key = f"{norad_id}_{start_date}_{end_date}"
        cache_file = CACHE_DIR / f"{cache_key}.json"

        # Check disk cache
        if cache_file.exists():
            try:
                cached = json.loads(cache_file.read_text(encoding="utf-8"))
                age = time.time() - cache_file.stat().st_mtime
                if age <= cache_max_age_s:
                    return {"status": "ok", "source": "CACHED", "data": cached}
            except Exception:
                pass

        if not self.is_configured():
            # If disk cache exists even if older, use it as fallback
            if cache_file.exists():
                try:
                    cached = json.loads(cache_file.read_text(encoding="utf-8"))
                    return {"status": "ok", "source": "CACHED-STALE", "data": cached}
                except Exception:
                    pass
            return {
                "status": "unavailable",
                "source": "UNAVAILABLE",
                "reason": "historical data unavailable: SPACETRACK credentials not configured",
                "data": [],
            }

        try:
            if not self.session:
                if not self._authenticate():
                    return {
                        "status": "unavailable",
                        "source": "UNAVAILABLE",
                        "reason": "historical data unavailable: Space-Track authentication failed",
                        "data": [],
                    }

            self._wait_rate_limit()
            url = (
                f"{self.QUERY_URL}/class/gp_history/NORAD_CAT_ID/{norad_id}/"
                f"EPOCH/{start_date}--{end_date}/orderby/EPOCH%20asc/format/json"
            )
            resp = self.session.get(url, timeout=20)
            if resp.status_code == 401 or resp.status_code == 403:
                # Re-auth once
                if self._authenticate():
                    self._wait_rate_limit()
                    resp = self.session.get(url, timeout=20)

            resp.raise_for_status()
            data = resp.json()
            if not isinstance(data, list):
                raise ValueError("Unexpected Space-Track response format")

            # Format and save to cache
            cache_file.write_text(json.dumps(data, indent=2), encoding="utf-8")

            # Convert to TLE lines and append to TLE history
            records = []
            for item in data:
                l1 = item.get("TLE_LINE1")
                l2 = item.get("TLE_LINE2")
                name = item.get("OBJECT_NAME", f"NORAD_{norad_id}")
                epoch = item.get("EPOCH")
                if l1 and l2 and epoch:
                    records.append({
                        "epoch": epoch,
                        "name": name,
                        "l1": l1,
                        "l2": l2,
                        "source": "Space-Track (gp_history)",
                    })
            if records:
                append_to_tle_history(norad_id, records)

            return {"status": "ok", "source": "LIVE", "data": data}

        except Exception as ex:
            if cache_file.exists():
                try:
                    cached = json.loads(cache_file.read_text(encoding="utf-8"))
                    return {"status": "ok", "source": "CACHED-STALE", "data": cached}
                except Exception:
                    pass
            return {
                "status": "unavailable",
                "source": "UNAVAILABLE",
                "reason": f"historical data unavailable: {type(ex).__name__}",
                "data": [],
            }
