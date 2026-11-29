# Vayura — clean-air navigator

Vayura helps people check air quality for their current area or another place
they choose. It combines live and historical air-quality information with
practical, household-aware guidance.

## Chosen vertical

**Environmental health and clean-air awareness.** Vayura is designed for
individuals and families who want to understand local air quality, notice how
it changes over time, and consider practical ways to reduce exposure. It is an
informational tool, not a medical service or a replacement for official local
air-quality alerts.

## Approach and logic

- **Location choice:** Users can enter a city or area, or choose to share their
  device location. The browser asks for permission; the app does not request
  coordinates until the user chooses location detection.
- **Air-quality data:** Open-Meteo provides current and historical modelled
  AQI and pollutant data. For detected coordinates, OpenStreetMap's Nominatim
  service is used to find a readable place name.
- **Rules-based guidance:** The backend assigns AQI categories, prepares
  household-aware actions, and calculates supporting estimates using fixed
  rules. Actions can depend on factors such as children or older adults in the
  household, respiratory sensitivity, purifier use, cooking fuel, and commute
  type.
- **Optional GenAI:** If `GEMINI_API_KEY` is configured, Google Gemini can
  personalize the wording of the prepared advice. It is not used to measure
  air quality or calculate AQI. Without the key, Vayura returns its
  rules-based advice.
- **Clear failures:** A location with no search result is reported separately
  from an unavailable data provider, so users can tell whether to try another
  place or try again later.

## How the solution works

1. The browser app lets the user search for a place or explicitly request
   device location. For device location, the backend looks up AQI data for the
   coordinates and reverse-geocodes them to show a place name.
2. The dashboard displays the current US AQI, key pollutants, weather context,
   and nearby regional model samples. These regional samples are not
   street-level sensor readings.
3. The history chart requests AQI and pollutant trends for a day, week, month,
   or year. The year view groups hourly provider data into daily averages.
4. The advice form sends the selected AQI and household information to the
   FastAPI backend. Its rules engine builds the advice first; Gemini can
   optionally personalize the text. The frontend displays whether advice came
   from the GenAI service or the rules engine.

The frontend is served by the FastAPI app. Its main API routes are
`/api/air` for current AQI, `/api/air/history` for historical trends,
`/api/telemetry` for weather and regional samples, and `/api/advice` for
guidance. `/api/health` reports whether the optional Gemini key is configured.

## Assumptions and limitations

- AQI is shown on the US AQI scale. Coverage and available pollutants depend on
  the external data provider and selected location.
- Open-Meteo air-quality and regional-grid values are modelled data, not
  readings from a sensor installed at the user's exact address. Data may be
  missing or delayed for some places or time ranges.
- Location detection requires browser permission. When selected, coordinates
  are sent to Open-Meteo for air-quality data and to Nominatim to name the
  location. See the [Nominatim usage policy](https://operations.osmfoundation.org/policies/nominatim/).
- Advice is general information, not medical advice. Exposure-reduction and
  cigarette-equivalent figures are illustrative estimates, not measured
  outcomes; real-world effects vary and actions can overlap.
- When Gemini is enabled, the advice request—including the selected city,
  AQI summary, household profile, language, and optional notes—is sent to
  Google's Gemini API for wording personalization. Do not enter sensitive
  personal information in optional notes. The API key belongs in the server
  environment, never in frontend code.
- Reverse lookups are cached and limited to one request per second. Set
  `NOMINATIM_REVERSE_URL` to use a compatible reverse-geocoding endpoint.
- On serverless hosting, the in-memory API rate limit is best-effort per
  function instance; it is not a shared or durable quota.

## Run locally

In PowerShell, from this project directory:

```powershell
Set-Location backend
python -m pip install -r requirements-dev.txt
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
python -m uvicorn app.main:app --reload
```

Open `http://localhost:8000`. `GEMINI_API_KEY` is optional; without it,
Vayura uses the built-in rules engine. Run tests with `python -m pytest` from
the `backend` directory.

Manual PM2.5-to-AQI conversions use the current
[AirNow technical assistance document](https://www.airnow.gov/publications/air-quality-index/technical-assistance-document-for-reporting-the-daily-aqi/).

## Deploy on Vercel

Import this repository into Vercel and set **Root Directory** to `vayura`.
Use the **Python** framework preset, with the install command
`pip install -r backend/requirements.txt`. The app entry point is
`backend.app.main:app`; the frontend is served by the app's static mount. No
separate build command is required.

`GEMINI_API_KEY` is optional; add it as a Vercel environment variable only if
AI-personalized advice is wanted. Configure deployment secrets in Vercel; do
not upload or commit `backend/.env`.
