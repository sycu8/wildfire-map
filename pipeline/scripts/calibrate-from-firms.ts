import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { calibrateExtremeCut } from "../src/fwi/calibrate.ts";
import { FWI_SPIN_UP_DAYS } from "../src/config.ts";
import { stepCell } from "../src/fwi/series.ts";
import type { NoonWeather } from "../src/types.ts";
import { cellContaining } from "../src/weather/grid.ts";

/**
 * Join NASA POWER local-noon weather with public FIRMS VIIRS S-NPP country
 * CSVs and print the fifth-level cut. Vegetation detections only (type 0).
 *
 *   npx tsx scripts/calibrate-from-firms.ts /tmp/fwi-cal/power /tmp/fwi-cal/firms
 */

const powerDir = process.argv[2] ?? "data/power";
const firmsDir = process.argv[3] ?? "data/firms";
const hourly = await loadPower(powerDir);
const fires = await loadFires(firmsDir);
const rows: { fwi: number; fire: boolean; day: string; cell: string }[] = [];

for (const [id, slot] of hourly) {
  const series = noonSeries(id, slot);
  const contiguous = longestRun(series);
  if (contiguous.length <= FWI_SPIN_UP_DAYS) continue;
  const stepped = stepCell(null, contiguous, "era5");
  for (const row of stepped.rows.slice(FWI_SPIN_UP_DAYS)) {
    rows.push({
      fwi: row.fwi,
      fire: fires.has(`${id}|${row.day}`),
      day: row.day,
      cell: id,
    });
  }
}

const result = calibrateExtremeCut(rows);
const byYear = new Map<string, { days: number; fires: number }>();
for (const row of rows) {
  const year = row.day.slice(0, 4);
  const slot = byYear.get(year) ?? { days: 0, fires: 0 };
  slot.days += 1;
  if (row.fire) slot.fires += 1;
  byYear.set(year, slot);
}
console.log(
  JSON.stringify(
    {
      cells: hourly.size,
      cell_days: rows.length,
      fire_days: rows.filter((row) => row.fire).length,
      by_year: Object.fromEntries([...byYear.entries()].sort()),
      result,
    },
    null,
    2,
  ),
);

async function loadPower(dir: string): Promise<Map<string, PowerSlot>> {
  const names = (await readdir(dir)).filter((name) => name.endsWith(".json"));
  const hourly = new Map<string, PowerSlot>();
  for (const name of names) {
    const body = JSON.parse(await readFile(join(dir, name), "utf8")) as {
      geometry?: { coordinates?: number[] };
      properties?: { parameter?: Record<string, Record<string, number>> };
    };
    const coordinates = body.geometry?.coordinates;
    const parameter = body.properties?.parameter;
    if (!coordinates || !parameter?.T2M || !parameter.RH2M || !parameter.WS10M || !parameter.PRECTOTCORR) continue;
    const [lon, lat] = coordinates;
    const cell = cellContaining(lat, lon);
    if (!cell) continue;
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
  return hourly;
}

async function loadFires(dir: string): Promise<Set<string>> {
  const names = (await readdir(dir)).filter((name) => name.startsWith("viirs-snpp_") && name.endsWith(".csv"));
  const fires = new Set<string>();
  for (const name of names) {
    const text = await readFile(join(dir, name), "utf8");
    const [header, ...lines] = text.split(/\r?\n/);
    const cols = header.split(",");
    const latAt = cols.indexOf("latitude");
    const lonAt = cols.indexOf("longitude");
    const dateAt = cols.indexOf("acq_date");
    const typeAt = cols.indexOf("type");
    for (const line of lines) {
      if (!line) continue;
      const parts = line.split(",");
      if (typeAt >= 0 && parts[typeAt] !== "0") continue;
      const lat = Number(parts[latAt]);
      const lon = Number(parts[lonAt]);
      const date = parts[dateAt];
      if (!date || !Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      const cell = cellContaining(lat, lon);
      if (!cell) continue;
      fires.add(`${cell.id}|${date}`);
    }
  }
  return fires;
}

interface PowerSlot {
  lat: number;
  lon: number;
  parameter: Record<string, Record<string, number>>;
}

function noonSeries(id: string, slot: PowerSlot): NoonWeather[] {
  const parameter = slot.parameter;
  const out: NoonWeather[] = [];
  for (const stamp of Object.keys(parameter.T2M).filter((key) => key.endsWith("05")).sort()) {
    const date = fromStamp(stamp);
    const temp = parameter.T2M[stamp];
    const rh = parameter.RH2M[stamp];
    const wind = parameter.WS10M[stamp];
    if (!date || !usable(temp) || !usable(rh) || !usable(wind)) continue;
    let precip = 0;
    let hours = 0;
    for (let back = 0; back < 24; back += 1) {
      const value = parameter.PRECTOTCORR[stampHoursBefore(stamp, back)];
      if (!usable(value)) {
        hours = -1;
        break;
      }
      precip += value;
      hours += 1;
    }
    if (hours !== 24) continue;
    out.push({
      cell_id: id,
      lat: slot.lat,
      lon: slot.lon,
      date,
      temp_c: temp,
      rh_pct: rh,
      wind_kmh: wind * 3.6,
      precip_mm: precip,
    });
  }
  return out;
}

function usable(value: number | undefined): value is number {
  return value != null && Number.isFinite(value) && value > -900;
}

function fromStamp(stamp: string): string | null {
  const match = /^(\d{4})(\d{2})(\d{2})05$/.exec(stamp);
  return match ? `${match[1]}-${match[2]}-${match[3]}` : null;
}

function stampHoursBefore(stamp: string, hours: number): string {
  const time = Date.UTC(
    Number(stamp.slice(0, 4)),
    Number(stamp.slice(4, 6)) - 1,
    Number(stamp.slice(6, 8)),
    Number(stamp.slice(8, 10)),
  ) - hours * 3_600_000;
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
  return new Date(Date.parse(`${iso}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
}
