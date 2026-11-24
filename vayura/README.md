# Vayura – GenAI clean-air navigator
Run:  `cd backend && pip install -r requirements.txt && cp .env.example .env`
      `export ANTHROPIC_API_KEY=...  # optional`
      `uvicorn app.main:app --reload`  → http://localhost:8000
Test: `cd backend && pytest`
Design: FastAPI backend; deterministic engine owns all numbers; Claude only personalises wording (key stays server-side,
output schema-validated, user notes treated as untrusted); Open-Meteo provides current and historical modelled AQI,
and OpenStreetMap reverse geocoding names detected locations (attributed in the UI). Browser-detected coordinates
are sent to these services only after the user chooses location detection. Reverse lookups are cached and limited to
one request per second; see the linked Nominatim usage policy. Set `NOMINATIM_REVERSE_URL` to a compatible endpoint
if the provider needs to be changed. The light-only dashboard also shows model-based weather/inversion signals,
nearby AQI grid samples, and pollutant trends; the grid is regional, not street-level sensor data. Strict CSP,
rate limiting, input validation.
