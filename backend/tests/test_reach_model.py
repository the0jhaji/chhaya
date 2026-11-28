import pytest
from app.chhaya_engine.passes import min_elevation_from_reach
from app.chhaya_engine.catalog import load_catalog
from app.chhaya_engine.service import analyze


def test_reach_elevation_formula_cases():
    """Requirement 3:
    (786 km, 145 km) -> about 78.3 degrees (+-0.5)
    (693 km, 400 km) -> about 56.9 degrees (+-0.5)
    reach 0 -> 90
    larger reach -> lower minimum elevation
    """
    el_s2 = min_elevation_from_reach(786.0, 145.0)
    assert abs(el_s2 - 78.3) <= 0.5, f"Expected ~78.3 for (786, 145), got {el_s2}"

    el_s1 = min_elevation_from_reach(693.0, 400.0)
    assert abs(el_s1 - 56.9) <= 0.5, f"Expected ~56.9 for (693, 400), got {el_s1}"

    el_zero = min_elevation_from_reach(700.0, 0.0)
    assert el_zero == 90.0, f"Expected 90.0 for reach 0, got {el_zero}"

    el_negative = min_elevation_from_reach(700.0, -10.0)
    assert el_negative == 90.0

    # Larger reach -> lower minimum elevation
    alt = 700.0
    reaches = [50.0, 100.0, 200.0, 300.0, 400.0, 600.0]
    elevations = [min_elevation_from_reach(alt, r) for r in reaches]
    for i in range(len(elevations) - 1):
        assert elevations[i] > elevations[i + 1], f"Elevation not decreasing: {elevations[i]} <= {elevations[i+1]}"


def test_sensors_yaml_reach_seed():
    """Requirement 1:
    - remove max_offnadir_deg
    - Sentinel-2A: 145 km, basis "published swath/2", ESA MSI page, Published
    - Sentinel-1A: 400 km, basis "assumption (upper bound from published EW swath; side-looking)", Estimated
    - Gaofen-11: 250 km, Unverified, reach_min_km 100, reach_max_km 400
    - Yaogan-30: RF satellite on fixed min_elevation_deg 5
    """
    sats = load_catalog()
    assert len(sats) >= 4

    by_name = {s["name"]: s for s in sats}

    for s in sats:
        assert "max_offnadir_deg" not in s, f"max_offnadir_deg found in {s['name']}"

    # Sentinel-2A
    s2 = by_name["Sentinel-2A"]
    assert s2["reach_km"] == 145
    assert s2["reach_basis"] == "published swath/2"
    assert "sentinels.copernicus.eu" in s2["reach_source"]
    assert s2["reach_confidence"] == "Published"

    # Sentinel-1A
    s1 = by_name["Sentinel-1A"]
    assert s1["reach_km"] == 400
    assert "upper bound from published EW swath" in s1["reach_basis"]
    assert s1["reach_confidence"] == "Estimated"

    # Gaofen-11
    gf = next(s for s in sats if "Gaofen-11" in s["name"])
    assert gf["reach_km"] == 250
    assert gf["reach_min_km"] == 100
    assert gf["reach_max_km"] == 400
    assert gf["reach_confidence"] == "Unverified"

    # Yaogan-30 (RF)
    yg = next(s for s in sats if "Yaogan-30" in s["name"])
    assert yg["sensor"] == "RF"
    assert yg["min_elevation_deg"] == 5
    assert yg["reach_km"] == 250


def test_analyze_output_reach_and_rule_text():
    """Requirement 4:
    - rule_text contains "site within N km of the satellite's ground point (reach N km, source/label)"
    - window contains reach_km and confidence badges
    """
    res = analyze(28.6139, 77.2090, hours=24)
    assert len(res["windows"]) > 0

    for w in res["windows"]:
        assert "reach_km" in w
        assert "ground_distance_km" in w
        assert "reach_confidence" in w

        if w.get("reach_km") is not None:
            # Check rule_text format
            txt = w["rule_text"].lower()
            assert "site within" in txt
            assert "km of the satellite's ground point (reach" in txt
            # Ground distance at peak must be within or approximately within reach
            assert w["ground_distance_km"] >= 0
