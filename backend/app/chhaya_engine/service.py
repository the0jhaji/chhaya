from datetime import datetime, timedelta, timezone
from skyfield.api import wgs84, EarthSatellite

from .catalog import load_catalog, load_rules
from .passes import ts, fetch_tle, min_elevation_deg, min_elevation_from_reach, haversine_km, find_windows, sample_track
from .conditions import sun_altitude_deg, fetch_cloud, fetch_archive_cloud, cloud_at
from .score import classify, minute_profile, exposure_score, quiet_windows
from .advisory import advise
from .explainability import compute_counterfactuals, get_rule_inputs
from .impact import impact
from .spacetrack import load_local_tle_history

def _iso(dt):
    return dt.strftime("%Y-%m-%dT%H:%M:%SZ")

def analyze(lat, lon, hours=72, emitting=False, as_of=None):
    rules, sats = load_rules(), load_catalog()
    site = wgs84.latlon(lat, lon)

    if as_of:
        if isinstance(as_of, str):
            as_of_dt = datetime.fromisoformat(as_of.replace("Z", "+00:00"))
        else:
            as_of_dt = as_of
        if as_of_dt.tzinfo is None:
            as_of_dt = as_of_dt.replace(tzinfo=timezone.utc)
        t0 = ts.from_datetime(as_of_dt)
        t0_dt = as_of_dt
        is_historical = True
    else:
        t0 = ts.now()
        t0_dt = t0.utc_datetime()
        is_historical = False

    t1 = ts.tt_jd(t0.tt + hours / 24.0)
    t1_dt = t0_dt + timedelta(hours=hours)

    now_dt = datetime.now(timezone.utc)
    if is_historical and (now_dt - t0_dt).total_seconds() > 86400:
        start_date = t0_dt.strftime("%Y-%m-%d")
        end_date = t1_dt.strftime("%Y-%m-%d")
        cloud, cloud_src = fetch_archive_cloud(lat, lon, start_date, end_date)
    else:
        cloud, cloud_src = fetch_cloud(lat, lon)

    windows, skipped, freshness = [], [], []
    epochs_used = {}

    for s in sats:
        if not s.get("norad_id"):
            skipped.append(f"{s['name']}: no norad_id set")
            continue
        norad = s["norad_id"]
        tle = None
        src = "LIVE"

        if is_historical:
            history = load_local_tle_history(norad)
            as_of_iso = _iso(t0_dt)
            valid = [snap for snap in history if snap.get("epoch", "") <= as_of_iso]
            if valid:
                snap = valid[-1]
                tle = {"name": snap.get("name", s["name"]), "l1": snap["l1"], "l2": snap["l2"]}
                src = snap.get("source", "TLE-HISTORY")
            else:
                try:
                    live_tle, live_src = fetch_tle(norad)
                    live_sat = EarthSatellite(live_tle["l1"], live_tle["l2"], live_tle["name"], ts)
                    if live_sat.epoch.utc_datetime() <= t0_dt:
                        tle, src = live_tle, live_src
                    else:
                        skipped.append(f"{s['name']}: historical data unavailable (no epoch <= {as_of_iso})")
                        continue
                except Exception as ex:
                    skipped.append(f"{s['name']}: {type(ex).__name__}")
                    continue
        else:
            try:
                tle, src = fetch_tle(norad)
            except Exception as ex:
                skipped.append(f"{s['name']}: {type(ex).__name__}")
                continue

        sat = EarthSatellite(tle["l1"], tle["l2"], tle["name"], ts)
        epoch_iso = sat.epoch.utc_datetime().strftime("%Y-%m-%dT%H:%M:%SZ")
        epochs_used[s["name"]] = epoch_iso

        age_days = float(t0 - sat.epoch)
        freshness.append({"satellite": s["name"], "tle_age_days": round(age_days, 2), "source": src})
        alt_km = wgs84.height_of(sat.at(t0)).km
        if s.get("min_elevation_deg") is not None:
            el_min = float(s["min_elevation_deg"])
        elif s.get("reach_km") is not None:
            el_min = min_elevation_from_reach(alt_km, float(s["reach_km"]))
        elif s.get("max_offnadir_deg") is not None:
            el_min = min_elevation_deg(alt_km, float(s["max_offnadir_deg"]))
        else:
            el_min = min_elevation_from_reach(alt_km, 250.0)
        unc_s = rules["tle_drift_km_per_day"] * max(age_days, 0) / rules["orbital_speed_km_s"]
        for rise, peak, sett in find_windows(sat, site, t0, t1, el_min):
            start, end = rise.utc_datetime(), sett.utc_datetime()
            peak_dt = peak.utc_datetime()
            duration_s = int(round((end - start).total_seconds()))

            diff = (sat - site).at(peak)
            alt_topo, az_topo, dist_topo = diff.altaz()
            peak_elevation_deg = round(float(alt_topo.degrees), 1)
            slant_range_km = round(float(dist_topo.km), 1)

            subpt = wgs84.subpoint(sat.at(peak))
            ground_dist_km = round(haversine_km(lat, lon, float(subpt.latitude.degrees), float(subpt.longitude.degrees)), 1)

            sun_alt = sun_altitude_deg(site, peak)
            c_pct = cloud_at(cloud, peak)
            risk, code = classify(s["sensor"], sun_alt, c_pct, rules)

            alt_peak_km = wgs84.height_of(sat.at(peak)).km
            gsd_eff = (
                round(float(s["gsd_nadir_m"]) * (slant_range_km / max(1.0, alt_peak_km)), 2)
                if s.get("gsd_nadir_m") is not None
                else None
            )

            reach_km = s.get("reach_km")
            reach_basis = s.get("reach_basis")
            reach_source = s.get("reach_source")
            reach_confidence = s.get("reach_confidence", s.get("confidence", "Unverified"))
            reach_label = reach_basis or reach_source or s.get("source") or "assumption"

            base_rule_txt = rules.get("rule_texts", {}).get(code, rules.get("advisories", {}).get(code, {}).get("text", ""))
            if reach_km is not None:
                reach_val = int(round(reach_km)) if float(reach_km).is_integer() else round(reach_km, 1)
                dist_val = int(round(ground_dist_km)) if float(ground_dist_km).is_integer() else round(ground_dist_km, 1)
                reach_prefix = f"site within {dist_val} km of the satellite's ground point (reach {reach_val} km, {reach_label})"
                rule_txt = f"{reach_prefix}. {base_rule_txt}".strip()
            else:
                rule_txt = base_rule_txt
            rule_in = get_rule_inputs(s["sensor"], sun_alt, c_pct, rules, el_min)
            counterfactuals = compute_counterfactuals(s["sensor"], code, sun_alt, c_pct, rules)

            windows.append({
                "satellite": s["name"], "sensor": s["sensor"],
                "start_dt": start, "end_dt": end,
                "start_utc": _iso(start), "end_utc": _iso(end),
                "peak_utc": _iso(peak_dt),
                "peak_elevation_deg": peak_elevation_deg,
                "duration_s": duration_s,
                "sun_alt_deg": round(float(sun_alt), 1),
                "cloud_pct": float(c_pct) if c_pct is not None else None,
                "min_elevation_deg": round(float(el_min), 1),
                "slant_range_km": slant_range_km,
                "ground_distance_km": ground_dist_km,
                "reach_km": reach_km,
                "reach_basis": reach_basis,
                "reach_source": reach_source,
                "reach_confidence": reach_confidence,
                "reach_min_km": s.get("reach_min_km"),
                "reach_max_km": s.get("reach_max_km"),
                "gsd_eff_m": gsd_eff,
                "rule_text": rule_txt,
                "rule_inputs": rule_in,
                "would_change_if": counterfactuals,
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
        "historical": is_historical,
        "as_of": _iso(t0_dt) if is_historical else None,
        "epochs_used": epochs_used,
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


def compute_positions(hours=24, step_s=120, satellite_names=None, as_of=None):
    sats = load_catalog()

    if as_of:
        if isinstance(as_of, str):
            as_of_dt = datetime.fromisoformat(as_of.replace("Z", "+00:00"))
        else:
            as_of_dt = as_of
        if as_of_dt.tzinfo is None:
            as_of_dt = as_of_dt.replace(tzinfo=timezone.utc)
        t0 = ts.from_datetime(as_of_dt)
        t0_dt = as_of_dt
        is_historical = True
    else:
        t0 = ts.now()
        t0_dt = t0.utc_datetime()
        is_historical = False

    positions = []
    skipped = []

    for s in sats:
        if satellite_names and s["name"] not in satellite_names and str(s.get("norad_id")) not in satellite_names:
            continue
        if not s.get("norad_id"):
            skipped.append(f"{s['name']}: no norad_id set")
            continue
        norad = s["norad_id"]
        tle = None
        src = "LIVE"

        if is_historical:
            history = load_local_tle_history(norad)
            as_of_iso = _iso(t0_dt)
            valid = [snap for snap in history if snap.get("epoch", "") <= as_of_iso]
            if valid:
                snap = valid[-1]
                tle = {"name": snap.get("name", s["name"]), "l1": snap["l1"], "l2": snap["l2"]}
                src = snap.get("source", "TLE-HISTORY")
            else:
                try:
                    live_tle, live_src = fetch_tle(norad)
                    live_sat = EarthSatellite(live_tle["l1"], live_tle["l2"], live_tle["name"], ts)
                    if live_sat.epoch.utc_datetime() <= t0_dt:
                        tle, src = live_tle, live_src
                    else:
                        skipped.append(f"{s['name']}: no historical epoch <= {as_of_iso}")
                        continue
                except Exception as ex:
                    skipped.append(f"{s['name']}: {type(ex).__name__}")
                    continue
        else:
            try:
                tle, src = fetch_tle(norad)
            except Exception as ex:
                skipped.append(f"{s['name']}: {type(ex).__name__}")
                continue

        try:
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
        "historical": is_historical,
        "as_of": _iso(t0_dt) if is_historical else None,
        "hours": hours,
        "step_s": step_s,
        "satellites": positions,
        "skipped": skipped,
    }


def replay_sindoor(as_of="2025-05-06T00:00:00Z"):
    """GET /chhaya/replay/sindoor?as_of=2025-05-06T00:00:00Z.

    For catalog satellites with history available, at Jamnagar (civilian preset).
    Computes effective windows before vs after 2025-05-07 (UTC) and mean window durations.
    """
    JAMNAGAR_LAT, JAMNAGAR_LON = 22.4707, 70.0577
    boundary_iso = "2025-05-07T00:00:00Z"

    if isinstance(as_of, str):
        as_of_dt = datetime.fromisoformat(as_of.replace("Z", "+00:00"))
    else:
        as_of_dt = as_of
    if as_of_dt.tzinfo is None:
        as_of_dt = as_of_dt.replace(tzinfo=timezone.utc)

    # Analyze 72h from as_of
    result = analyze(JAMNAGAR_LAT, JAMNAGAR_LON, hours=72, emitting=False, as_of=as_of_dt)

    sats = load_catalog()
    sat_comparisons = []
    any_change_detected = False

    for s in sats:
        name = s["name"]
        sensor = s.get("sensor")
        sat_wins = [w for w in result["windows"] if w["satellite"] == name]
        eff_wins = [w for w in sat_wins if w["risk"] in ("HIGH", "MEDIUM") or w["sensor"] == "RF"]

        before = [w for w in eff_wins if w["start_utc"] < boundary_iso]
        after = [w for w in eff_wins if w["start_utc"] >= boundary_iso]

        dur_before = round(sum(w["duration_s"] for w in before) / len(before), 1) if before else 0.0
        dur_after = round(sum(w["duration_s"] for w in after) / len(after), 1) if after else 0.0

        # Compare pass rates (before spans ~24h from May 6 to May 7; after spans ~48h from May 7 to May 9)
        rate_before = len(before) / 1.0
        rate_after = len(after) / 2.0
        sig_change = abs(rate_after - rate_before) >= 1.5

        if sig_change:
            any_change_detected = True

        sat_comparisons.append({
            "satellite": name,
            "norad_id": s.get("norad_id"),
            "sensor": sensor,
            "effective_windows_before_may7": len(before),
            "effective_windows_after_may7": len(after),
            "mean_duration_before_s": dur_before,
            "mean_duration_after_s": dur_after,
            "change_detected": sig_change,
        })

    summary_note = (
        "Recomputed from historical TLE snapshots. "
        + ("Operational change or cadence shift observed across May 7 boundary."
           if any_change_detected
           else "Data does not indicate significant operational retasking or cadence change across the May 7 boundary.")
    )

    return {
        "site": {"name": "Jamnagar (civilian preset)", "lat": JAMNAGAR_LAT, "lon": JAMNAGAR_LON},
        "as_of": _iso(as_of_dt),
        "boundary_utc": boundary_iso,
        "historical": True,
        "change_detected": any_change_detected,
        "summary_note": summary_note,
        "satellites": sat_comparisons,
        "impact": result.get("impact"),
        "windows": result.get("windows"),
    }
