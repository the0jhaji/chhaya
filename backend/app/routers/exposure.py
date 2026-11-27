import json
from pathlib import Path
from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, Field

from ..chhaya_engine.service import analyze, compute_positions
from ..chhaya_engine.grounding import check_brief, template_brief
from ..chhaya_engine.qa import answer
from ..chhaya_engine.brief import make_brief
from ..chhaya_engine.route import plan_route_exposure

router = APIRouter(prefix="/chhaya", tags=["chhaya"])

class ExposureReq(BaseModel):
    lat: float = Field(ge=-90, le=90)
    lon: float = Field(ge=-180, le=180)
    hours: int = Field(72, ge=1, le=96)
    emitting: bool = False

@router.post("/exposure")
def exposure(req: ExposureReq):
    return analyze(req.lat, req.lon, req.hours, req.emitting)

class BriefReq(BaseModel):
    result: dict
    brief: str | None = None     # text from your existing Groq call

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

@router.get("/positions")
def positions_get(
    hours: float = Query(24.0, ge=0.1, le=96.0),
    step_s: int = Query(120, ge=10, le=3600),
    satellites: list[str] | None = Query(None),
):
    return compute_positions(hours=hours, step_s=step_s, satellite_names=satellites)

@router.post("/positions")
def positions_post(req: PositionsReq = PositionsReq()):
    return compute_positions(hours=req.hours, step_s=req.step_s, satellite_names=req.satellites)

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

