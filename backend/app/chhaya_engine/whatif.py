import math
import statistics
from datetime import datetime, timedelta, timezone
from typing import Any

from sgp4.api import Satrec, WGS84
from skyfield.api import wgs84, EarthSatellite

from .catalog import load_catalog, load_rules
from .passes import ts, fetch_tle, find_windows, min_elevation_from_reach, haversine_km, sample_track
from .conditions import sun_altitude_deg, fetch_cloud, cloud_at
from .score import classify, minute_profile, exposure_score, quiet_windows
from .advisory import advise
from .explainability import compute_counterfactuals, get_rule_inputs
from .service import analyze

MU_KM3_S2 = 398600.4418


def _iso(dt: datetime) -> str:
    return dt.strftime("%Y-%m-%dT%H:%M:%SZ")


def build_modified_satellite(sat: EarthSatellite, delta_a_km: float) -> tuple[EarthSatellite, float, float]:
    """Builds modified satellite by altering semi-major axis.
    a = (mu/n^2)^(1/3) from TLE mean motion (mu = 398600.4418 km^3/s^2)
    a_new = a + delta_a_km; n_new = sqrt(mu / a_new^3)
    Sets no_kozai = n_new * 60 (rad/min) and re-initializes Satrec.
    Returns (modified_sat, a_orig_km, a_new_km).
    """
    satrec = sat.model
    # n in rad/s: satrec.no_kozai / 60.0
    n = satrec.no_kozai / 60.0
    a = (MU_KM3_S2 / (n ** 2)) ** (1.0 / 3.0)
    a_new = a + delta_a_km
    n_new = math.sqrt(MU_KM3_S2 / (a_new ** 3))
    no_kozai_new = n_new * 60.0  # rad/min

    if abs(delta_a_km) < 1e-9:
        return sat, round(a, 4), round(a, 4)

    s = Satrec()
    whichconst = getattr(satrec, "whichconst", WGS84)
    opsmode = getattr(satrec, "operationmode", "i")
    satnum = satrec.satnum
    epoch = satrec.jdsatepoch + satrec.jdsatepochF - 2433281.5
    bstar = satrec.bstar
    ndot = satrec.ndot
    nddot = satrec.nddot
    ecco = satrec.ecco
    argpo = satrec.argpo
    inclo = satrec.inclo
    mo = satrec.mo
    nodeo = satrec.nodeo

    s.sgp4init(
        whichconst,
        opsmode,
        satnum,
        epoch,
        bstar,
        ndot,
        nddot,
        ecco,
        argpo,
        inclo,
        mo,
        no_kozai_new,
        nodeo,
    )
    mod_sat = EarthSatellite.from_satrec(s, ts)
    return mod_sat, round(a, 4), round(a_new, 4)


