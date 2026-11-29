"use strict";
const $ = (s) => document.querySelector(s);
const BANDS = [[50, "#15803d"], [100, "#a16207"], [150, "#c2410c"], [200, "#b91c1c"], [300, "#7c3aed"], [500, "#7f1d1d"]];
const PM = [[0, 9.0, 0, 50], [9.1, 35.4, 51, 100], [35.5, 55.4, 101, 150], [55.5, 125.4, 151, 200], [125.5, 225.4, 201, 300], [225.5, 325.4, 301, 500]];
const NAMES = ["Good", "Moderate", "Unhealthy for Sensitive Groups", "Unhealthy", "Very Unhealthy", "Hazardous"];
const clamp = (v) => Math.max(0, Math.min(500, Math.round(Number(v) || 0)));
const SVG_NS = "http://www.w3.org/2000/svg";
let selectedCoordinates = null;
let selectedLocationName = "";
let selectedPeriod = "day";
let historyRequest = 0;
let locationRequest = 0;
let telemetryRequest = 0;
let planRequest = 0;

function show(aqi, pm25) {
  aqi = clamp(aqi); $("#aqi").value = aqi;
  invalidatePlan();
  $("#out").hidden = true;
  const i = BANDS.findIndex(([m]) => aqi <= m);
  document.documentElement.style.setProperty("--aqi-color", BANDS[i][1]);
  const [lo, hi, a, b] = PM[i], estimatedPm = ((aqi - a) / (b - a)) * (hi - lo) + lo;
  const pm = pm25 !== undefined && pm25 !== null ? Number(pm25) : estimatedPm;
  $("#big").textContent = aqi; $("#cat").textContent = NAMES[i];
  $("#sidebar-aqi").textContent = aqi;
  $("#aqi-category-foot").textContent = NAMES[i];
  $("#mark").style.left = `calc(${aqi / 5}% - 3px)`;
  $("#pm").textContent = pm.toFixed(1); $("#who").textContent = (pm / 15).toFixed(1); $("#cig").textContent = (pm / 22).toFixed(1);
}
const status = (t) => { $("#status").textContent = t; };

function invalidatePlan() {
  planRequest += 1;
  $("#go").disabled = false;
  $("#out").hidden = true;
}

function resetAqi(clearInput = true) {
  if (clearInput) $("#aqi").value = "";
  $("#aqi").removeAttribute("aria-invalid");
  $("#big").textContent = "--";
  $("#cat").textContent = "Awaiting AQI";
  $("#sidebar-aqi").textContent = "--";
  $("#aqi-category-foot").textContent = "Awaiting live data";
  $("#pm").textContent = "--";
  $("#who").textContent = "--";
  $("#cig").textContent = "--";
  $("#mark").style.left = "0";
  document.documentElement.style.removeProperty("--aqi-color");
  $("#up").disabled = true;
  $("#down").disabled = true;
}

function resetLocationData() {
  invalidatePlan();
  selectedCoordinates = null;
  selectedLocationName = "";
  historyRequest += 1;
  telemetryRequest += 1;
  $("#sidebar-location").textContent = "Choose a location";
  $("#top-location").textContent = "Choose a location";
  $("#hero-location").textContent = "Choose a location";
  $("#sync-time").textContent = "WAITING FOR LOCATION";
  $("#chart-location").textContent = "Select a location to view its history.";
  $("#pollutant-trends").textContent = "Fetch a location to load pollutant trends.";
  $("#out").hidden = true;
  resetAqi();
  resetChart("Fetch live AQI for a location to view its history.");
  renderTelemetry({ weather: null, grid: null });
  $("#grid-caption").textContent = "Fetch live AQI to sample nearby model grid points.";
  $("#risk-status").textContent = "Awaiting weather data";
  $("#risk-detail").textContent = "Fetch a location to assess regional dispersion conditions.";
}

async function api(path, opts) {
  const r = await fetch(path, opts);
  if (!r.ok) { const d = await r.json().catch(() => ({})); throw new Error(typeof d.detail === "string" ? d.detail : "Please check your inputs and try again."); }
  return r.json();
}

