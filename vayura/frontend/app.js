"use strict";
const $ = (s) => document.querySelector(s);
const BANDS = [[50, "#15803d"], [100, "#a16207"], [150, "#c2410c"], [200, "#b91c1c"], [300, "#7c3aed"], [500, "#7f1d1d"]];
const PM = [[0, 12, 0, 50], [12.1, 35.4, 51, 100], [35.5, 55.4, 101, 150], [55.5, 150.4, 151, 200], [150.5, 250.4, 201, 300], [250.5, 500.4, 301, 500]];
const NAMES = ["Good", "Moderate", "Unhealthy for Sensitive Groups", "Unhealthy", "Very Unhealthy", "Hazardous"];
const clamp = (v) => Math.max(0, Math.min(500, Math.round(Number(v) || 0)));
const SVG_NS = "http://www.w3.org/2000/svg";
let selectedCoordinates = null;
let selectedLocationName = "";
let selectedPeriod = "day";
let historyRequest = 0;
let locationRequest = 0;

function show(aqi) {
  aqi = clamp(aqi); $("#aqi").value = aqi;
  const i = BANDS.findIndex(([m]) => aqi <= m);
  document.documentElement.style.setProperty("--c", BANDS[i][1]);
  const [lo, hi, a, b] = PM[i], pm = ((aqi - a) / (b - a)) * (hi - lo) + lo;
  $("#big").textContent = aqi; $("#cat").textContent = NAMES[i];
  $("#mark").style.left = `calc(${aqi / 5}% - 3px)`;
  $("#pm").textContent = pm.toFixed(1); $("#who").textContent = (pm / 15).toFixed(1) + "×"; $("#cig").textContent = (pm / 22).toFixed(1);
}
const status = (t) => { $("#status").textContent = t; };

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
  } catch (err) {
    if (request !== historyRequest) return;
    resetChart(err.message);
  }
}

$("#aqi").addEventListener("input", (e) => show(e.target.value));
$("#up").onclick = () => show(+$("#aqi").value + 45);
$("#down").onclick = () => show(+$("#aqi").value - 50);

$("#city").addEventListener("input", () => {
  locationRequest += 1;
  selectedCoordinates = null;
  selectedLocationName = "";
  historyRequest += 1;
  $("#chart-location").textContent = "Fetch live AQI to view this location's history.";
  resetChart("Fetch live AQI for a location to view its history.");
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

$("#loc").addEventListener("submit", async (e) => {
  e.preventDefault();
  locationRequest += 1;
  selectedCoordinates = null;
  selectedLocationName = "";
  historyRequest += 1;
  $("#chart-location").textContent = "Searching for location…";
  resetChart("Fetching live AQI for this location…");
  status("Fetching live air quality…");
  try {
    const d = await api("/api/air?city=" + encodeURIComponent($("#city").value));
    show(d.aqi);
    $("#city").value = d.city;
    selectedLocationName = d.city;
    selectedCoordinates = { latitude: d.latitude, longitude: d.longitude };
    status(`Live AQI for ${d.city}: ${d.aqi}`);
    loadHistory();
  }
  catch (err) { status(err.message); }
});

$("#use-location").addEventListener("click", () => {
  if (!navigator.geolocation) {
    status("Location detection is not supported by this browser.");
    return;
  }

  const request = ++locationRequest;
  selectedCoordinates = null;
  selectedLocationName = "";
  historyRequest += 1;
  $("#chart-location").textContent = "Detecting location…";
  resetChart("Waiting for location permission…");
  status("Waiting for location permission…");
  navigator.geolocation.getCurrentPosition(async ({ coords }) => {
    if (request !== locationRequest) return;
    status("Fetching live air quality for your location…");
    try {
      const query = new URLSearchParams({ latitude: coords.latitude, longitude: coords.longitude });
      const d = await api("/api/air?" + query);
      if (request !== locationRequest) return;
      show(d.aqi);
      $("#city").value = d.city;
      selectedLocationName = d.city;
      selectedCoordinates = { latitude: d.latitude, longitude: d.longitude };
      status(`Live AQI for ${d.city}: ${d.aqi}`);
      loadHistory();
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
  $("#go").disabled = true; status("Building your plan…");
  const h = { commute: $("#commute").value };
  document.querySelectorAll("#plan input[type=checkbox]").forEach((c) => { h[c.name] = c.checked; });
  try {
    const d = await api("/api/advice", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ city: $("#city").value, aqi: clamp($("#aqi").value), household: h, notes: $("#notes").value, lang: $("#lang").value }) });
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
  } catch (err) { status(err.message); } finally { $("#go").disabled = false; }
});
status("Use your location or enter a city or area to load live AQI.");
show(218);