def simulate_whatif(
    lat: float,
    lon: float,
    hours: int = 72,
    emitting: bool = False,
    satellite_name: str = "",
    delta_a_km: float = 0.0,
    reach_km: float | None = None,
    maneuver_at_hours: float = 0.0,
) -> dict[str, Any]:
    """Computes hypothetical what-if scenario comparing baseline with modified satellite orbit/reach.

    Do NOT optimize or recommend anything. Illustration only.
    """
    if delta_a_km < -50.0 or delta_a_km > 50.0:
        raise ValueError("delta_a_km must be within [-50, 50] km")
    if maneuver_at_hours < 0.0 or maneuver_at_hours > hours:
        raise ValueError(f"maneuver_at_hours must be between 0 and {hours}")

    rules, sats = load_rules(), load_catalog()
    target_meta = next((s for s in sats if s["name"] == satellite_name), None)
    if not target_meta:
        raise ValueError(f"Satellite '{satellite_name}' not found in catalog")

    # Reach override validation against catalog reach_min / reach_max if present
    catalog_reach = target_meta.get("reach_km", 250.0)
    min_reach = target_meta.get("reach_min_km", catalog_reach * 0.4 if catalog_reach else 50.0)
    max_reach = target_meta.get("reach_max_km", catalog_reach * 2.0 if catalog_reach else 600.0)

    if reach_km is not None:
        if reach_km < min_reach or reach_km > max_reach:
            raise ValueError(
                f"reach_km {reach_km} is outside catalog sensitivity bounds [{min_reach}, {max_reach}] for {satellite_name}"
            )
        scenario_reach_km = float(reach_km)
    else:
        scenario_reach_km = float(catalog_reach)

    # 1. Baseline analysis with normal engine
    baseline = analyze(lat, lon, hours=hours, emitting=emitting)
    site = wgs84.latlon(lat, lon)
    t0 = ts.now()
    t0_dt = t0.utc_datetime()
    t1 = ts.tt_jd(t0.tt + hours / 24.0)

    cloud, _ = fetch_cloud(lat, lon)

    # 2. Build modified satellite
    norad = target_meta["norad_id"]
    tle, src = fetch_tle(norad)
    sat_baseline = EarthSatellite(tle["l1"], tle["l2"], tle["name"], ts)
    sat_mod, a_orig, a_new = build_modified_satellite(sat_baseline, delta_a_km)

    # Baseline target satellite altitude and minimum elevation
    alt_base_km = wgs84.height_of(sat_baseline.at(t0)).km
    if target_meta.get("min_elevation_deg") is not None:
        el_min_base = float(target_meta["min_elevation_deg"])
    else:
        el_min_base = min_elevation_from_reach(alt_base_km, float(catalog_reach))

    # Scenario target satellite altitude and minimum elevation
    alt_mod_km = wgs84.height_of(sat_mod.at(t0)).km
    if target_meta.get("min_elevation_deg") is not None:
        el_min_scenario = float(target_meta["min_elevation_deg"])
    else:
        el_min_scenario = min_elevation_from_reach(alt_mod_km, scenario_reach_km)

    # 3. Compute scenario windows for target satellite
    age_days = float(t0 - sat_baseline.epoch)
    unc_s = rules["tle_drift_km_per_day"] * max(age_days, 0) / rules["orbital_speed_km_s"]

    target_scenario_raw_windows = []

    if maneuver_at_hours <= 0.0 or abs(delta_a_km) < 1e-9:
        # Full interval uses sat_mod
        target_scenario_raw_windows.extend(find_windows(sat_mod, site, t0, t1, el_min_scenario))
    else:
        t_man = ts.tt_jd(t0.tt + maneuver_at_hours / 24.0)
        # Pre-maneuver interval uses sat_baseline
        target_scenario_raw_windows.extend(find_windows(sat_baseline, site, t0, t_man, el_min_base))
        # Post-maneuver interval uses sat_mod
        target_scenario_raw_windows.extend(find_windows(sat_mod, site, t_man, t1, el_min_scenario))

    target_scenario_windows = []
    reach_label = target_meta.get("reach_basis") or target_meta.get("reach_source") or target_meta.get("source") or "assumption"
    reach_conf = target_meta.get("reach_confidence", target_meta.get("confidence", "Unverified"))

    for rise, peak, sett in target_scenario_raw_windows:
        start, end = rise.utc_datetime(), sett.utc_datetime()
        peak_dt = peak.utc_datetime()
        duration_s = int(round((end - start).total_seconds()))

        # Determine which satellite instance was at peak
        active_sat = sat_mod if (maneuver_at_hours <= 0.0 or peak_dt >= t0_dt + timedelta(hours=maneuver_at_hours)) else sat_baseline
        active_el_min = el_min_scenario if active_sat == sat_mod else el_min_base
        active_reach = scenario_reach_km if active_sat == sat_mod else float(catalog_reach)

        diff_pt = (active_sat - site).at(peak)
        alt_topo, az_topo, dist_topo = diff_pt.altaz()
        peak_elevation_deg = round(float(alt_topo.degrees), 1)
        slant_range_km = round(float(dist_topo.km), 1)

        subpt = wgs84.subpoint(active_sat.at(peak))
        ground_dist_km = round(haversine_km(lat, lon, float(subpt.latitude.degrees), float(subpt.longitude.degrees)), 1)

        sun_alt = sun_altitude_deg(site, peak)
        c_pct = cloud_at(cloud, peak)
        risk, code = classify(target_meta["sensor"], sun_alt, c_pct, rules)

        alt_peak_km = wgs84.height_of(active_sat.at(peak)).km
        gsd_eff = (
            round(float(target_meta["gsd_nadir_m"]) * (slant_range_km / max(1.0, alt_peak_km)), 2)
            if target_meta.get("gsd_nadir_m") is not None
            else None
        )

        base_rule_txt = rules.get("rule_texts", {}).get(code, rules.get("advisories", {}).get(code, {}).get("text", ""))
        reach_val = int(round(active_reach)) if float(active_reach).is_integer() else round(active_reach, 1)
        dist_val = int(round(ground_dist_km)) if float(ground_dist_km).is_integer() else round(ground_dist_km, 1)
        reach_prefix = f"site within {dist_val} km of the satellite's ground point (reach {reach_val} km, {reach_label})"
        rule_txt = f"{reach_prefix}. {base_rule_txt}".strip()

        rule_in = get_rule_inputs(target_meta["sensor"], sun_alt, c_pct, rules, active_el_min)
        counterfactuals = compute_counterfactuals(target_meta["sensor"], code, sun_alt, c_pct, rules)

        target_scenario_windows.append({
            "satellite": target_meta["name"],
            "sensor": target_meta["sensor"],
            "start_dt": start,
            "end_dt": end,
            "start_utc": _iso(start),
            "end_utc": _iso(end),
            "peak_utc": _iso(peak_dt),
            "peak_elevation_deg": peak_elevation_deg,
            "duration_s": duration_s,
            "sun_alt_deg": round(float(sun_alt), 1),
            "cloud_pct": float(c_pct) if c_pct is not None else None,
            "min_elevation_deg": round(float(active_el_min), 1),
            "slant_range_km": slant_range_km,
            "ground_distance_km": ground_dist_km,
            "reach_km": active_reach,
            "reach_basis": target_meta.get("reach_basis"),
            "reach_source": target_meta.get("reach_source"),
            "reach_confidence": reach_conf,
            "reach_min_km": target_meta.get("reach_min_km"),
            "reach_max_km": target_meta.get("reach_max_km"),
            "gsd_eff_m": gsd_eff,
            "rule_text": rule_txt,
            "rule_inputs": rule_in,
            "would_change_if": counterfactuals,
            "uncertainty_s": round(unc_s),
            "risk": risk,
            "reason_code": code,
            "advisory": advise(code, rules),
            "pass_confidence": "Hypothetical",
            "spec_confidence": target_meta.get("confidence", "Unverified"),
            "source": target_meta.get("source"),
            "is_scenario": True,
        })

    # Combine other satellites' baseline windows with target satellite's scenario windows
    other_windows = []
    for w in baseline["windows"]:
        if w["satellite"] != satellite_name:
            # Reconstruct start_dt / end_dt for sorting and profile calculation
            w_copy = dict(w)
            w_copy["start_dt"] = datetime.fromisoformat(w["start_utc"].replace("Z", "+00:00"))
            w_copy["end_dt"] = datetime.fromisoformat(w["end_utc"].replace("Z", "+00:00"))
            other_windows.append(w_copy)

    scenario_all_windows = other_windows + target_scenario_windows
    scenario_all_windows.sort(key=lambda w: w["start_dt"])

    # Compute scenario profile, quiet windows, and score
    scen_profile = minute_profile(scenario_all_windows, t0_dt, hours, rules["weights"], emitting)
    scen_quiet = quiet_windows(scen_profile, t0_dt, rules["quiet_max_weight"])
    scen_quiet_hours = round(sum((b - a).total_seconds() for a, b in scen_quiet) / 3600, 1)
    scen_exposure_score = exposure_score(scen_profile)

    # Strip helper datetime fields
    for w in scenario_all_windows:
        w.pop("start_dt", None)
        w.pop("end_dt", None)

    for w in target_scenario_windows:
        w.pop("start_dt", None)
        w.pop("end_dt", None)

    # 4. Compute Track for Cesium rendering (baseline track vs scenario track)
    track_hours = min(hours, 24)
    scen_track = sample_track(sat_mod, t0, track_hours, step_s=120)

    # 5. Diff metrics computation
    base_target_wins = [w for w in baseline["windows"] if w["satellite"] == satellite_name]
    scen_target_wins = target_scenario_windows

    # Window matching algorithm by minimum absolute start time distance
    matched_scen_indices = set()
    shifts_s = []
    risk_class_changes = 0

    for bw in base_target_wins:
        b_start_ms = datetime.fromisoformat(bw["start_utc"].replace("Z", "+00:00")).timestamp()
        best_scen_idx = None
        best_diff_s = 3600.0  # Match threshold: 1 hour

        for s_idx, sw in enumerate(scen_target_wins):
            if s_idx in matched_scen_indices:
                continue
            s_start_ms = datetime.fromisoformat(sw["start_utc"].replace("Z", "+00:00")).timestamp()
            diff_s = s_start_ms - b_start_ms
            if abs(diff_s) < abs(best_diff_s):
                best_diff_s = diff_s
                best_scen_idx = s_idx

        if best_scen_idx is not None and abs(best_diff_s) <= 2700.0:  # 45 minutes matching window
            matched_scen_indices.add(best_scen_idx)
            shifts_s.append(best_diff_s)
            sw_matched = scen_target_wins[best_scen_idx]
            if sw_matched["risk"] != bw["risk"]:
                risk_class_changes += 1

    windows_added = len(scen_target_wins) - len(matched_scen_indices)
    windows_removed = len(base_target_wins) - len(matched_scen_indices)
    median_shift_s = round(float(statistics.median(shifts_s)), 1) if shifts_s else 0.0

    score_delta = round(scen_exposure_score - baseline["exposure_score"], 4)
    quiet_delta = round(scen_quiet_hours - baseline["quiet_hours"], 1)

    # Exact delta 0 handling
    if abs(delta_a_km) < 1e-9 and abs(scenario_reach_km - catalog_reach) < 1e-9:
        score_delta = 0.0
        quiet_delta = 0.0
        windows_added = 0
        windows_removed = 0
        median_shift_s = 0.0
        risk_class_changes = 0

    return {
        "baseline": {
            "exposure_score": baseline["exposure_score"],
            "quiet_hours": baseline["quiet_hours"],
            "windows": baseline["windows"],
        },
        "scenario": {
            "satellite": satellite_name,
            "delta_a_km": delta_a_km,
            "reach_km": scenario_reach_km,
            "maneuver_at_hours": maneuver_at_hours,
            "a_orig_km": a_orig,
            "a_new_km": a_new,
            "exposure_score": scen_exposure_score,
            "quiet_hours": scen_quiet_hours,
            "windows": scenario_all_windows,
            "target_windows": scen_target_wins,
            "track": scen_track,
        },
        "diff": {
            "score_delta": score_delta,
            "windows_added": max(0, windows_added),
            "windows_removed": max(0, windows_removed),
            "windows_shifted_s": median_shift_s,
            "quiet_hours_delta": quiet_delta,
            "risk_class_changes": risk_class_changes,
        },
        "labels": ["Hypothetical"],
        "assumptions": [
            "Illustration only. Does not predict any real maneuver.",
            "Orbit modified via SGP4 semi-major axis perturbation.",
            "Sensor reach override alters line-of-sight elevation threshold geometrically without modifying sensor hardware.",
        ],
    }
