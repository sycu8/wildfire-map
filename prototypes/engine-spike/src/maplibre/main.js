import "../styles.css";
import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { MapboxOverlay } from "@deck.gl/mapbox";
import { PathLayer, PolygonLayer, ScatterplotLayer } from "@deck.gl/layers";
import { TripsLayer } from "@deck.gl/geo-layers";
import { FLY, GIBS_ATTRIBUTION, GIBS_TILES, TERRAIN_ATTRIBUTION, VIEW } from "../constants.js";
import { installMetrics, markReady, webglRenderer } from "../metrics.js";
import { mountShell } from "../shell.js";
import { buildPoints, loadFires, visibleUntil } from "../points.js";

installMetrics("maplibre");

const style = {
  version: 8,
  sources: {
    satellite: {
      type: "raster",
      tiles: [GIBS_TILES],
      tileSize: 256,
      attribution: `${GIBS_ATTRIBUTION} ${TERRAIN_ATTRIBUTION}`,
      maxzoom: 14,
    },
    terrain: {
      type: "raster-dem",
      tiles: ["/terrain/{z}/{x}/{y}.png"],
      encoding: "terrarium",
      tileSize: 256,
      maxzoom: 8,
    },
  },
  layers: [
    { id: "background", type: "background", paint: { "background-color": "#c9d3c4" } },
    { id: "satellite", type: "raster", source: "satellite" },
    {
      id: "hillshade",
      type: "hillshade",
      source: "terrain",
      layout: { visibility: "none" },
      paint: {
        "hillshade-exaggeration": 0.45,
        "hillshade-shadow-color": "#4a3b2a",
        "hillshade-highlight-color": "#fff6e8",
        "hillshade-accent-color": "#b08968",
      },
    },
  ],
  terrain: { source: "terrain", exaggeration: 1.45 },
};

const map = new maplibregl.Map({
  container: "map",
  style,
  center: VIEW.center,
  zoom: VIEW.zoom,
  pitch: VIEW.pitch,
  bearing: VIEW.bearing,
  maxPitch: 78,
  attributionControl: true,
  canvasContextAttributes: { preserveDrawingBuffer: true, antialias: false },
});

const overlay = new MapboxOverlay({ interleaved: true, layers: [] });
map.addControl(overlay);

let data;
let active = [];
let followTime = true;
let frac = 1;
const layersOn = { points: true, path: true, scar: true };

function trip() {
  const path = data.incident.path;
  const t0 = path[0][2];
  return {
    path: path.map((point) => [point[0], point[1]]),
    timestamps: path.map((point) => (point[2] - t0) / 3600000),
  };
}

function currentHour() {
  const path = data.incident.path;
  const t0 = path[0][2];
  const span = data.window.endMs - data.window.startMs;
  const t = data.window.startMs + frac * span;
  return (t - t0) / 3600000;
}

function renderLayers() {
  if (!map.isStyleLoaded()) return;
  const shown = followTime ? visibleUntil(active, frac, data.window) : active;
  const tripData = trip();
  const trail = Math.max(8, (data.window.endMs - data.window.startMs) / 3600000 / 5);
  overlay.setProps({
    layers: [
      layersOn.scar &&
        new PolygonLayer({
          id: "scar",
          data: [data.incident],
          getPolygon: (d) => d.polygon,
          getFillColor: [226, 91, 26, 95],
          getLineColor: [255, 196, 90, 230],
          getLineWidth: 2,
          lineWidthMinPixels: 2,
          stroked: true,
          filled: true,
          pickable: false,
        }),
      layersOn.path &&
        new PathLayer({
          id: "route",
          data: [tripData],
          getPath: (d) => d.path,
          getColor: [240, 176, 70, 150],
          widthMinPixels: 3,
          pickable: false,
        }),
      layersOn.path &&
        new TripsLayer({
          id: "glow",
          data: [tripData],
          getPath: (d) => d.path,
          getTimestamps: (d) => d.timestamps,
          getColor: [255, 140, 24, 110],
          widthMinPixels: 16,
          rounded: true,
          trailLength: trail,
          currentTime: currentHour(),
          pickable: false,
        }),
      layersOn.path &&
        new TripsLayer({
          id: "core",
          data: [tripData],
          getPath: (d) => d.path,
          getTimestamps: (d) => d.timestamps,
          getColor: [255, 236, 190, 230],
          widthMinPixels: 3,
          rounded: true,
          trailLength: trail,
          currentTime: currentHour(),
          pickable: false,
        }),
      layersOn.points &&
        new ScatterplotLayer({
          id: "fires",
          data: shown,
          getPosition: (d) => [d.lon, d.lat],
          getFillColor: (d) =>
            d.source === "viirs" ? [255, 122, 24, 235] : [196, 160, 110, 150],
          getRadius: (d) => (d.source === "viirs" ? 1400 : 700),
          radiusMinPixels: 2,
          radiusMaxPixels: 9,
          pickable: false,
        }),
    ].filter(Boolean),
  });
}

