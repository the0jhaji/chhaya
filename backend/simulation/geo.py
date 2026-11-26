"""Lightweight geographic helpers for synthetic positions."""

from __future__ import annotations

import math

METERS_PER_DEG_LAT = 111_320.0
EARTH_RADIUS_M = 6_371_000.0


def haversine_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    d_phi = math.radians(lat2 - lat1)
    d_lambda = math.radians(lon2 - lon1)
    a = math.sin(d_phi / 2) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(d_lambda / 2) ** 2
    c = 2 * math.atan2(math.sqrt(a), math.sqrt(max(0.0, 1.0 - a)))
    return EARTH_RADIUS_M * c


def spatial_distance_m(
    lat1: float,
    lon1: float,
    alt1: float,
    lat2: float,
    lon2: float,
    alt2: float,
) -> float:
    return math.hypot(haversine_m(lat1, lon1, lat2, lon2), alt2 - alt1)


def meters_per_deg_lon(lat: float) -> float:
    return METERS_PER_DEG_LAT * max(math.cos(math.radians(lat)), 0.2)
