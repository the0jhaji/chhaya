def compute_counterfactuals(sensor: str, reason_code: str, sun_alt: float, cloud_pct: float | None, rules: dict) -> list[dict]:
    """
    Deterministic counterfactuals computed from rules.yaml.
    Explains which threshold changes would transition the window into a different risk class.
    """
    o = rules.get("optical", {"min_sun_alt_deg": 5, "cloud_high_below": 30, "cloud_low_above": 70})
    min_sun = o["min_sun_alt_deg"]
    cloud_lo = o["cloud_high_below"]
    cloud_hi = o["cloud_low_above"]

    if sensor == "SAR":
        return [
            {
                "condition": f"cloud >= {cloud_hi}% or darkness",
                "becomes": "HIGH (invariant: SAR penetrates cloud and darkness)",
            },
            {
                "condition": "satellite sensor offline or inactive",
                "becomes": "QUIET",
            },
        ]

    if sensor == "RF":
        return [
            {
                "condition": "ground radio/radar silence (emitting = false)",
                "becomes": "QUIET",
            },
            {
                "condition": "active transmissions present (emitting = true)",
                "becomes": "EMISSION",
            },
        ]

    # OPTICAL
    if reason_code == "optical_clear":
        return [
            {"condition": f"cloud >= {cloud_hi}%", "becomes": "LOW"},
            {"condition": f"{cloud_lo}% <= cloud < {cloud_hi}%", "becomes": "MEDIUM"},
            {"condition": f"sun_alt < {min_sun}°", "becomes": "LOW"},
        ]
    elif reason_code == "optical_partial_cloud":
        return [
            {"condition": f"cloud < {cloud_lo}%", "becomes": "HIGH"},
            {"condition": f"cloud >= {cloud_hi}%", "becomes": "LOW"},
            {"condition": f"sun_alt < {min_sun}°", "becomes": "LOW"},
        ]
    elif reason_code == "optical_cloudy":
        return [
            {"condition": f"cloud < {cloud_lo}%", "becomes": "HIGH"},
            {"condition": f"{cloud_lo}% <= cloud < {cloud_hi}%", "becomes": "MEDIUM"},
            {"condition": f"sun_alt < {min_sun}°", "becomes": "LOW"},
        ]
    elif reason_code == "optical_night":
        return [
            {"condition": f"sun_alt >= {min_sun}° and cloud < {cloud_lo}%", "becomes": "HIGH"},
            {"condition": f"sun_alt >= {min_sun}° and cloud >= {cloud_lo}%", "becomes": "MEDIUM"},
        ]
    elif reason_code == "optical_cloud_unknown":
        return [
            {"condition": f"cloud < {cloud_lo}%", "becomes": "HIGH"},
            {"condition": f"cloud >= {cloud_hi}%", "becomes": "LOW"},
            {"condition": f"sun_alt < {min_sun}°", "becomes": "LOW"},
        ]

    return [
        {"condition": f"sun_alt < {min_sun}°", "becomes": "LOW"},
        {"condition": f"cloud >= {cloud_hi}%", "becomes": "LOW"},
    ]


def get_rule_inputs(sensor: str, sun_alt: float, cloud_pct: float | None, rules: dict, el_min: float) -> dict:
    """Returns the input metrics and threshold parameters evaluated for this window."""
    o = rules.get("optical", {"min_sun_alt_deg": 5, "cloud_high_below": 30, "cloud_low_above": 70})
    if sensor == "OPTICAL":
        return {
            "min_sun_alt_deg": o["min_sun_alt_deg"],
            "cloud_high_below": o["cloud_high_below"],
            "cloud_low_above": o["cloud_low_above"],
            "sun_alt_deg": round(float(sun_alt), 1),
            "cloud_pct": float(cloud_pct) if cloud_pct is not None else None,
            "min_elevation_deg": round(float(el_min), 1),
        }
    if sensor == "SAR":
        return {
            "sensor": "SAR",
            "min_elevation_deg": round(float(el_min), 1),
            "all_weather": True,
            "day_night_capable": True,
        }
    return {
        "sensor": "RF",
        "min_elevation_deg": round(float(el_min), 1),
        "detects_ground_emissions": True,
    }
