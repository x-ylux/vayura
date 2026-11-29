# Vayura – GenAI clean-air navigator
## Run locally

In PowerShell, from this directory:

```powershell
Set-Location backend
python -m pip install -r requirements-dev.txt
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
python -m uvicorn app.main:app --reload
```

Open `http://localhost:8000`. `GEMINI_API_KEY` is optional; without it, Vayura
uses the built-in rules engine. Run tests with `python -m pytest` from `backend`.

## Design and data

The deterministic engine owns AQI calculations and advice figures; Gemini only
personalizes wording. User notes are treated as untrusted input and model output
is validated before use. Open-Meteo supplies current and historical modelled
AQI, weather, and regional grid samples; the grid is not street-level sensor
data. OpenStreetMap reverse geocoding names detected locations. Browser-detected
coordinates are sent to those providers only after the user chooses location
detection. Reverse lookups are cached and limited to one request per second;
see the linked Nominatim usage policy. Set `NOMINATIM_REVERSE_URL` to use a
compatible endpoint. Manual PM2.5-to-AQI conversions use the current
[AirNow technical assistance document](https://www.airnow.gov/publications/air-quality-index/technical-assistance-document-for-reporting-the-daily-aqi/).

## Deploy on Vercel

Import this repository into Vercel and set **Root Directory** to `vayura`. Vercel uses
the Python 3.12 runtime and loads the FastAPI app from `backend.app.main:app`;
the frontend is served by the app's static mount. No separate build command is
required.

`GEMINI_API_KEY` is optional; add it as a Vercel environment variable only if
AI-personalized advice is wanted. The app uses its rules-based advice without it.
Do not upload or commit `backend/.env`; configure deployment secrets in Vercel.

The in-memory API rate limit is per function instance, so it is best-effort on
serverless hosting and is not a shared, durable quota.
