import requests
from skyfield.api import load
from . import cache

_eph = None

def _ephemeris():
    global _eph
    if _eph is None:
        _eph = load("de421.bsp")
    return _eph

def sun_altitude_deg(site, t):
    eph = _ephemeris()
    return (eph["earth"] + site).at(t).observe(eph["sun"]).apparent().altaz()[0].degrees

def fetch_cloud(lat, lon):
    """Returns (dict 'YYYY-MM-DDTHH:00' -> cloud %, source)."""
    key = f"cloud_{lat:.2f}_{lon:.2f}"
    fresh = cache.read(key, 3600)
    if fresh:
        return fresh["data"], "CACHED"
    try:
        r = requests.get("https://api.open-meteo.com/v1/forecast", timeout=15, params={
            "latitude": lat, "longitude": lon, "hourly": "cloud_cover",
            "forecast_days": 4, "timezone": "UTC"})
        r.raise_for_status()
        h = r.json()["hourly"]
        data = dict(zip(h["time"], h["cloud_cover"]))
        cache.write(key, data)
        return data, "LIVE"
    except Exception:
        stale = cache.read(key)
        if stale:
            return stale["data"], "CACHED-STALE"
        return {}, "UNAVAILABLE"

def cloud_at(cloud, t):
    return cloud.get(t.utc_strftime("%Y-%m-%dT%H:00"))
