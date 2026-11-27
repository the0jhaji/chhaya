def impact(result):
    w = result["windows"]
    optical = [x for x in w if x["sensor"] == "OPTICAL"]
    usable = sum(1 for x in optical if x["risk"] in ("HIGH", "MEDIUM"))
    count = lambda s: sum(1 for x in w if x["sensor"] == s)
    return {
        "hours_analysed": result["hours"],
        "optical_passes": len(optical),
        "optical_usable_under_forecast_cloud": usable,
        "optical_limited_by_night_or_cloud": len(optical) - usable,
        "sar_passes": count("SAR"),
        "rf_sensing_passes": count("RF"),
        "quiet_window_hours": result.get("quiet_hours", 0),
        "exposure_score": result["exposure_score"],
        "note": "Counts of modelled access windows. Shows what CAN observe, not what IS observing.",
    }
