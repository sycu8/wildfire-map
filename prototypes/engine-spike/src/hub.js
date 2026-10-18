import "./styles.css";
import { applyI18n, detectLang } from "./i18n.js";

let lang = detectLang();
let bench = null;

function recommendationText() {
  const rec = bench?.recommendation;
  if (!rec) return null;
  return typeof rec === "object" ? rec[lang] || rec.vi : rec;
}

function draw() {
  applyI18n(lang);
  document.querySelectorAll(".lang button").forEach((button) => {
    button.classList.toggle("is-on", button.dataset.lang === lang);
  });
  const text = recommendationText();
  if (text) document.getElementById("recommendation").textContent = text;
}

document.querySelectorAll(".lang button").forEach((button) => {
  button.addEventListener("click", () => {
    lang = button.dataset.lang;
    localStorage.setItem("firetrace-lang", lang);
    draw();
  });
});
draw();

function cell(value) {
  return value == null || value === "" ? "—" : String(value);
}

const response = await fetch("/data/bench.json");
if (response.ok) {
  bench = await response.json();
  const cesium = bench.engines.cesium;
  const maplibre = bench.engines.maplibre;
  const rows = [
    ["JS gzip", cesium.bundle.jsGzip, maplibre.bundle.jsGzip],
    ["First render", cesium.firstRenderMs, maplibre.firstRenderMs],
    ["FPS, 5k points", cesium.fps5k?.fps, maplibre.fps5k?.fps],
    ["FPS, 50k points", cesium.fps50k?.fps, maplibre.fps50k?.fps],
    ["Mobile FPS, 5k", cesium.mobileFps5k?.fps, maplibre.mobileFps5k?.fps],
  ];
  document.getElementById("bench-rows").innerHTML = rows
    .map(
      (row) =>
        `<tr><td>${row[0]}</td><td>${cell(row[1])}</td><td>${cell(row[2])}</td></tr>`,
    )
    .join("");
  draw();
}
