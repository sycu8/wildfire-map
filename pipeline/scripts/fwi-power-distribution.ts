import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fwiDistribution } from "../src/fwi/calibrate.ts";
import { FWI_SPIN_UP_DAYS } from "../src/config.ts";
import { stepCell } from "../src/fwi/series.ts";
import type { NoonWeather } from "../src/types.ts";
import { cellContaining } from "../src/weather/grid.ts";

/**
 * Summarise Canadian FWI at local noon from NASA POWER hourly JSON.
 * Public-domain weather only. This does not read FIRMS and does not
 * change the level cuts. Point the directory at one JSON file per
 * cell-year from the POWER hourly point API (T2M, RH2M, WS10M, PRECTOTCORR,
 * time-standard=UTC).
 *
 *   npx tsx scripts/fwi-power-distribution.ts /tmp/fwi-cal/power
 */

const dir = process.argv[2] ?? "data/power";
const names = (await readdir(dir)).filter((name) => name.endsWith(".json")).sort();
const byCell = new Map<string, NoonWeather[]>();
const hourly = new Map<string, { lat: number; lon: number; parameter: Record<string, Record<string, number>> }>();

for (const name of names) {
  const body = JSON.parse(await readFile(join(dir, name), "utf8")) as {
    geometry?: { coordinates?: number[] };
    properties?: { parameter?: Record<string, Record<string, number>> };
  };
  const coordinates = body.geometry?.coordinates;
  const parameter = body.properties?.parameter;
  if (!coordinates || !parameter?.T2M || !parameter.RH2M || !parameter.WS10M || !parameter.PRECTOTCORR) {
    console.warn(JSON.stringify({ level: "warn", event: "power_skip", name }));
    continue;
  }
  const [lon, lat] = coordinates;
  const cell = cellContaining(lat, lon);
  if (!cell) {
    console.warn(JSON.stringify({ level: "warn", event: "power_off_grid", name, lat, lon }));
    continue;
  }
  const slot = hourly.get(cell.id) ?? {
    lat: cell.lat,
    lon: cell.lon,
    parameter: { T2M: {}, RH2M: {}, WS10M: {}, PRECTOTCORR: {} },
  };
  for (const field of ["T2M", "RH2M", "WS10M", "PRECTOTCORR"] as const) {
    Object.assign(slot.parameter[field], parameter[field]);
  }
  hourly.set(cell.id, slot);
}

for (const [id, slot] of hourly) {
  const parameter = slot.parameter;
  const noons = Object.keys(parameter.T2M)
    .filter((stamp) => stamp.endsWith("05"))
    .sort();
  for (const stamp of noons) {
    const noon = fromStamp(stamp);
    if (noon == null) continue;
    const temp = parameter.T2M[stamp];
    const rh = parameter.RH2M[stamp];
    const wind = parameter.WS10M[stamp];
    if (!usable(temp) || !usable(rh) || !usable(wind)) continue;
    let precip = 0;
    let hours = 0;
    for (let back = 0; back < 24; back += 1) {
      const key = stampHoursBefore(stamp, back);
      const value = parameter.PRECTOTCORR[key];
      if (!usable(value)) {
        hours = -1;
        break;
      }
      precip += value;
      hours += 1;
    }
    if (hours !== 24) continue;
    const row: NoonWeather = {
      cell_id: id,
      lat: slot.lat,
      lon: slot.lon,
      date: noon,
      temp_c: temp,
      rh_pct: rh,
      wind_kmh: wind * 3.6,
      precip_mm: precip,
    };
    const list = byCell.get(row.cell_id) ?? [];
    list.push(row);
    byCell.set(row.cell_id, list);
  }
}

const values: number[] = [];
let from = "";
let to = "";
for (const series of byCell.values()) {
  series.sort((a, b) => a.date.localeCompare(b.date));
  const contiguous = longestRun(series);
  if (contiguous.length <= FWI_SPIN_UP_DAYS) continue;
  const stepped = stepCell(null, contiguous, "era5");
  const shown = stepped.rows.slice(FWI_SPIN_UP_DAYS);
  for (const row of shown) {
    values.push(row.fwi);
    if (!from || row.day < from) from = row.day;
    if (!to || row.day > to) to = row.day;
  }
}

const summary = fwiDistribution(values);
console.log(
  JSON.stringify(
    {
      source: "NASA POWER hourly, public domain",
      cells: byCell.size,
      noon: "05:00 UTC (12:00 Asia/Ho_Chi_Minh)",
      from,
      to,
      spin_up_days: FWI_SPIN_UP_DAYS,
      distribution: summary,
    },
    null,
    2,
  ),
);

function usable(value: number | undefined): value is number {
  return value != null && Number.isFinite(value) && value > -900;
}

function fromStamp(stamp: string): string | null {
  const match = /^(\d{4})(\d{2})(\d{2})05$/.exec(stamp);
  if (!match) return null;
  return `${match[1]}-${match[2]}-${match[3]}`;
}

function stampHoursBefore(stamp: string, hours: number): string {
  const year = Number(stamp.slice(0, 4));
  const month = Number(stamp.slice(4, 6));
  const day = Number(stamp.slice(6, 8));
  const hour = Number(stamp.slice(8, 10));
  const time = Date.UTC(year, month - 1, day, hour) - hours * 3_600_000;
  const date = new Date(time);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}${pad(date.getUTCHours())}`;
}

function longestRun(series: readonly NoonWeather[]): NoonWeather[] {
  let best: NoonWeather[] = [];
  let current: NoonWeather[] = [];
  for (const day of series) {
    const previous = current[current.length - 1];
    if (!previous || nextDay(previous.date) === day.date) current.push(day);
    else current = [day];
    if (current.length > best.length) best = current;
  }
  return best;
}

function nextDay(iso: string): string {
  const time = Date.parse(`${iso}T00:00:00Z`) + 86_400_000;
  return new Date(time).toISOString().slice(0, 10);
}