function svgElement(name, attrs, text) {
  const element = document.createElementNS(SVG_NS, name);
  Object.entries(attrs || {}).forEach(([key, value]) => element.setAttribute(key, value));
  if (text !== undefined) element.textContent = text;
  return element;
}

function resetChart(message) {
  const chart = $("#aqi-chart");
  chart.replaceChildren(
    svgElement("title", { id: "chart-title" }, "Air quality history"),
    svgElement("desc", { id: "chart-description" }, message)
  );
  $("#chart-status").textContent = message;
}

function renderHistory(data) {
  const chart = $("#aqi-chart");
  const title = `${selectedLocationName} AQI trend - ${data.period}`;
  chart.replaceChildren(
    svgElement("title", { id: "chart-title" }, title),
    svgElement("desc", { id: "chart-description" }, `US AQI ${data.resolution} trend for ${selectedLocationName}.`)
  );

  const width = 800, height = 300, left = 58, right = 18, top = 18, bottom = 42;
  const plotWidth = width - left - right, plotHeight = height - top - bottom;
  const x = (index) => left + (data.aqi.length < 2 ? plotWidth / 2 : index * plotWidth / (data.aqi.length - 1));
  const y = (value) => top + plotHeight * (1 - Math.max(0, Math.min(500, value)) / 500);

  for (let value = 0; value <= 500; value += 100) {
    const position = y(value);
    chart.append(
      svgElement("line", { x1: left, y1: position, x2: width - right, y2: position, class: "chart-grid" }),
      svgElement("text", { x: left - 10, y: position + 4, "text-anchor": "end", class: "chart-axis" }, String(value))
    );
  }

  const indices = [...new Set([0, Math.floor((data.time.length - 1) / 2), data.time.length - 1])];
  for (const index of indices) {
    const raw = data.time[index];
    const parsed = new Date(raw.length === 10 ? `${raw}T12:00:00` : raw);
    const label = data.resolution === "daily"
      ? parsed.toLocaleDateString(undefined, { month: "short", year: "2-digit" })
      : data.period === "day"
        ? parsed.toLocaleTimeString(undefined, { hour: "numeric" })
        : parsed.toLocaleDateString(undefined, { month: "short", day: "numeric" });
    chart.append(svgElement("text", {
      x: x(index), y: height - 12, "text-anchor": index === 0 ? "start" : index === data.time.length - 1 ? "end" : "middle",
      class: "chart-axis",
    }, label));
  }

  const path = data.aqi.map((value, index) => `${index ? "L" : "M"}${x(index)},${y(value)}`).join(" ");
  chart.append(svgElement("path", { d: path, class: "chart-line" }));
  if (data.aqi.length === 1) {
    chart.append(svgElement("circle", { cx: x(0), cy: y(data.aqi[0]), r: 4, class: "chart-point" }));
  }
  $("#chart-status").textContent =
    `Showing ${data.resolution} US AQI (${data.aqi.length} points).`;
}

function renderPollutants(data) {
  const list = $("#pollutant-trends");
  $("#pollutant-caption").textContent =
    `${data.resolution[0].toUpperCase()}${data.resolution.slice(1)} pollutant trends for ${selectedLocationName}.`;
  list.replaceChildren();
  for (const [key, series] of Object.entries(data.pollutants || {})) {
    const values = series.values.filter((value) => value !== null && Number.isFinite(Number(value)));
    if (!values.length) continue;

    const row = document.createElement("div");
    row.className = "pollutant-row";
    const name = document.createElement("span");
    name.className = "pollutant-name";
    const label = document.createElement("strong");
    label.textContent = series.label;
    const unit = document.createElement("small");
    unit.textContent = series.unit;
    name.append(label, unit);

    const value = document.createElement("span");
    value.className = "pollutant-value";
    value.textContent = `${Number(values[values.length - 1]).toFixed(1)} ${series.unit}`;
    const spark = document.createElementNS(SVG_NS, "svg");
    spark.setAttribute("class", "sparkline");
    spark.setAttribute("viewBox", "0 0 120 30");
    spark.setAttribute("role", "img");
    spark.setAttribute("aria-label", `${series.label} trend`);
    const min = Math.min(...values), max = Math.max(...values);
    const spread = max - min || 1;
    const points = values.map((reading, index) => {
      const x = values.length < 2 ? 60 : index * 120 / (values.length - 1);
      const y = 26 - ((Number(reading) - min) / spread) * 22;
      return `${x},${y}`;
    }).join(" ");
    const line = document.createElementNS(SVG_NS, "polyline");
    line.setAttribute("points", points);
    spark.append(line);
    row.append(name, value, spark);
    list.append(row);
  }
  if (!list.childElementCount) {
    list.textContent = "No pollutant trend data is available for this range.";
  }
}

