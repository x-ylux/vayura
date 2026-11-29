import os, time
from collections import defaultdict, deque
from pathlib import Path
from typing import Literal
from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from . import engine, llm

app = FastAPI(title="Vayura", docs_url=None, redoc_url=None)
LIMIT = int(os.getenv("RATE_LIMIT_PER_MIN", "30"))
hits: dict[str, deque] = defaultdict(deque)
CSP = ("default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; "
       "connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'")
LOCATION = r"^[\w\s,.\-']+$"


@app.middleware("http")
async def guard(request: Request, call_next):
    if request.url.path.startswith("/api/"):
        ip, now = (request.client.host if request.client else "?"), time.time()
        q = hits[ip]
        while q and now - q[0] > 60:
            q.popleft()
        if len(q) >= LIMIT:
            return JSONResponse({"detail": "Too many requests, please wait a minute."}, 429,
                                headers={"Retry-After": "60"})
        q.append(now)
        if len(hits) > 10_000:
            hits.clear()
    resp = await call_next(request)
    resp.headers.update({"Content-Security-Policy": CSP, "X-Content-Type-Options": "nosniff",
                         "Referrer-Policy": "no-referrer", "X-Frame-Options": "DENY",
                         "Permissions-Policy": "geolocation=(self), camera=(), microphone=()"})
    if request.url.path.startswith("/api/"):
        resp.headers["Cache-Control"] = "no-store"
    return resp


@app.get("/api/health")
async def health():
    return {"status": "ok", "genai": bool(os.getenv("GEMINI_API_KEY", "").strip())}


@app.get("/api/air")
async def air(
    city: str | None = Query(None, min_length=1, max_length=80, pattern=LOCATION),
    latitude: float | None = Query(None, ge=-90, le=90),
    longitude: float | None = Query(None, ge=-180, le=180),
):
    has_coordinates = latitude is not None and longitude is not None
    if (latitude is None) != (longitude is None) or (city is not None) == has_coordinates:
        raise HTTPException(422, "Provide either a city or both location coordinates.")
    try:
        data = (
            await llm.live_air_at(latitude, longitude)
            if has_coordinates
            else await llm.live_air(city)
        )
    except llm.LocationNotFound:
        raise HTTPException(404, "No matching location was found.")
    except llm.DataProviderError:
        raise HTTPException(502, "The live air-quality provider is temporarily unavailable.")
    if not data:
        raise HTTPException(502, "Live AQI data is unavailable for this location.")
    return data


@app.get("/api/air/history")
async def air_history(
    latitude: float = Query(ge=-90, le=90),
    longitude: float = Query(ge=-180, le=180),
    period: Literal["day", "week", "month", "year"] = "day",
):
    data = await llm.air_history(latitude, longitude, period)
    if not data:
        raise HTTPException(502, "Historical AQI data is unavailable for this location.")
    return data


@app.get("/api/telemetry")
async def telemetry(
    latitude: float = Query(ge=-90, le=90),
    longitude: float = Query(ge=-180, le=180),
):
    data = await llm.telemetry(latitude, longitude)
    if data["weather"] is None and data["grid"] is None:
        raise HTTPException(502, "Weather and regional AQI telemetry are unavailable.")
    return data


@app.post("/api/advice")
async def advice(req: engine.AdviceRequest):
    base, acts = engine.build(req)
    ai = await llm.personalize(req, base, acts)
    for a in acts:
        if ai and a["id"] in ai["actions"]:
            a["title"], a["why"] = ai["actions"][a["id"]]
    summary = ai["summary"] if ai else (
        f"AQI {base['aqi']} ({base['category']}) in {req.city} is about {base['who_multiple']}x the WHO daily guideline. "
        f"The steps below could cut your exposure by roughly {base['combined_cut']}%.")
    return {"stats": base, "summary": summary, "actions": acts, "source": "genai" if ai else "rules"}


app.mount("/", StaticFiles(directory=Path(__file__).resolve().parents[2] / "frontend", html=True))
