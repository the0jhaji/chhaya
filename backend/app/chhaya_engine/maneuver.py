import math
from datetime import datetime, timezone
from typing import Any
import numpy as np

from .catalog import load_catalog, load_rules
from .passes import ts
from .spacetrack import load_local_tle_history

MU_KM3_S2 = 398600.4418


def parse_orbital_elements(l1: str, l2: str) -> dict[str, Any]:
    """Computes semi-major axis a (km), inclination (deg), eccentricity,

    and epoch from TLE lines.
    """
    l1 = l1.strip()
    l2 = l2.strip()
    if len(l1) < 68 or len(l2) < 68:
        raise ValueError("Invalid TLE line length")

    # Inclination in degrees: cols 9-16 (0-indexed 8:16)
    inc_deg = float(l2[8:16].strip())

    # Eccentricity (with assumed leading decimal point): cols 27-33 (0-indexed 26:33)
    ecc_str = "0." + l2[26:33].strip()
    ecc = float(ecc_str)

    # Mean motion in revolutions per day: cols 53-63 (0-indexed 52:63)
    n_rev_day = float(l2[52:63].strip())

    # Mean motion n in rad/s: n_rev_day * 2*pi / 86400
    n_rad_s = n_rev_day * (2.0 * math.pi) / 86400.0

    # Semi-major axis a = (mu / n^2)^(1/3)
    a_km = (MU_KM3_S2 / (n_rad_s ** 2)) ** (1.0 / 3.0)

    # Parse epoch from Line 1 (cols 19-32, 0-indexed 18:32)
    # Format: YYDDD.DDDDDDDD
    epoch_str = l1[18:32].strip()
    yy = int(epoch_str[:2])
    year = 2000 + yy if yy < 57 else 1900 + yy
    day_fraction = float(epoch_str[2:])
    # Skyfield EarthSatellite epoch can also give exact datetime
    from skyfield.api import EarthSatellite
    sat = EarthSatellite(l1, l2, "TEMP", ts)
    epoch_dt = sat.epoch.utc_datetime()
    epoch_iso = epoch_dt.strftime("%Y-%m-%dT%H:%M:%SZ")

    return {
        "a_km": round(a_km, 4),
        "inc_deg": round(inc_deg, 4),
        "ecc": round(ecc, 6),
        "n_rev_day": round(n_rev_day, 6),
        "epoch_dt": epoch_dt,
        "epoch_iso": epoch_iso,
    }