function renderHeatmap(points) {
  const grid = $("#heatmap-grid");
  grid.replaceChildren();
  if (!points || !points.length) {
    const empty = document.createElement("p");
    empty.className = "empty-telemetry";
    empty.setAttribute("role", "listitem");
    empty.textContent = "Regional model data is unavailable.";
    grid.append(empty);
    return;
  }
  points.forEach((point, index) => {
    const cell = document.createElement("div");
    cell.setAttribute("role", "listitem");
    const value = point.aqi === null ? null : Number(point.aqi);
    const band = value === null ? "no-data" : value <= 50 ? "band-good"
      : value <= 100 ? "band-moderate" : value <= 200 ? "band-elevated" : "band-high";
    cell.className = `heat-cell ${band}${point.center ? " is-center" : ""}`;
    cell.setAttribute("aria-label", value === null ? `Grid node ${index + 1}, no AQI data` : `Grid node ${index + 1}, AQI ${value}`);
    const aqi = document.createElement("b");
    aqi.textContent = value === null ? "--" : String(value);
    const label = document.createElement("small");
    label.textContent = point.center ? "SELECTED AREA" : `GRID ${index + 1}`;
    cell.append(aqi, label);
    grid.append(cell);
  });
}

function renderTelemetry(data) {
  const weather = data.weather;
  $("#temp").textContent = weather && weather.temperature_c !== null
    ? `${Number(weather.temperature_c).toFixed(1)}°C` : "Unavailable";
  $("#humidity").textContent = weather && weather.humidity_percent !== null
    ? `${weather.humidity_percent}% RH` : "--% RH";
  $("#wind").textContent = weather && weather.wind_kmh !== null
    ? `${Number(weather.wind_kmh).toFixed(1)} km/h` : "Unavailable";
  $("#temp-aloft").textContent = weather && weather.temperature_80m_c !== null
    ? `${Number(weather.temperature_80m_c).toFixed(1)}°C` : "Unavailable";

  const delta = weather && weather.inversion_delta_c !== null ? Number(weather.inversion_delta_c) : null;
  const wind = weather && weather.wind_kmh !== null ? Number(weather.wind_kmh) : null;
  const aqi = Number($("#big").textContent);
  if (delta === null) {
    $("#inversion-delta").textContent = "Unavailable";
    $("#risk-status").textContent = "Signal unavailable";
    $("#risk-detail").textContent = "The weather model did not return temperatures at both heights.";
  } else {
    $("#inversion-delta").textContent = `${delta > 0 ? "+" : ""}${delta.toFixed(1)}°C`;
    if (delta > 0.5) {
      $("#risk-status").textContent = delta >= 2 ? "Strong inversion signal" : "Inversion signal detected";
      $("#risk-detail").textContent = "The model estimates warmer air above the surface, which can limit vertical mixing.";
    } else if (wind !== null && wind < 8 && aqi >= 100) {
      $("#risk-status").textContent = "Limited dispersion";
      $("#risk-detail").textContent = "Elevated AQI and low surface winds may slow pollutant dispersal.";
    } else {
      $("#risk-status").textContent = "No strong inversion signal";
      $("#risk-detail").textContent = "No substantial surface-to-80 m temperature increase is indicated by the model.";
    }
  }
  renderHeatmap(data.grid);
  $("#grid-caption").textContent = data.grid
    ? "Nine nearby regional model samples around the selected location."
    : "Nearby regional model samples are currently unavailable.";
}

