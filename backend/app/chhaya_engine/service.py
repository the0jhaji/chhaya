from datetime import timedelta
from skyfield.api import wgs84, EarthSatellite

from .catalog import load_catalog, load_rules
from .passes import ts, fetch_tle, min_elevation_deg, find_windows, sample_track
from .conditions import sun_altitude_deg, fetch_cloud, cloud_at
from .score import classify, minute_profile, exposure_score, quiet_windows
from .advisory import advise
from .impact import impact

def _iso(dt):
    return dt.strftime("%Y-%m-%dT%H:%M:%SZ")

def analyze(lat, lon, hours=72, emitting=False):
    rules, sats = load_rules(), load_catalog()
    site = wgs84.latlon(lat, lon)
    t0 = ts.now()
    t1 = ts.tt_jd(t0.tt + hours / 24.0)
    t0_dt = t0.utc_datetime()
    cloud, cloud_src = fetch_cloud(lat, lon)

    windows, skipped, freshness = [], [], []
    for s in sats:
        if not s.get("norad_id"):
            skipped.append(f"{s['name']}: no norad_id set")
            continue
        try:
            tle, src = fetch_tle(s["norad_id"])
            sat = EarthSatellite(tle["l1"], tle["l2"], tle["name"], ts)
        except Exception as ex:
            skipped.append(f"{s['name']}: {type(ex).__name__}")
            continue
        age_days = float(t0 - sat.epoch)
        freshness.append({"satellite": s["name"], "tle_age_days": round(age_days, 2), "source": src})
        alt_km = wgs84.height_of(sat.at(t0)).km
        el_min = s.get("min_elevation_deg") or min_elevation_deg(alt_km, s["max_offnadir_deg"])
        unc_s = rules["tle_drift_km_per_day"] * max(age_days, 0) / rules["orbital_speed_km_s"]
        for rise, peak, sett in find_windows(sat, site, t0, t1, el_min):
            risk, code = classify(s["sensor"], sun_altitude_deg(site, peak),
                                  cloud_at(cloud, peak), rules)
            start, end = rise.utc_datetime(), sett.utc_datetime()
            windows.append({
                "satellite": s["name"], "sensor": s["sensor"],
                "start_dt": start, "end_dt": end,
                "start_utc": _iso(start), "end_utc": _iso(end),
                "uncertainty_s": round(unc_s),
                "risk": risk, "reason_code": code,
                "advisory": advise(code, rules),
                "pass_confidence": "Computed",
                "spec_confidence": s.get("confidence", "Unverified"),
                "source": s.get("source"),
            })
    windows.sort(key=lambda w: w["start_dt"])

    profile = minute_profile(windows, t0_dt, hours, rules["weights"], emitting)
    quiet = quiet_windows(profile, t0_dt, rules["quiet_max_weight"])
    nxt = next(((a, b) for a, b in quiet if b > t0_dt), None)
    high = next((w for w in windows if w["risk"] == "HIGH" and w["end_dt"] > t0_dt), None)

    for w in windows:
        w.pop("start_dt"); w.pop("end_dt")
    quiet_hours = round(sum((b - a).total_seconds() for a, b in quiet) / 3600, 1)
    result = {
        "site": {"lat": lat, "lon": lon}, "hours": hours, "emitting": emitting,
        "generated_utc": _iso(t0_dt),
        "exposure_score": exposure_score(profile),
        "quiet_hours": quiet_hours,
        "next_quiet_window": {"start_utc": _iso(nxt[0]), "end_utc": _iso(nxt[1])} if nxt else None,
        "next_high_exposure_utc": high["start_utc"] if high else None,
        "windows": windows,
        "freshness": {"tles": freshness, "cloud_source": cloud_src},
        "skipped": skipped,
        "disclaimer": "Shows what CAN observe a site, not what IS observing. Advisory only.",
    }
    result["impact"] = impact(result)
    return result


def compute_positions(hours=24, step_s=120, satellite_names=None):
    sats = load_catalog()
    t0 = ts.now()
    t0_dt = t0.utc_datetime()

    positions = []
    skipped = []

    for s in sats:
        if satellite_names and s["name"] not in satellite_names and str(s.get("norad_id")) not in satellite_names:
            continue
        if not s.get("norad_id"):
            skipped.append(f"{s['name']}: no norad_id set")
            continue
        try:
            tle, src = fetch_tle(s["norad_id"])
            sat = EarthSatellite(tle["l1"], tle["l2"], tle["name"], ts)
            track = sample_track(sat, t0, hours, step_s)
            positions.append({
                "satellite": s["name"],
                "norad_id": s["norad_id"],
                "sensor": s.get("sensor"),
                "confidence": s.get("confidence", "Unverified"),
                "source": s.get("source"),
                "tle_source": src,
                "track": track,
            })
        except Exception as ex:
            skipped.append(f"{s['name']}: {type(ex).__name__}")
            continue

    return {
        "generated_utc": _iso(t0_dt),
        "hours": hours,
        "step_s": step_s,
        "satellites": positions,
        "skipped": skipped,
    }