def analyze_maneuvers(
    snapshots: list[dict[str, Any]],
    rules: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Analyzes consecutive snapshots for semi-major axis, inclination, and eccentricity changes.

    Flags possible maneuvers when |delta a| >= 1.0 km (after rolling-median drift subtraction)
    or |delta inclination| >= 0.01 deg.
    """
    if rules is None:
        rules = load_rules()
    thresh = rules.get("maneuver_thresholds", {"delta_a_km": 1.0, "delta_inc_deg": 0.01})
    thresh_a = float(thresh.get("delta_a_km", 1.0))
    thresh_inc = float(thresh.get("delta_inc_deg", 0.01))

    if not snapshots:
        return {
            "snapshots_count": 0,
            "maneuver_detected": False,
            "confidence": "Estimated",
            "explanation": "No historical snapshots available to establish baseline orbit drift.",
            "latest_elements": None,
            "latest_delta": None,
            "events": [],
        }

    # Parse and sort by epoch
    parsed = []
    for s in snapshots:
        try:
            elem = parse_orbital_elements(s["l1"], s["l2"])
            parsed.append({**elem, "name": s.get("name"), "source": s.get("source")})
        except Exception:
            continue

    parsed.sort(key=lambda x: x["epoch_dt"])

    if len(parsed) < 2:
        elem = parsed[0] if parsed else None
        return {
            "snapshots_count": len(parsed),
            "maneuver_detected": False,
            "confidence": "Estimated",
            "explanation": "Single snapshot available; multiple snapshots required to compute orbit delta.",
            "latest_elements": {
                "a_km": elem["a_km"],
                "inc_deg": elem["inc_deg"],
                "ecc": elem["ecc"],
                "epoch_iso": elem["epoch_iso"],
            } if elem else None,
            "latest_delta": None,
            "events": [],
        }

    # Compute consecutive deltas
    deltas = []
    for i in range(1, len(parsed)):
        prev = parsed[i - 1]
        curr = parsed[i]
        da = curr["a_km"] - prev["a_km"]
        dinc = curr["inc_deg"] - prev["inc_deg"]
        decc = curr["ecc"] - prev["ecc"]
        dt_days = max(1e-4, (curr["epoch_dt"] - prev["epoch_dt"]).total_seconds() / 86400.0)
        deltas.append({
            "idx": i,
            "epoch_iso": curr["epoch_iso"],
            "prev_epoch_iso": prev["epoch_iso"],
            "dt_days": round(dt_days, 3),
            "da": da,
            "dinc": dinc,
            "decc": decc,
        })

    # Rolling median drift removal for da
    da_values = np.array([d["da"] for d in deltas])
    events = []
    maneuver_detected = False

    for i, d in enumerate(deltas):
        # Window of up to 5 points around or before this index
        w_start = max(0, i - 2)
        w_end = min(len(da_values), i + 3)
        window = da_values[w_start:w_end]
        median_drift = float(np.median(window)) if len(window) > 0 else 0.0
        da_corrected = d["da"] - median_drift

        d["da_corrected"] = round(da_corrected, 4)
        d["median_drift"] = round(median_drift, 4)

        reasons = []
        if abs(da_corrected) >= thresh_a:
            reasons.append(f"|delta a (drift-corrected)| = {abs(da_corrected):.2f} km >= {thresh_a} km")
        if abs(d["dinc"]) >= thresh_inc:
            reasons.append(f"|delta inc| = {abs(d['dinc']):.4f}° >= {thresh_inc}°")

        if reasons:
            events.append({
                "epoch_iso": d["epoch_iso"],
                "prev_epoch_iso": d["prev_epoch_iso"],
                "delta_a_km": round(d["da"], 3),
                "delta_a_corrected_km": round(da_corrected, 3),
                "delta_inc_deg": round(d["dinc"], 4),
                "delta_ecc": round(d["decc"], 6),
                "dt_days": d["dt_days"],
                "reasons": reasons,
                "label": "Possible maneuver",
            })

    # Most recent pair
    last_d = deltas[-1]
    last_p = parsed[-1]

    # Overall maneuver_detected flag considers the latest pair or recent event
    maneuver_detected = bool(events and events[-1]["epoch_iso"] == last_d["epoch_iso"])

    explanation = (
        "Estimated. Atmospheric drag and noisy TLE fitting cause small baseline drift. "
        "Deviations exceeding thresholds after rolling-median subtraction indicate potential orbital maneuvers."
    )

    return {
        "snapshots_count": len(parsed),
        "maneuver_detected": maneuver_detected,
        "confidence": "Estimated",
        "explanation": explanation,
        "latest_elements": {
            "a_km": last_p["a_km"],
            "inc_deg": last_p["inc_deg"],
            "ecc": last_p["ecc"],
            "epoch_iso": last_p["epoch_iso"],
        },
        "latest_delta": {
            "epoch_iso": last_d["epoch_iso"],
            "prev_epoch_iso": last_d["prev_epoch_iso"],
            "delta_a_km": round(last_d["da"], 3),
            "delta_a_corrected_km": round(last_d.get("da_corrected", last_d["da"]), 3),
            "delta_inc_deg": round(last_d["dinc"], 4),
            "delta_ecc": round(last_d["decc"], 6),
            "dt_days": last_d["dt_days"],
        },
        "events": events,
    }


def get_all_maneuvers() -> dict[str, Any]:
    """Returns maneuver analysis for all catalog satellites."""
    rules = load_rules()
    sats = load_catalog()
    now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

    results = []
    for s in sats:
        norad_id = s.get("norad_id")
        if not norad_id:
            continue
        history = load_local_tle_history(norad_id)
        analysis = analyze_maneuvers(history, rules)
        results.append({
            "satellite": s["name"],
            "norad_id": norad_id,
            "sensor": s.get("sensor"),
            "confidence": "Estimated",
            **analysis,
        })

    thresh = rules.get("maneuver_thresholds", {"delta_a_km": 1.0, "delta_inc_deg": 0.01})
    return {
        "generated_utc": now_iso,
        "thresholds": thresh,
        "satellites": results,
    }
