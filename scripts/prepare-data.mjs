import { mkdir, writeFile } from "node:fs/promises";
import { pointInMask } from "../src/mask.js";

const SOURCES = [
  ["https://firms.modaps.eosdis.nasa.gov/data/active_fire/suomi-npp-viirs-c2/csv/SUOMI_VIIRS_C2_SouthEast_Asia_7d.csv", "Suomi-NPP"],
  ["https://firms.modaps.eosdis.nasa.gov/data/active_fire/noaa-20-viirs-c2/csv/J1_VIIRS_C2_SouthEast_Asia_7d.csv", "NOAA-20"],
  ["https://firms.modaps.eosdis.nasa.gov/data/active_fire/noaa-21-viirs-c2/csv/J2_VIIRS_C2_SouthEast_Asia_7d.csv", "NOAA-21"],
];

const BOUNDARY_URL =
  "https://github.com/wmgeolab/geoBoundaries/raw/9469f09/releaseData/gbOpen/VNM/ADM0/geoBoundaries-VNM-ADM0_simplified.geojson";

function round(value) {
  return Math.round(value * 1e5) / 1e5;
}

function parseCsv(text) {
  const lines = text.trim().split(/\r?\n/);
  const header = lines[0].split(",");
  return lines.slice(1).map((line) => {
    const cells = line.split(",");
    const row = {};
    header.forEach((key, index) => {
      row[key] = cells[index];
    });
    return row;
  });
}

function parseStamp(date, time) {
  const hhmm = String(time).padStart(4, "0");
  return Date.parse(`${date}T${hhmm.slice(0, 2)}:${hhmm.slice(2, 4)}:00Z`);
}

function toPolygons(geometry) {
  const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
  return polygons.map((rings) =>
    rings.map((ring) => ring.map(([lon, lat]) => [round(lon), round(lat)])),
  );
}

function cross(origin, a, b) {
  return (a[0] - origin[0]) * (b[1] - origin[1]) - (a[1] - origin[1]) * (b[0] - origin[0]);
}

function convexHull(points) {
  const sorted = points
    .map((point) => [point.lon, point.lat])
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const unique = [];
  for (const point of sorted) {
    const prev = unique[unique.length - 1];
    if (!prev || prev[0] !== point[0] || prev[1] !== point[1]) unique.push(point);
  }
  if (unique.length <= 2) return unique;
  const lower = [];
  for (const point of unique) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], point) <= 0) {
      lower.pop();
    }
    lower.push(point);
  }
  const upper = [];
  for (let i = unique.length - 1; i >= 0; i -= 1) {
    const point = unique[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], point) <= 0) {
      upper.pop();
    }
    upper.push(point);
  }
  lower.pop();
  upper.pop();
  return lower.concat(upper);
}

function expandRing(ring) {
  const lon = ring.reduce((sum, point) => sum + point[0], 0) / ring.length;
  const lat = ring.reduce((sum, point) => sum + point[1], 0) / ring.length;
  return ring.map(([x, y]) => [round(lon + (x - lon) * 1.28), round(lat + (y - lat) * 1.28)]);
}

function square(lon, lat) {
  const d = 0.12;
  return [
    [round(lon - d), round(lat - d)],
    [round(lon + d), round(lat - d)],
    [round(lon + d), round(lat + d)],
    [round(lon - d), round(lat + d)],
  ];
}

function regionOf(lon, lat) {
  if (lat > 20.2) return { vi: "miền núi phía Bắc", en: "the northern mountains" };
  if (lat > 17) return { vi: "Bắc Trung Bộ", en: "the north-central coast" };
  if (lat > 14.2 && lon < 108.3) return { vi: "Tây Nguyên", en: "the Central Highlands" };
  if (lat > 12) return { vi: "Nam Trung Bộ", en: "the south-central coast" };
  return { vi: "Nam Bộ", en: "southern Vietnam" };
}

function subsample(points, max) {
  if (points.length <= max) return points;
  const out = [];
  for (let i = 0; i < max; i += 1) {
    out.push(points[Math.round((i * (points.length - 1)) / (max - 1))]);
  }
  return out;
}

const boundary = await (await fetch(BOUNDARY_URL)).json();
const mask = { polygons: toPolygons(boundary.features[0].geometry) };

