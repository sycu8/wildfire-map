/** Read-only sensitivity analysis on the restored snapshot; never writes live filters. */
import { DatabaseSync } from "node:sqlite";
import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { withinBuiltUp } from "../src/urban/builtup.ts";
import { haversineKm } from "../src/cluster/geo.ts";

const { values } = parseArgs({ options: { db: { type: "string" }, out: { type: "string" } } });
if (!values.db || !values.out) throw new Error("--db and --out are required");
const db = new DatabaseSync(values.db, { readOnly: true });
type Row = { lat: number; lon: number; filter_reason: string | null; near_built_up: number | null; label: string | null };
const thresholds = [0.4, 1, 2, 5];
const results = thresholds.map((km) => ({ km, forest_in_buffer: 0, stored_near_built_up_outside_buffer: 0 }));
const cache = new Map<string, boolean[]>();
function masks(row: Row) {
  const key = `${row.lat}:${row.lon}`;
  let mask = cache.get(key);
  if (!mask) { mask = thresholds.map((km) => withinBuiltUp(row.lat, row.lon, km)); cache.set(key, mask); }
  return mask;
}
let forest = 0;
for (const raw of db.prepare("SELECT lat,lon,filter_reason,near_built_up,label FROM detections WHERE landcover_class IN (10,95) AND province IS NOT NULL AND COALESCE(filter_reason,'') != 'outside_vn'").iterate()) {
  const row = raw as unknown as Row;
  forest++;
  masks(row).forEach((inside, i) => {
    if (inside) results[i].forest_in_buffer++;
    else if (row.filter_reason === "near_built_up") results[i].stored_near_built_up_outside_buffer++;
  });
}
const truth = JSON.parse(readFileSync("data/ground-truth/fires-v1.json", "utf8"));
const incidents = (truth.fires ?? truth.incidents ?? []) as { id: string; fire_date: string; lat: number; lon: number; radius_km: number }[];
const matched = incidents.map((incident) => {
  const center = Date.parse(incident.fire_date);
  const start = new Date(center - 2 * 86400000).toISOString().slice(0, 10);
  const end = new Date(center + 3 * 86400000).toISOString().slice(0, 10);
  const rows = db.prepare("SELECT lat,lon,filter_reason,near_built_up,label FROM detections WHERE acq_datetime_utc>=? AND acq_datetime_utc<? AND landcover_class IN (10,95) AND province IS NOT NULL AND COALESCE(filter_reason,'') != 'outside_vn'").all(start, end) as unknown as Row[];
  const near = rows.filter((row) => haversineKm(row.lat, row.lon, incident.lat, incident.lon) <= incident.radius_km);
  return { id: incident.id, date: incident.fire_date, forest_observations_in_broad_window: near.length,
    outside_buffer: thresholds.map((km, i) => ({ km, observations: near.filter((row) => !masks(row)[i]).length })) };
});
writeFileSync(values.out, JSON.stringify({ forest_observations: forest, results, incidents: matched,
  caveat: "Buffer-only sensitivity on forest observations, not a full reclassification or accuracy estimate. Other masks, confidence, repeated observations and news gating remain separate. Incident windows are +/-2 days and 15-25 km; matches do not confirm a specific satellite pixel." }, null, 2));
db.close();
console.log(JSON.stringify({ forest_observations: forest, results, incident_count: matched.length }));