async function loadTelemetry(coordinates) {
  const request = ++telemetryRequest;
  $("#grid-caption").textContent = "Loading nearby regional model samples…";
  $("#risk-status").textContent = "Loading weather data…";
  const query = new URLSearchParams(coordinates);
  try {
    const data = await api("/api/telemetry?" + query);
    if (request === telemetryRequest) renderTelemetry(data);
  } catch (err) {
    if (request !== telemetryRequest) return;
    renderTelemetry({ weather: null, grid: null });
    $("#grid-caption").textContent = err.message;
  }
}

async function loadHistory() {
  if (!selectedCoordinates) {
    resetChart("Fetch live AQI for a location to view its history.");
    return;
  }
  const request = ++historyRequest;
  $("#chart-location").textContent = selectedLocationName;
  resetChart(`Loading ${selectedPeriod} AQI history for ${selectedLocationName}…`);
  const query = new URLSearchParams({ ...selectedCoordinates, period: selectedPeriod });
  try {
    const data = await api("/api/air/history?" + query);
    if (request !== historyRequest) return;
    renderHistory(data);
    renderPollutants(data);
  } catch (err) {
    if (request !== historyRequest) return;
    resetChart(err.message);
    $("#pollutant-trends").textContent = err.message;
  }
}

$("#aqi").addEventListener("input", (e) => {
  locationRequest += 1;
  invalidatePlan();
  const value = Number(e.target.value);
  if (e.target.value !== "" && Number.isInteger(value) && value >= 0 && value <= 500) {
    e.target.removeAttribute("aria-invalid");
    show(value);
    $("#up").disabled = false;
    $("#down").disabled = false;
    $("#out").hidden = true;
    status("Manual AQI entered. Fetch live data for current location telemetry.");
  } else {
    resetAqi(false);
    $("#out").hidden = true;
    if (e.target.value !== "") {
      e.target.setAttribute("aria-invalid", "true");
      status("Enter a whole-number AQI from 0 to 500.");
    } else {
      e.target.removeAttribute("aria-invalid");
      status("AQI cleared. Fetch live data or enter an AQI value.");
    }
  }
});

$("#up").onclick = () => { show(+$("#aqi").value + 45); status("Simulator active: AQI increased by 45 for demonstration only."); };
$("#down").onclick = () => { show(+$("#aqi").value - 50); status("Simulator active: AQI reduced by 50 for demonstration only."); };

$("#city").addEventListener("input", () => {
  locationRequest += 1;
  resetLocationData();
  status("Location changed. Fetch live AQI to update dashboard telemetry.");
});

document.querySelectorAll(".range-button").forEach((button) => {
  button.addEventListener("click", () => {
    selectedPeriod = button.dataset.period;
    document.querySelectorAll(".range-button").forEach((item) => {
      item.setAttribute("aria-pressed", String(item === button));
    });
    loadHistory();
  });
});

document.querySelectorAll(".nav-link").forEach((link) => {
  link.addEventListener("click", () => {
    document.querySelectorAll(".nav-link").forEach((item) => {
      item.classList.toggle("active", item === link);
      if (item === link) item.setAttribute("aria-current", "page");
      else item.removeAttribute("aria-current");
    });
  });
});

$("#loc").addEventListener("submit", async (e) => {
  e.preventDefault();
  const request = ++locationRequest;
  const city = $("#city").value;
  resetLocationData();
  $("#chart-location").textContent = "Searching for location…";
  status("Fetching live air quality…");
  try {
    const d = await api("/api/air?city=" + encodeURIComponent(city));
    if (request !== locationRequest) return;
    show(d.aqi, d.pm25);
    $("#city").value = d.city;
    selectedLocationName = d.city;
    selectedCoordinates = { latitude: d.latitude, longitude: d.longitude };
    $("#sidebar-location").textContent = d.city;
    $("#top-location").textContent = d.city;
    $("#hero-location").textContent = d.city;
    $("#sync-time").textContent = `UPDATED ${new Date().toLocaleTimeString()}`;
    $("#up").disabled = false;
    $("#down").disabled = false;
    status(`Live AQI for ${d.city}: ${d.aqi}`);
    loadHistory();
    loadTelemetry(selectedCoordinates);
  }
  catch (err) {
    if (request === locationRequest) status(err.message);
  }
});

