import math
import numpy as np
import requests
from skyfield.api import load, wgs84, EarthSatellite

from . import cache

ts = load.timescale()
RE_KM = 6371.0

def _record_tle_snapshot(norad_id, data, src):
    try:
        from .spacetrack import append_to_tle_history
        sat = EarthSatellite(data["l1"], data["l2"], data["name"], ts)
        epoch_iso = sat.epoch.utc_datetime().strftime("%Y-%m-%dT%H:%M:%SZ")
        append_to_tle_history(norad_id, [{
            "epoch": epoch_iso,
            "name": data["name"],
            "l1": data["l1"],
            "l2": data["l2"],
            "source": f"CelesTrak ({src})",
        }])
    except Exception:
        pass

def fetch_tle(norad_id):
    """Returns (tle_dict, source). Falls back to cache if the network fails."""
    key = f"tle_{norad_id}"
    fresh = cache.read(key, 6 * 3600)
    if fresh:
        _record_tle_snapshot(norad_id, fresh["data"], "CACHED")
        return fresh["data"], "CACHED"
    try:
        r = requests.get("https://celestrak.org/NORAD/elements/gp.php",
                         params={"CATNR": norad_id, "FORMAT": "tle"}, timeout=15)
        r.raise_for_status()
        lines = [l.strip() for l in r.text.splitlines() if l.strip()]
        if len(lines) < 3:
            raise ValueError("no TLE returned")
        data = {"name": lines[0], "l1": lines[1], "l2": lines[2]}
        cache.write(key, data)
        _record_tle_snapshot(norad_id, data, "LIVE")
        return data, "LIVE"
    except Exception:
        stale = cache.read(key)
        if stale:
            _record_tle_snapshot(norad_id, stale["data"], "CACHED-STALE")
            return stale["data"], "CACHED-STALE"
        raise

def min_elevation_from_reach(alt_km: float, reach_km: float) -> float:
    """
    R = 6371; theta = reach_km / R;
    el = degrees(atan2(cos(theta) - R/(R+alt_km), sin(theta))).
    reach 0 returns 90.
    """
    if reach_km <= 0:
        return 90.0
    R = 6371.0
    theta = reach_km / R
    el = math.degrees(math.atan2(math.cos(theta) - R / (R + alt_km), math.sin(theta)))
    return el


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Great-circle distance between two points on Earth in km."""
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlam = math.radians(lon2 - lon1)
    a = math.sin(dphi / 2.0) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dlam / 2.0) ** 2
    return 2.0 * RE_KM * math.atan2(math.sqrt(a), math.sqrt(max(0.0, 1.0 - a)))


def min_elevation_deg(alt_km, max_offnadir_deg):
    """Legacy off-nadir formula preserved for backwards compatibility."""
    x = (RE_KM + alt_km) * math.sin(math.radians(max_offnadir_deg)) / RE_KM
    return math.degrees(math.acos(min(1.0, x)))

def find_windows(sat, site, t0, t1, el_min):
    """List of (rise, peak, set) Skyfield times."""
    times, events = sat.find_events(site, t0, t1, altitude_degrees=el_min)
    out, start, peak = [], None, None
    for t, e in zip(times, events):
        if e == 0:
            start, peak = t, None
        elif e == 1:
            peak = t
        elif e == 2:
            if start is None:
                start = t0          # pass already in progress at t0
            out.append((start, peak if peak is not None else start, t))
            start = None
    return out

def sample_track(sat, t0, hours, step_s=60):
    """Time-sampled subpoints for the globe."""
    n = max(1, int(hours * 3600 / step_s))
    t = ts.tt_jd(t0.tt + np.arange(n) * step_s / 86400.0)
    pos = sat.at(t)
    geo = wgs84.geographic_position_of(pos)
    elev = np.broadcast_to(geo.elevation.km, geo.latitude.degrees.shape)
    return [[iso, float(la), float(lo), float(h) * 1000.0]
            for iso, la, lo, h in zip(t.utc_iso(), geo.latitude.degrees,
                                      geo.longitude.degrees, elev)]
