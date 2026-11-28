import math
import time
from datetime import datetime, timedelta, timezone
import numpy as np
from skyfield.api import wgs84, EarthSatellite

from .catalog import load_catalog, load_rules
from .passes import ts, fetch_tle, min_elevation_deg, find_windows
from .conditions import sun_altitude_deg, fetch_cloud, cloud_at
from .score import classify
from .advisory import advise

RE_KM = 6371.0


def _iso(dt: datetime) -> str:
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    else:
        dt = dt.astimezone(timezone.utc)
    return dt.strftime("%Y-%m-%dT%H:%M:%SZ")


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Great-circle distance between two points in km."""
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlam = math.radians(lon2 - lon1)
    a = math.sin(dphi / 2.0) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dlam / 2.0) ** 2
    return 2.0 * RE_KM * math.atan2(math.sqrt(a), math.sqrt(max(0.0, 1.0 - a)))


def compute_polyline_distances(waypoints: list[dict]) -> tuple[float, list[float]]:
    """Cumulative distances along waypoints polyline."""
    cum = [0.0]
    total = 0.0
    for i in range(1, len(waypoints)):
        d = haversine_km(
            waypoints[i - 1]["lat"],
            waypoints[i - 1]["lon"],
            waypoints[i]["lat"],
            waypoints[i]["lon"],
        )
        total += d
        cum.append(total)
    return total, cum


def sample_route_polyline(
    waypoints: list[dict],
    speed_kmh: float,
    target_step_km: float = 25.0,
    max_points: int = 12,
) -> tuple[float, list[dict]]:
    """
    Sample route polyline every ~25 km (max 12 points, always start and end).
    Returns (total_distance_km, sample_points).
    """
    total_dist, cum_dists = compute_polyline_distances(waypoints)
    if total_dist > 1500.0:
        raise ValueError(f"Route total distance {round(total_dist, 1)} km exceeds 1500 km maximum limit.")
    if len(waypoints) < 2:
        raise ValueError("Route must contain at least 2 waypoints.")
    if len(waypoints) > 20:
        raise ValueError("Route cannot contain more than 20 waypoints.")
    if speed_kmh < 10.0 or speed_kmh > 120.0:
        raise ValueError("Speed must be between 10 and 120 km/h.")

    if total_dist <= target_step_km:
        n_segments = 1
    else:
        raw_segs = max(1, int(round(total_dist / target_step_km)))
        n_segments = min(max_points - 1, raw_segs)

    sampled = []
    w_count = len(waypoints)

    for k in range(n_segments + 1):
        target_d = (k / n_segments) * total_dist
        # Locate waypoint segment containing target_d
        seg_idx = 0
        while seg_idx < w_count - 2 and cum_dists[seg_idx + 1] < target_d:
            seg_idx += 1

        seg_start_d = cum_dists[seg_idx]
        seg_end_d = cum_dists[seg_idx + 1]
        seg_len = seg_end_d - seg_start_d

        if seg_len <= 1e-6:
            lat = waypoints[seg_idx]["lat"]
            lon = waypoints[seg_idx]["lon"]
        else:
            frac = min(1.0, max(0.0, (target_d - seg_start_d) / seg_len))
            lat = waypoints[seg_idx]["lat"] + frac * (waypoints[seg_idx + 1]["lat"] - waypoints[seg_idx]["lat"])
            lon = waypoints[seg_idx]["lon"] + frac * (waypoints[seg_idx + 1]["lon"] - waypoints[seg_idx]["lon"])

        offset_s = (target_d / speed_kmh) * 3600.0
        sampled.append({
            "index": k,
            "lat": round(lat, 5),
            "lon": round(lon, 5),
            "cum_dist_km": round(target_d, 2),
            "offset_s": round(offset_s, 1),
        })

    return total_dist, sampled


def _effective_weight(window: dict, weights: dict, emitting: bool) -> float:
    if window["risk"] == "EMISSION" and not emitting:
        return 0.0
    return float(weights.get(window["risk"], 0.0))


def compute_departure_exposure(
    departure_dt: datetime,
    sample_points: list[dict],
    windows_by_point: list[list[dict]],
    weights: dict,
    emitting: bool,
    max_weight: float = 1.0,
) -> dict:
    """
    Computes route exposure for a single departure time T.
    """
    point_results = []
    exposures = []

    for idx, pt in enumerate(sample_points):
        t_pt = departure_dt + timedelta(seconds=pt["offset_s"])
        pt_windows = windows_by_point[idx]

        covering = []
        for w in pt_windows:
            unc = timedelta(seconds=w.get("uncertainty_s", 0))
            if (w["start_dt"] - unc) <= t_pt <= (w["end_dt"] + unc):
                covering.append(w)

        if covering:
            best_w = max(covering, key=lambda w: _effective_weight(w, weights, emitting))
            wt = _effective_weight(best_w, weights, emitting)
            risk = best_w["risk"] if wt > 0 else "QUIET"
            sat = best_w["satellite"] if wt > 0 else None
            sensor = best_w["sensor"] if wt > 0 else None
            advisory = best_w["advisory"] if wt > 0 else None
            spec_conf = best_w.get("spec_confidence", "Unverified") if wt > 0 else None
            reason_code = best_w.get("reason_code") if wt > 0 else "clear"
        else:
            wt = 0.0
            risk = "QUIET"
            sat = None
            sensor = None
            advisory = {"label": "Clear transit window", "text": "No direct satellite sensor access covering this point at this time."}
            spec_conf = None
            reason_code = "clear"

        exposures.append(wt)
        point_results.append({
            "index": idx,
            "lat": pt["lat"],
            "lon": pt["lon"],
            "cum_dist_km": pt["cum_dist_km"],
            "offset_s": pt["offset_s"],
            "eta_utc": _iso(t_pt),
            "exposure": round(wt, 2),
            "risk": risk,
            "satellite": sat,
            "sensor": sensor,
            "advisory": advisory,
            "reason_code": reason_code,
            "spec_confidence": spec_conf,
        })

    # Route score: 100 * mean(exposure_i) / max_weight
    score = round(100.0 * (sum(exposures) / len(exposures)) / max_weight, 1) if exposures else 0.0

    # Determine worst segment between consecutive points
    worst_seg = None
    max_seg_exp = -1.0
    for i in range(len(point_results) - 1):
        p1 = point_results[i]
        p2 = point_results[i + 1]
        seg_exp = max(p1["exposure"], p2["exposure"])
        if seg_exp > max_seg_exp:
            max_seg_exp = seg_exp
            worst_pt = p1 if p1["exposure"] >= p2["exposure"] else p2
            worst_seg = {
                "from_index": i,
                "to_index": i + 1,
                "from_km": p1["cum_dist_km"],
                "to_km": p2["cum_dist_km"],
                "exposure": seg_exp,
                "risk": worst_pt["risk"],
                "satellite": worst_pt["satellite"],
                "sensor": worst_pt["sensor"],
                "advisory": worst_pt["advisory"],
            }

    return {
        "depart_utc": _iso(departure_dt),
        "score": score,
        "points": point_results,
        "worst_segment": worst_seg,
    }


def plan_route_exposure(
    waypoints: list[dict],
    speed_kmh: float = 60.0,
    search_hours: float = 24.0,
    step_min: int = 15,
    emitting: bool = False,
    t0=None,
) -> dict:
    """
    Main route exposure planning engine.
    """
    t_start = time.perf_counter()

    # 1. Validation
    if not (2 <= len(waypoints) <= 20):
        raise ValueError("Waypoints count must be between 2 and 20.")
    for wp in waypoints:
        if not (-90.0 <= wp.get("lat", 999) <= 90.0 and -180.0 <= wp.get("lon", 999) <= 180.0):
            raise ValueError(f"Invalid waypoint coordinates: {wp}")
    if not (10.0 <= speed_kmh <= 120.0):
        raise ValueError("Speed must be between 10 and 120 km/h.")
    if not (1.0 <= search_hours <= 48.0):
        raise ValueError("Search hours must be between 1 and 48.")
    if not (5 <= step_min <= 60):
        raise ValueError("Step minutes must be between 5 and 60.")

    # 2. Sample route polyline
    total_dist, sample_points = sample_route_polyline(waypoints, speed_kmh, target_step_km=25.0, max_points=12)
    route_duration_hours = total_dist / speed_kmh

    # 3. Time bounds
    if t0 is None:
        t0 = ts.now()
    t0_dt = t0.utc_datetime()
    t1 = ts.tt_jd(t0.tt + (search_hours + route_duration_hours) / 24.0)

    # 4. Rules & Satellite Catalog
    rules = load_rules()
    sats = load_catalog()
    weights = rules.get("weights", {"HIGH": 1.0, "MEDIUM": 0.5, "LOW": 0.1, "EMISSION": 0.5})
    max_weight = max(weights.values()) if weights else 1.0

    # 5. Cloud forecasts (at most 5 representative points along route)
    n_pts = len(sample_points)
    n_rep = min(5, n_pts)
    if n_pts <= 5:
        rep_indices = list(range(n_pts))
    else:
        rep_indices = sorted(list({int(round(i * (n_pts - 1) / 4.0)) for i in range(5)}))

    cloud_by_rep = {}
    cloud_sources = []
    for idx in rep_indices:
        rpt = sample_points[idx]
        c_data, c_src = fetch_cloud(rpt["lat"], rpt["lon"])
        cloud_by_rep[idx] = c_data
        cloud_sources.append(c_src)

    # Map each sample point to nearest representative cloud
    cloud_by_point = []
    for pt in sample_points:
        best_rep = min(
            rep_indices,
            key=lambda idx: haversine_km(pt["lat"], pt["lon"], sample_points[idx]["lat"], sample_points[idx]["lon"]),
        )
        cloud_by_point.append(cloud_by_rep[best_rep])

    # 6. Compute access windows for each sample point
    sat_objects = []
    freshness = []
    skipped = []

    for s in sats:
        if not s.get("norad_id"):
            skipped.append(f"{s['name']}: no norad_id set")
            continue
        try:
            tle, src = fetch_tle(s["norad_id"])
            sat = EarthSatellite(tle["l1"], tle["l2"], tle["name"], ts)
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
            sat_objects.append({
                "meta": s,
                "sat": sat,
                "el_min": el_min,
                "unc_s": unc_s,
            })
        except Exception as ex:
            skipped.append(f"{s['name']}: {type(ex).__name__}")
            continue

    windows_by_point = [[] for _ in range(n_pts)]
    for pt_idx, pt in enumerate(sample_points):
        site_pt = wgs84.latlon(pt["lat"], pt["lon"])
        pt_cloud = cloud_by_point[pt_idx]

        for s_obj in sat_objects:
            s = s_obj["meta"]
            for rise, peak, sett in find_windows(s_obj["sat"], site_pt, t0, t1, s_obj["el_min"]):
                sun_alt = sun_altitude_deg(site_pt, peak)
                c_pct = cloud_at(pt_cloud, peak)
                risk, code = classify(s["sensor"], sun_alt, c_pct, rules)
                start_dt = rise.utc_datetime()
                end_dt = sett.utc_datetime()
                windows_by_point[pt_idx].append({
                    "satellite": s["name"],
                    "sensor": s["sensor"],
                    "start_dt": start_dt,
                    "end_dt": end_dt,
                    "start_utc": _iso(start_dt),
                    "end_utc": _iso(end_dt),
                    "uncertainty_s": round(s_obj["unc_s"]),
                    "risk": risk,
                    "reason_code": code,
                    "advisory": advise(code, rules),
                    "spec_confidence": s.get("confidence", "Unverified"),
                })

    # 7. Evaluate candidate departure times T
    n_candidate_steps = int((search_hours * 60) // step_min)
    candidates_eval = []
    candidates_summary = []

    for step_i in range(n_candidate_steps + 1):
        dep_time = t0_dt + timedelta(minutes=step_i * step_min)
        res = compute_departure_exposure(dep_time, sample_points, windows_by_point, weights, emitting, max_weight)
        candidates_eval.append(res)
        candidates_summary.append({
            "depart_utc": res["depart_utc"],
            "score": res["score"],
            "worst_segment": res["worst_segment"],
            "points": res["points"],
        })

    # 8. Baselines
    depart_now = candidates_summary[0]["score"]
    all_scores = [c["score"] for c in candidates_summary]
    mean_score = round(float(np.mean(all_scores)), 1)
    median_score = round(float(np.median(all_scores)), 1)

    # 9. Best departure (lowest score, tie-break earliest)
    best_candidate = min(candidates_summary, key=lambda c: (c["score"], c["depart_utc"]))
    best_score = best_candidate["score"]
    improvement_vs_now = round(depart_now - best_score, 1)
    improvement_vs_mean = round(mean_score - best_score, 1)

    meaningful = bool(improvement_vs_now >= 5.0)
    if not meaningful:
        note = (
            f"Exposure barely changes with departure time (difference of {improvement_vs_now} points vs now). "
            "Satellite coverage along this route remains relatively uniform across the search window."
        )
    else:
        note = (
            f"Departing at {best_candidate['depart_utc']} achieves a route score of {best_score}, "
            f"reducing exposure by {improvement_vs_now} points compared to departing immediately."
        )

    # 10. Top 5 departures
    top_5 = sorted(
        [{"depart_utc": c["depart_utc"], "score": c["score"]} for c in candidates_summary],
        key=lambda c: (c["score"], c["depart_utc"]),
    )[:5]

    elapsed_ms = round((time.perf_counter() - t_start) * 1000)

    return {
        "route_summary": {
            "total_distance_km": round(total_dist, 1),
            "speed_kmh": speed_kmh,
            "duration_hours": round(route_duration_hours, 2),
            "sample_point_count": len(sample_points),
            "emitting": emitting,
            "search_hours": search_hours,
            "step_min": step_min,
        },
        "candidates": candidates_summary,
        "best": {
            "depart_utc": best_candidate["depart_utc"],
            "score": best_candidate["score"],
            "points": best_candidate["points"],
            "worst_segment": best_candidate["worst_segment"],
        },
        "baselines": {
            "depart_now": depart_now,
            "mean": mean_score,
            "median": median_score,
        },
        "improvement_vs_now": improvement_vs_now,
        "improvement_vs_mean": improvement_vs_mean,
        "meaningful": meaningful,
        "note": note,
        "top_5": top_5,
        "confidence": {s["name"]: s.get("confidence", "Unverified") for s in sats},
        "freshness": {
            "tles": freshness,
            "cloud_sources": list(set(cloud_sources)),
        },
        "skipped": skipped,
        "disclaimer": "Advisory only. Shows what CAN observe a site, not what IS observing. A human decides.",
        "timing_ms": elapsed_ms,
    }
