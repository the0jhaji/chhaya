def classify(sensor, sun_alt, cloud, rules):
    o = rules["optical"]
    if sensor == "SAR":
        return "HIGH", "sar_all_weather"
    if sensor == "RF":
        return "EMISSION", "rf_sensing"
    if sun_alt < o["min_sun_alt_deg"]:
        return "LOW", "optical_night"
    if cloud is None:
        return "MEDIUM", "optical_cloud_unknown"
    if cloud >= o["cloud_low_above"]:
        return "LOW", "optical_cloudy"
    if cloud < o["cloud_high_below"]:
        return "HIGH", "optical_clear"
    return "MEDIUM", "optical_partial_cloud"

def _weight(w, weights, emitting):
    if w["risk"] == "EMISSION" and not emitting:
        return 0.0
    return weights[w["risk"]]

def minute_profile(windows, t0_dt, hours, weights, emitting):
    n = hours * 60
    arr = [0.0] * n
    for w in windows:
        wt = _weight(w, weights, emitting)
        s = int((w["start_dt"] - t0_dt).total_seconds() // 60)
        e = int((w["end_dt"] - t0_dt).total_seconds() // 60) + 1
        for i in range(max(0, s), min(n, e)):
            arr[i] = max(arr[i], wt)       # overlapping windows are not double counted
    return arr

def exposure_score(profile):
    return round(100.0 * sum(profile) / len(profile), 1) if profile else 0.0

def quiet_windows(profile, t0_dt, quiet_max):
    """Runs of minutes where no effective sensor access exists."""
    from datetime import timedelta
    out, start = [], None
    for i, v in enumerate(profile + [9.9]):
        if v <= quiet_max and start is None:
            start = i
        elif v > quiet_max and start is not None:
            out.append((t0_dt + timedelta(minutes=start), t0_dt + timedelta(minutes=i)))
            start = None
    return out