const points = [];
for (const [url, mission] of SOURCES) {
  const text = await (await fetch(url)).text();
  for (const row of parseCsv(text)) {
    const lon = Number(row.longitude);
    const lat = Number(row.latitude);
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
    if (lon < 102 || lon > 110 || lat < 8.2 || lat > 23.6) continue;
    if (!pointInMask(lon, lat, mask)) continue;
    const t = parseStamp(row.acq_date, row.acq_time);
    if (!Number.isFinite(t)) continue;
    points.push({
      lon: round(lon),
      lat: round(lat),
      frp: Math.round(Number(row.frp) * 10) / 10,
      t,
      date: row.acq_date,
      sat: row.satellite || mission,
      conf: row.confidence,
      source: "viirs",
    });
  }
  console.log(mission, "kept running total", points.length);
}

points.sort((a, b) => a.t - b.t || a.lon - b.lon);
const startMs = points[0].t;
const endMs = points[points.length - 1].t;

const cell = 0.7;
const cells = new Map();
for (const point of points) {
  const key = `${Math.floor(point.lon / cell)}:${Math.floor(point.lat / cell)}`;
  if (!cells.has(key)) cells.set(key, []);
  cells.get(key).push(point);
}
let best = [];
for (const list of cells.values()) {
  if (list.length > best.length) best = list;
}
const seedLon = best.reduce((sum, point) => sum + point.lon, 0) / best.length;
const seedLat = best.reduce((sum, point) => sum + point.lat, 0) / best.length;
let group = points.filter((point) => Math.hypot(point.lon - seedLon, point.lat - seedLat) < 0.9);
if (group.length < 4) {
  group = points
    .slice()
    .sort(
      (a, b) =>
        Math.hypot(a.lon - seedLon, a.lat - seedLat) - Math.hypot(b.lon - seedLon, b.lat - seedLat),
    )
    .slice(0, 12);
}
const center = [
  round(group.reduce((sum, point) => sum + point.lon, 0) / group.length),
  round(group.reduce((sum, point) => sum + point.lat, 0) / group.length),
];
const hull = convexHull(group);
const polygon = hull.length >= 3 ? expandRing(hull) : square(center[0], center[1]);
const ordered = group.slice().sort((a, b) => a.t - b.t);
const path = subsample(ordered, 18).map((point, index, list) => {
  const t = point.t + index;
  return [point.lon, point.lat, index > 0 && t <= list[index - 1].t ? list[index - 1].t + 1 : t];
});
for (let i = 1; i < path.length; i += 1) {
  if (path[i][2] <= path[i - 1][2]) path[i][2] = path[i - 1][2] + 1;
}

const region = regionOf(center[0], center[1]);
const dayMs = 86400000;
const dayStart = Date.parse(new Date(startMs).toISOString().slice(0, 10) + "T00:00:00Z");
const dayEnd = Date.parse(new Date(endMs).toISOString().slice(0, 10) + "T00:00:00Z");
const days = [];
for (let t = dayStart; t <= dayEnd; t += dayMs) {
  const date = new Date(t).toISOString().slice(0, 10);
  const rows = points.filter((point) => point.date === date);
  days.push({
    date,
    count: rows.length,
    frp: Math.round(rows.reduce((sum, point) => sum + point.frp, 0) * 10) / 10,
  });
}

const payload = {
  generated: new Date().toISOString(),
  licence:
    "NASA FIRMS NRT VIIRS 375 m active fire (VNP14IMGT / VJ114IMGT / VJ214IMGT), public 7-day Southeast Asia CSV, no MAP_KEY. Acknowledge NASA FIRMS.",
  boundary:
    "geoBoundaries gbOpen VNM ADM0 simplified (CC BY 4.0) filters detections. This file does not include Hoàng Sa or Trường Sa. The camera frame does. A sea bounding box was not used, because VIIRS also detects boats.",
  window: { startMs, endMs },
  count: points.length,
  points,
  days,
  mask: {
    attribution: "geoBoundaries (www.geoboundaries.org), CC BY 4.0. Simplified VNM ADM0.",
    polygons: mask.polygons,
  },
  incident: {
    center,
    polygon,
    path,
    count: group.length,
    regionVi: region.vi,
    regionEn: region.en,
    noteVi: `Đa giác minh hoạ quanh cụm VIIRS dày nhất ở ${region.vi} (${group.length} điểm trong 7 ngày). Không phải diện tích cháy từ dNBR.`,
    noteEn: `Illustrative hull around the densest 7-day VIIRS cluster in ${region.en} (${group.length} detections). Not a dNBR burn area.`,
  },
};

await mkdir("public/data", { recursive: true });
await writeFile("public/data/firms-vietnam.json", JSON.stringify(payload));
console.log(
  `wrote ${points.length} real detections, cluster ${group.length} @ ${center.join(",")} (${region.en})`,
);
