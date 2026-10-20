import { writeFile } from "node:fs/promises";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { FWI_SPIN_UP_DAYS } from "../src/config.ts";
import { stepCell } from "../src/fwi/series.ts";
import type { AhpScores } from "../src/risk/ahp.ts";
import { ahpAt } from "../src/risk/ahp-lookup.ts";
import { riskVector, RISK_FEATURES, type RiskWeather } from "../src/risk/features.ts";
import {
  applyStandard,
  auc,
  bestF1Threshold,
  columnStats,
  precisionRecall,
  predict,
  quintileCuts,
  trainLogit,
} from "../src/risk/logit.ts";
import type { NoonWeather } from "../src/types.ts";
import { cellContaining } from "../src/weather/grid.ts";

/**
 * Train the experimental logistic model on NASA POWER noon weather joined
 * to public VIIRS S-NPP vegetation detections. Holds out 2025.
 *
 *   npx tsx scripts/train-risk.ts /tmp/fwi-cal/power /tmp/fwi-cal/firms
 *
 * Writes pipeline/src/risk/model.ts. Does not call Open-Meteo and does not upload.
 */

const powerDir = process.argv[2] ?? "data/power";
const firmsDir = process.argv[3] ?? "data/firms";
const hourly = await loadPower(powerDir);
const fires = await loadFires(firmsDir);
const samples: (RiskWeather & { fire: boolean; scores: AhpScores; ahp: number })[] = [];
let skippedLand = 0;

for (const [id, slot] of hourly) {
  const series = noonSeries(id, slot);
  const contiguous = longestRun(series);
  if (contiguous.length <= FWI_SPIN_UP_DAYS) continue;
  const stepped = stepCell(null, contiguous, "era5");
  for (const row of stepped.rows.slice(FWI_SPIN_UP_DAYS)) {
    const land = ahpAt(row.lon, row.lat);
    if (!land) {
      skippedLand += 1;
      continue;
    }
    samples.push({
      day: row.day,
      lat: row.lat,
      lon: row.lon,
      fwi: row.fwi,
      rh: row.rh_pct,
      wind: row.wind_kmh,
      precip: row.precip_mm,
      temp: row.temp_c,
      fire: fires.has(`${id}|${row.day}`),
      scores: land.scores,
      ahp: land.index,
    });
  }
}

const train = samples.filter((sample) => sample.day < "2025-01-01");
const holdout = samples.filter((sample) => sample.day >= "2025-01-01" && sample.day < "2026-01-01");
if (train.length < 100 || holdout.length < 100) {
  console.error(JSON.stringify({ level: "error", event: "risk_train_short", train: train.length, holdout: holdout.length }));
  process.exit(1);
}

const trainRaw = train.map((sample) => riskVector(sample, sample.scores));
const { mean, std } = columnStats(trainRaw);
const trainX = trainRaw.map((row) => applyStandard(row, mean, std));
const trainY = train.map((sample) => (sample.fire ? 1 : 0) as 0 | 1);
const fit = trainLogit(trainX, trainY, { l2: 1, steps: 800, lr: 0.35 });
const trainScores = trainX.map((row) => predict(fit, row));
const threshold = bestF1Threshold(trainScores, trainY);
const holdoutX = holdout.map((sample) => applyStandard(riskVector(sample, sample.scores), mean, std));
const holdoutY = holdout.map((sample) => (sample.fire ? 1 : 0) as 0 | 1);
const holdoutScores = holdoutX.map((row) => predict(fit, row));
const holdoutAuc = auc(holdoutScores, holdoutY);
const holdoutRates = precisionRecall(holdoutScores, holdoutY, threshold);
const trainRates = precisionRecall(trainScores, trainY, threshold);
const trainAhp = train.map((sample) => sample.ahp);
const ahpThreshold = bestF1Threshold(trainAhp, trainY);
const holdoutAhp = holdout.map((sample) => sample.ahp);
const ahpAuc = auc(holdoutAhp, holdoutY);
const ahpRates = precisionRecall(holdoutAhp, holdoutY, ahpThreshold);
const cuts = quintileCuts(trainScores);
const report = {
  cells: hourly.size,
  skipped_without_ahp: skippedLand,
  train_days: train.length,
  train_fires: trainY.reduce((sum, label) => sum + label, 0),
  holdout_year: "2025",
  holdout_days: holdout.length,
  holdout_fires: holdoutY.reduce((sum, label) => sum + label, 0),
  auc: round(holdoutAuc ?? 0),
  precision: round(holdoutRates.precision),
  recall: round(holdoutRates.recall),
  threshold: round(threshold),
  train_precision: round(trainRates.precision),
  train_recall: round(trainRates.recall),
  ahp_auc: round(ahpAuc ?? 0),
  ahp_precision: round(ahpRates.precision),
  ahp_recall: round(ahpRates.recall),
  ahp_threshold: round(ahpThreshold),
  band_cuts: cuts.map((cut) => round(cut)),
};
console.log(JSON.stringify(report, null, 2));

const model = {
  features: RISK_FEATURES,
  mean: mean.map((value) => round6(value)),
  std: std.map((value) => round6(value)),
  intercept: round6(fit.intercept),
  weights: fit.weights.map((value) => round6(value)),
  threshold: round(threshold),
  band_cuts: cuts.map((cut) => round(cut)),
  metrics: {
    holdout_year: "2025",
    auc: report.auc,
    precision: report.precision,
    recall: report.recall,
    train_days: report.train_days,
    train_fires: report.train_fires,
    holdout_days: report.holdout_days,
    holdout_fires: report.holdout_fires,
    ahp_auc: report.ahp_auc,
    ahp_precision: report.ahp_precision,
    ahp_recall: report.ahp_recall,
    ahp_threshold: report.ahp_threshold,
  },
};

const source = `/** Generated by scripts/train-risk.ts. Do not edit by hand. */
export const RISK_MODEL = ${JSON.stringify(model, null, 2)} as const;
`;
await writeFile(new URL("../src/risk/model.ts", import.meta.url), source);

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function round6(value: number): number {
  return Math.round(value * 1e6) / 1e6;
}

async function loadPower(dir: string): Promise<Map<string, PowerSlot>> {
  const names = (await readdir(dir)).filter((name) => name.endsWith(".json"));
  const loaded = new Map<string, PowerSlot>();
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
    const slot = loaded.get(cell.id) ?? {
      lat: cell.lat,
      lon: cell.lon,
      parameter: { T2M: {}, RH2M: {}, WS10M: {}, PRECTOTCORR: {} },
    };
    for (const field of ["T2M", "RH2M", "WS10M", "PRECTOTCORR"] as const) {
      Object.assign(slot.parameter[field], parameter[field]);
    }
    loaded.set(cell.id, slot);
  }
  return loaded;
}

async function loadFires(dir: string): Promise<Set<string>> {
  const names = (await readdir(dir)).filter((name) => name.startsWith("viirs-snpp_") && name.endsWith(".csv"));
  const found = new Set<string>();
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
      found.add(`${cell.id}|${date}`);
    }
  }
  return found;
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
  const time =
    Date.UTC(
      Number(stamp.slice(0, 4)),
      Number(stamp.slice(4, 6)) - 1,
      Number(stamp.slice(6, 8)),
      Number(stamp.slice(8, 10)),
    ) -
    hours * 3_600_000;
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
