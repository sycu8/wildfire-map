/**
 * Write about 20 classified points for a manual check against FIRMS and imagery.
 *
 *   npm run classify-sample
 *
 * The file is lat, lon, time, and sensor. It is not served by the public API.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { assignProvinceCodes, provinceIndexFromGeoJson } from "../src/admin/provinces.ts";
import { buildBackfill } from "../src/backfill.ts";
import { detectionId } from "../src/ids.ts";
import {
  classifyDetections,
  formatUtcPlus7,
  sensorLabel,
  type ClassifiedInput,
} from "../src/filter/public.ts";
import { sampleClassLookup } from "../src/worldcover/sample.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const names = [
  "fixtures/firms/viirs-snpp_2024_Vietnam.csv",
  "fixtures/firms/modis_2024_Vietnam.csv",
  "fixtures/firms/viirs-noaa20_2024_Vietnam.csv",
  "fixtures/firms/viirs-noaa21_2024_Vietnam.csv",
];

const samples = JSON.parse(readFileSync(join(root, "fixtures/worldcover/samples.json"), "utf8")) as {
  samples: { lat: number; lon: number; class: number }[];
};

const provinces = provinceIndexFromGeoJson(
  JSON.parse(readFileSync(join(root, "boundaries/vietnam_provinces_34.geojson"), "utf8")),
);
const built = buildBackfill(
  names.map((name) => ({ name, text: readFileSync(join(root, name), "utf8") })),
  { ingestedAt: "2026-10-18T00:00:00.000Z", provinces, outputs: "none", vegetationOnly: false },
);
assignProvinceCodes(built.detections, built.events, provinces);

const fromFixtures: ClassifiedInput[] = built.detections.map((detection) => ({
  id: detection.id,
  lat: detection.lat,
  lon: detection.lon,
  frp: detection.frp,
  confidence: detection.confidence,
  satellite: detection.satellite,
  instrument: detection.instrument,
  acq_datetime_utc: detection.acq_datetime_utc,
  province_code: detection.province ?? null,
  landcover_class: sampleClassLookup(detection.lat, detection.lon, samples.samples),
  type: detection.type,
}));

function extra(
  lat: number,
  lon: number,
  time: string,
  satellite: string,
  confidence: string,
  landcover: number | null,
  type: number | null,
  province: string | null,
): ClassifiedInput {
  return {
    id: detectionId(satellite, time, lat, lon),
    lat,
    lon,
    frp: 6,
    confidence,
    satellite,
    instrument: satellite === "Terra" || satellite === "Aqua" ? "MODIS" : "VIIRS",
    acq_datetime_utc: time,
    province_code: province,
    landcover_class: landcover,
    type,
  };
}

const synthetic: ClassifiedInput[] = [
  extra(19.83, 110.35, "2024-03-02T01:00:00Z", "N", "h", 10, 0, null),
  extra(23.39, 107.84, "2024-03-02T02:00:00Z", "N20", "n", 10, 0, null),
  extra(16.5, 107.2, "2024-03-02T03:00:00Z", "N", "n", 50, 0, "48"),
  extra(16.55, 107.25, "2024-03-02T04:00:00Z", "N", "l", 30, 0, "48"),
  extra(16.6, 107.3, "2024-03-02T05:00:00Z", "N", "n", null, 0, "48"),
  extra(16.65, 107.35, "2024-03-02T06:00:00Z", "N", "h", 10, 2, "48"),
  extra(15.2, 108.7, "2024-03-03T00:00:00Z", "N", "h", 10, 0, "48"),
  extra(15.201, 108.701, "2024-03-03T04:00:00Z", "Aqua", "62", 10, 0, "48"),
];

for (let day = 0; day < 8; day++) {
  const date = isoDay("2024-02-01", day * 5);
  synthetic.push(extra(14.8, 108.9, `${date}T08:00:00Z`, "N", "h", 10, 0, "48"));
}

function isoDay(start: string, offsetDays: number): string {
  const date = new Date(`${start}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + offsetDays);
  return date.toISOString().slice(0, 10);
}

const classified = classifyDetections([...fromFixtures, ...synthetic], false, provinces);
const points = [...classified.publicPoints.map((point) => ({ ...point, reason: null as string | null })), ...classified.dropped.map((item) => {
  const source = [...fromFixtures, ...synthetic].find((row) => row.id === item.id);
  return source ? { ...source, label: null, reason: item.reason } : null;
})].filter((point): point is NonNullable<typeof point> => point != null);

const sample = points.slice(0, 20).map((point) => ({
  lat: point.lat,
  lon: point.lon,
  time_utc: point.acq_datetime_utc,
  time_utc7: formatUtcPlus7(point.acq_datetime_utc),
  sensor: sensorLabel(point.satellite, point.instrument),
  satellite: point.satellite,
  confidence: point.confidence,
  landcover_class: point.landcover_class ?? null,
  label: "label" in point ? point.label : null,
  reason: point.reason,
}));

const output = {
  note: "About 20 points for a manual check against FIRMS and imagery. Not a public feed.",
  counts: classified.summary.counts,
  rules: classified.summary.rules,
  points: sample,
};

const destination = join(root, "qa", "classified-sample.json");
mkdirSync(join(root, "qa"), { recursive: true });
writeFileSync(destination, `${JSON.stringify(output, null, 2)}\n`);
console.log(`wrote ${sample.length} points to ${destination}`);
console.log(JSON.stringify(classified.summary.counts));