$("#use-location").addEventListener("click", () => {
  if (!navigator.geolocation) {
    status("Location detection is not supported by this browser.");
    return;
  }

  const request = ++locationRequest;
  resetLocationData();
  $("#chart-location").textContent = "Detecting location…";
  status("Waiting for location permission…");
  navigator.geolocation.getCurrentPosition(async ({ coords }) => {
    if (request !== locationRequest) return;
    status("Fetching live air quality for your location…");
    try {
      const query = new URLSearchParams({ latitude: coords.latitude, longitude: coords.longitude });
      const d = await api("/api/air?" + query);
      if (request !== locationRequest) return;
      show(d.aqi, d.pm25);
      $("#city").value = d.city;
      selectedLocationName = d.city;
      selectedCoordinates = { latitude: d.latitude, longitude: d.longitude };
      $("#sidebar-location").textContent = d.city;
      $("#top-location").textContent = d.city;
      $("#hero-location").textContent = d.city;
      $("#sync-time").textContent = `UPDATED ${new Date().toLocaleTimeString()}`;
      $("#up").disabled = false;
      $("#down").disabled = false;
      status(`Live AQI for ${d.city}: ${d.aqi}`);
      loadHistory();
      loadTelemetry(selectedCoordinates);
    } catch (err) {
      if (request === locationRequest) status(err.message);
    }
  }, (error) => {
    const messages = {
      1: "Location permission was denied. Enter a city or area to search instead.",
      2: "Your location could not be determined. Try entering a city or area.",
      3: "Location request timed out. Try again or enter a city or area.",
    };
    if (request === locationRequest) {
      status(messages[error.code] || "Could not get your location. Enter a city or area to search.");
    }
  }, { enableHighAccuracy: false, timeout: 12000, maximumAge: 60000 });
});

resetChart("Fetch live AQI for a location to view its history.");

$("#plan").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!$("#city").value.trim()) {
    status("Use your location or enter a city or area before building your plan.");
    $("#city").focus();
    return;
  }
  if ($("#aqi").value === "") {
    status("Fetch live AQI or enter an AQI value before building your plan.");
    $("#aqi").focus();
    return;
  }
  const aqi = Number($("#aqi").value);
  if (!Number.isInteger(aqi) || aqi < 0 || aqi > 500) {
    status("Enter a whole-number AQI from 0 to 500.");
    $("#aqi").focus();
    return;
  }
  const request = ++planRequest;
  $("#go").disabled = true; status("Building your plan…");
  const h = { commute: $("#commute").value };
  document.querySelectorAll("#plan input[type=checkbox]").forEach((c) => { h[c.name] = c.checked; });
  try {
    const d = await api("/api/advice", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ city: $("#city").value, aqi, household: h, notes: $("#notes").value, lang: $("#lang").value }) });
    if (request !== planRequest) return;
    $("#sum").textContent = d.summary;
    $("#cut").textContent = d.stats.combined_cut + "%"; $("#cigs").textContent = d.stats.cigarettes_after; $("#cig0").textContent = d.stats.cigarettes;
    $("#src").textContent = d.source === "genai" ? "Wording personalised by AI." : "Generated by the built-in rule engine.";
    const ol = $("#list"); ol.replaceChildren();
    d.actions.forEach((a) => {
      const li = document.createElement("li"); li.className = "act";
      const h3 = document.createElement("h3"); h3.textContent = a.title;
      const p = document.createElement("p"); p.textContent = a.why;
      const t = document.createElement("span"); t.className = "tag"; t.textContent = a.category;
      const m = document.createElement("span"); m.className = "tag"; m.textContent = `≈ ${a.impact}% less exposure`;
      li.append(h3, p, t, m); ol.append(li);
    });
    $("#out").hidden = false; $("#out").focus(); status("Plan ready.");
  } catch (err) {
    if (request === planRequest) status(err.message);
  } finally {
    if (request === planRequest) $("#go").disabled = false;
  }
});
status("Use your location or enter a city or area to load live AQI.");
