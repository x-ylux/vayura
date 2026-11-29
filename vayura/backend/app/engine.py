"""Deterministic core: AQI maths, exposure impact, candidate actions.
The LLM may reword advice, but every number comes from here (no invented stats)."""
from typing import Literal
from pydantic import BaseModel, Field

BP = [(0, 9.0, 0, 50), (9.1, 35.4, 51, 100), (35.5, 55.4, 101, 150),
      (55.5, 125.4, 151, 200), (125.5, 225.4, 201, 300), (225.5, 325.4, 301, 500)]
CATS = [(50, "Good"), (100, "Moderate"), (150, "Unhealthy for Sensitive Groups"),
        (200, "Unhealthy"), (300, "Very Unhealthy"), (500, "Hazardous")]
WHO_24H, UG_PER_CIGARETTE = 15.0, 22.0  # WHO 24h guideline; Berkeley Earth rule of thumb


def pm25_to_aqi(c: float) -> int:
    c = int(max(0.0, min(float(c), 500.4)) * 10) / 10
    for lo, hi, a, b in BP:
        if c <= hi:
            return round((b - a) / (hi - lo) * (c - lo) + a)
    return 500


def aqi_to_pm25(aqi: int) -> float:
    for lo, hi, a, b in BP:
        if aqi <= b:
            return round((aqi - a) / (b - a) * (hi - lo) + lo, 1)
    return 500.4


def category(aqi: int) -> str:
    return next(n for m, n in CATS if aqi <= m)


class Household(BaseModel):
    children: bool = False
    elderly: bool = False
    respiratory: bool = False
    purifier: bool = False
    biomass_cooking: bool = False
    commute: Literal["car", "two_wheeler", "bus", "metro", "walk_cycle", "wfh"] = "car"


class AdviceRequest(BaseModel):
    city: str = Field(min_length=1, max_length=80, pattern=r"^[\w\s,.\-']+$")
    aqi: int = Field(ge=0, le=500)
    household: Household = Field(default_factory=Household)
    notes: str = Field("", max_length=300)
    lang: Literal["en", "hi"] = "en"


def summarize(aqi: int) -> dict:
    pm = aqi_to_pm25(aqi)
    return {"aqi": aqi, "pm25": pm, "category": category(aqi),
            "who_multiple": round(pm / WHO_24H, 1), "cigarettes": round(pm / UG_PER_CIGARETTE, 1)}


def candidates(aqi: int, h: Household) -> list[dict]:
    out: list[dict] = []

    def add(id, title, why, impact, cat, on=True):
        if on:
            out.append(dict(id=id, title=title, why=why, impact=impact, category=cat))

    mid, hi = aqi > 100, aqi > 150
    sensitive = h.children or h.elderly or h.respiratory
    add("mask", "Wear a fitted N95/FFP2 mask outdoors",
        "A well-fitting N95 respirator filters at least 95% of airborne particles under standard test conditions.", 90, "routine", mid)
    add("shift", "Choose times when local AQI is lower",
        "Air quality can change through the day. Check recent hourly readings before outdoor activity.", 25, "routine", mid)
    add("sensitive", "Keep children, elders and anyone with breathing issues indoors",
        "Sensitive groups feel effects earlier, so skipping outdoor sport is the highest-value change.", 70, "routine", sensitive and mid)
    add("vent", "Ventilate when outdoor AQI is lower",
        "Use local AQI trends to avoid bringing in outdoor air during higher-pollution periods.", 20, "indoor", mid)
    add("purifier", "Run a HEPA purifier in the main bedroom",
        "A right-sized HEPA purifier typically cuts indoor PM2.5 by 50-80%.", 65, "indoor", mid and not h.purifier)
    add("diy", "Build a DIY box-fan filter (Corsi-Rosenthal cube)",
        "A box fan with four MERV-13 filters removes a large share of particles at a fraction of the cost.", 50, "indoor", mid and not h.purifier)
    add("cook", "Cook with the exhaust on; stop burning wood, dung or waste",
        "Biomass smoke is both a local emission source and a major indoor PM2.5 source.", 30, "indoor", h.biomass_cooking)
    add("wfh", "Work from home on Unhealthy+ days",
        "Skipping the commute removes outdoor exposure and your trip's emissions.", 40, "transit", hi and h.commute != "wfh")
    add("transit", "Swap car or two-wheeler trips for metro, bus or a carpool",
        "Fewer tailpipes on the road lowers street-level PM2.5 for everyone nearby.", 15, "transit", h.commute in ("car", "two_wheeler"))
    add("nofire", "Don't burn leaves, trash or wood for warmth",
        "Open burning spikes neighbourhood PM2.5; use layers or electric heating instead.", 20, "community", mid)
    add("community", "Start a building-level no-burning pledge and shared clean-air room",
        "Collective rules cut emissions more than individual effort and protect neighbours without purifiers.", 10, "community")
    return out


def combined_cut(actions: list[dict], n: int = 4) -> int:
    left = 1.0
    for a in sorted(actions, key=lambda x: -x["impact"])[:n]:
        left *= 1 - a["impact"] / 100
    return min(95, round((1 - left) * 100))


def build(req: AdviceRequest) -> tuple[dict, list[dict]]:
    base = summarize(req.aqi)
    acts = sorted(candidates(req.aqi, req.household), key=lambda x: -x["impact"])[:7]
    base["combined_cut"] = combined_cut(acts)
    base["cigarettes_after"] = round(base["cigarettes"] * (1 - base["combined_cut"] / 100), 1)
    return base, acts
