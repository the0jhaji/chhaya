from ..chhaya_engine.whatif import simulate_whatif
import json
from pathlib import Path
from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, Field

from ..chhaya_engine.service import analyze, compute_positions, replay_sindoor
from ..chhaya_engine.grounding import check_brief, template_brief
from ..chhaya_engine.qa import answer
from ..chhaya_engine.brief import make_brief
from ..chhaya_engine.route import plan_route_exposure
from ..chhaya_engine.maneuver import get_all_maneuvers
from ..chhaya_engine.spacetrack import SpaceTrackClient

router = APIRouter(prefix="/chhaya", tags=["chhaya"])

class ExposureReq(BaseModel):
    lat: float = Field(ge=-90, le=90)
    lon: float = Field(ge=-180, le=180)
    hours: int = Field(72, ge=1, le=96)
    emitting: bool = False
    as_of: str | None = None

@router.post("/exposure")
def exposure(req: ExposureReq):
    return analyze(req.lat, req.lon, req.hours, req.emitting, as_of=req.as_of)

class BriefReq(BaseModel):
    result: dict
    brief: str | None = None

@router.post("/brief-check")
def brief_check(req: BriefReq):
    if req.brief:
        chk = check_brief(req.brief, json.dumps(req.result))
        if chk["grounded"]:
            return {"brief": req.brief, **chk}
    return {"brief": template_brief(req.result), "grounded": True, "fallback": True}

class BriefGenReq(BaseModel):
    result: dict

@router.post("/brief")
def brief(req: BriefGenReq):
    return make_brief(req.result)

class PositionsReq(BaseModel):
    hours: float = Field(24.0, ge=0.1, le=96.0)
    step_s: int = Field(120, ge=10, le=3600)
    satellites: list[str] | None = None
    as_of: str | None = None

@router.get("/positions")
def positions_get(
    hours: float = Query(24.0, ge=0.1, le=96.0),
    step_s: int = Query(120, ge=10, le=3600),
    satellites: list[str] | None = Query(None),
    as_of: str | None = Query(None),
):
    return compute_positions(hours=hours, step_s=step_s, satellite_names=satellites, as_of=as_of)

@router.post("/positions")
def positions_post(req: PositionsReq = PositionsReq()):
    return compute_positions(hours=req.hours, step_s=req.step_s, satellite_names=req.satellites, as_of=req.as_of)

class AskReq(BaseModel):
    question: str = Field(min_length=2, max_length=200)
    result: dict

@router.post("/ask")
def ask(req: AskReq):
    return answer(req.question, req.result)

@router.get("/reported-pattern")
def reported_pattern():
    p = Path(__file__).resolve().parent.parent / "data" / "reported_pattern.json"
    return json.loads(p.read_text(encoding="utf-8"))

@router.get("/case-files")
def case_files():
    p = Path(__file__).resolve().parent.parent / "data" / "case_files.json"
    if not p.exists():
        raise HTTPException(status_code=404, detail="case_files.json not found")
    return json.loads(p.read_text(encoding="utf-8"))

@router.get("/replay/sindoor")
def sindoor_replay(as_of: str = Query("2025-05-06T00:00:00Z")):
    try:
        return replay_sindoor(as_of=as_of)
    except Exception as ex:
        raise HTTPException(status_code=400, detail=f"Replay failed: {str(ex)}")

@router.get("/maneuvers")
def maneuvers():
    return get_all_maneuvers()

@router.get("/spacetrack/history")
def spacetrack_history(
    norad_id: int = Query(...),
    start_date: str = Query("2025-05-01"),
    end_date: str = Query("2025-05-10"),
):
    client = SpaceTrackClient()
    return client.fetch_gp_history(norad_id, start_date, end_date)

class Waypoint(BaseModel):
    lat: float = Field(ge=-90.0, le=90.0)
    lon: float = Field(ge=-180.0, le=180.0)

class RouteReq(BaseModel):
    waypoints: list[Waypoint] = Field(min_length=2, max_length=20)
    speed_kmh: float = Field(60.0, ge=10.0, le=120.0)
    search_hours: float = Field(24.0, ge=1.0, le=48.0)
    step_min: int = Field(15, ge=5, le=60)
    emitting: bool = False

@router.post("/route")
def route_planner(req: RouteReq):
    try:
        wps = [wp.model_dump() for wp in req.waypoints]
        return plan_route_exposure(
            waypoints=wps,
            speed_kmh=req.speed_kmh,
            search_hours=req.search_hours,
            step_min=req.step_min,
            emitting=req.emitting,
        )
    except ValueError as ex:
        raise HTTPException(status_code=400, detail=str(ex))


class WhatIfReq(BaseModel):
    lat: float = Field(ge=-90.0, le=90.0)
    lon: float = Field(ge=-180.0, le=180.0)
    hours: int = Field(72, ge=1, le=96)
    emitting: bool = False
    satellite: str = Field(..., min_length=1)
    delta_a_km: float = Field(0.0, ge=-50.0, le=50.0)
    reach_km: float | None = None
    maneuver_at_hours: float = Field(0.0, ge=0.0)

@router.post("/whatif")
def whatif(req: WhatIfReq):
    try:
        return simulate_whatif(
            lat=req.lat,
            lon=req.lon,
            hours=req.hours,
            emitting=req.emitting,
            satellite_name=req.satellite,
            delta_a_km=req.delta_a_km,
            reach_km=req.reach_km,
            maneuver_at_hours=req.maneuver_at_hours,
        )
    except ValueError as ex:
        raise HTTPException(status_code=400, detail=str(ex))