function fly() {
  const [lon, lat] = data.incident.center;
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, FLY.duration + 700);
    map.flyTo({
      center: [lon, lat],
      zoom: FLY.zoom,
      pitch: FLY.pitch,
      bearing: FLY.bearing,
      duration: FLY.duration,
      essential: true,
      curve: 1.5,
    });
    map.once("moveend", () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

function animateExaggeration(target) {
  const start = map.getTerrain()?.exaggeration ?? 1;
  const t0 = performance.now();
  return new Promise((resolve) => {
    function step(now) {
      const k = Math.min(1, (now - t0) / 1500);
      const eased = k * k * (3 - 2 * k);
      map.setTerrain({ source: "terrain", exaggeration: start + (target - start) * eased });
      if (k < 1) requestAnimationFrame(step);
      else resolve();
    }
    requestAnimationFrame(step);
  });
}

async function setDimension(mode) {
  const flat = mode === "2d";
  map.setLayoutProperty("satellite", "visibility", flat ? "none" : "visible");
  map.setLayoutProperty("hillshade", "visibility", flat ? "visible" : "none");
  map.setPaintProperty("background", "background-color", flat ? "#efe4d2" : "#c9d3c4");
  const move = new Promise((resolve) => {
    const timer = setTimeout(resolve, 2200);
    map.easeTo({
      pitch: flat ? 0 : VIEW.pitch,
      bearing: flat ? 0 : VIEW.bearing,
      duration: 1500,
      essential: true,
    });
    map.once("moveend", () => {
      clearTimeout(timer);
      resolve();
    });
  });
  await Promise.all([move, animateExaggeration(flat ? 0 : 1.45)]);
}

const loaded = await loadFires();
data = loaded;

const shell = mountShell({
  engine: "maplibre",
  data,
  onTime: (next) => {
    frac = next;
    renderLayers();
  },
  onLayers: (layers) => {
    Object.assign(layersOn, layers);
    renderLayers();
  },
  onDimension: setDimension,
  onFly: fly,
  onCount: (mode) => {
    const built = buildPoints(data, mode);
    active = built.points;
    shell.setCounts(built);
    renderLayers();
  },
});

function applyCount() {
  const built = buildPoints(data, shell.getCount());
  active = built.points;
  shell.setCounts(built);
  return built;
}

const built = applyCount();

await new Promise((resolve) => {
  if (map.loaded()) resolve();
  else map.once("load", resolve);
});
map.setSky({
  "sky-color": "#d7e7f0",
  "horizon-color": "#f4ecdf",
  "fog-color": "#e4d3bc",
  "sky-horizon-blend": 0.35,
  "horizon-fog-blend": 0.55,
  "fog-ground-blend": 0.25,
});
renderLayers();

await new Promise((resolve) => {
  const timer = setTimeout(resolve, 15000);
  map.once("idle", () => {
    clearTimeout(timer);
    resolve();
  });
});

window.__SPIKE__.tick = () => {
  map.setBearing(map.getBearing() + 0.22);
  map.triggerRepaint();
};
window.__SPIKE__.fly = fly;
window.__SPIKE__.flatten = () => shell.flatten();
window.__SPIKE__.restore3d = () => shell.restore3d();

markReady({
  renderer: webglRenderer(map.getCanvas()),
  pointCount: active.length,
  realCount: built.realCount,
  syntheticCount: built.syntheticCount,
});

if (new URLSearchParams(location.search).get("bench") === "1") {
  followTime = false;
  renderLayers();
}
