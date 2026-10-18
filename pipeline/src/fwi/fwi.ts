import { FWI_STARTUP } from "../config.ts";
import type { FwiCodes } from "../types.ts";

/**
 * Canadian Forest Fire Weather Index System.
 *
 * Equations: Van Wagner, C.E. and Pickett, T.L. 1985. Equations and FORTRAN
 * program for the Canadian Forest Fire Weather Index System. Forestry
 * Technical Report 33. Also Van Wagner 1987, Forestry Technical Report 35.
 *
 * Numeric checks use the published pyFWI reference vector (a transcription of
 * those equations), e.g. FFMC(17, 42, 25, 0, 85) = 87.69298009277445.
 * The fine-fuel moisture coefficient is the published 147.2.
 *
 * Day length follows Lawson and Armitage 2008 as implemented in the cffdrs
 * R package, which matters in Vietnam:
 *   DMC: latitude > 30° uses the 46°N table; 10–30°N uses the 20°N table;
 *        10°S–10°N uses a constant 9. Most of Vietnam is on the 20°N table;
 *        the far south (Cà Mau, parts of Trường Sa) uses 9.
 *   DC:  latitude > 20°N uses the northern drying factors; 20°S–20°N uses
 *        the equatorial factor 1.4. Most of Vietnam is equatorial for DC;
 *        only the far north uses the Canadian monthly curve.
 * The published reference vector is at 45.98°N, where these tables match the
 * unmodified Canadian factors, so both the boreal check and the tropical
 * adjustment are tested.
 *
 * Startup codes FFMC 85, DMC 6, DC 15 are the Canadian spring defaults. They
 * are the wrong climate for Vietnam. A historical run should start at least
 * {@link FWI_SPIN_UP_DAYS} days before the first day that is shown.
 * Overwintering is not applied: Vietnam has no snow season, and the DC
 * equation already stops drying when the day-length term is negative.
 */

export interface FwiPrevious {
  ffmc: number;
  dmc: number;
  dc: number;
}

export interface FwiNoonInput {
  tempC: number;
  rhPct: number;
  windKmh: number;
  precipMm: number;
  /** 1–12, local month of the noon observation. */
  month: number;
  lat: number;
}

export const FWI_INITIAL: FwiPrevious = { ...FWI_STARTUP };

/** DMC effective day length (Le). Month is 1–12. */
export function dmcDayLength(lat: number, month: number): number {
  const index = monthIndex(month);
  const ell46N = [6.5, 7.5, 9, 12.8, 13.9, 13.9, 12.4, 10.9, 9.4, 8, 7, 6];
  const ell20N = [7.9, 8.4, 8.9, 9.5, 9.9, 10.2, 10.1, 9.7, 9.1, 8.6, 8.1, 7.8];
  const ell20S = [10.1, 9.6, 9.1, 8.5, 8.1, 7.8, 7.9, 8.3, 8.9, 9.4, 9.9, 10.2];
  const ell40S = [11.5, 10.5, 9.2, 7.9, 6.8, 6.2, 6.5, 7.4, 8.7, 10, 11.2, 11.8];
  if (lat > 30) return ell46N[index];
  if (lat > 10) return ell20N[index];
  if (lat > -10) return 9;
  if (lat > -30) return ell20S[index];
  return ell40S[index];
}

/** DC day-length drying factor (Lf). Month is 1–12. */
export function dcDryingFactor(lat: number, month: number): number {
  const index = monthIndex(month);
  const north = [-1.6, -1.6, -1.6, 0.9, 3.8, 5.8, 6.4, 5, 2.4, 0.4, -1.6, -1.6];
  const south = [6.4, 5, 2.4, 0.4, -1.6, -1.6, -1.6, -1.6, -1.6, 0.9, 3.8, 5.8];
  if (lat > 20) return north[index];
  if (lat <= -20) return south[index];
  return 1.4;
}

export function fineFuelMoistureCode(
  previous: number,
  tempC: number,
  rhPct: number,
  windKmh: number,
  precipMm: number,
): number {
  assertWeather(tempC, rhPct, windKmh, precipMm);
  const rh = Math.min(100, rhPct);
  let moisture = 147.2 * (101 - previous) / (59.5 + previous);
  if (precipMm > 0.5) {
    const rain = precipMm - 0.5;
    let next =
      moisture +
      42.5 * rain * Math.exp(-100 / (251 - moisture)) * (1 - Math.exp(-6.93 / rain));
    if (moisture > 150) {
      next += 0.0015 * (moisture - 150) ** 2 * Math.sqrt(rain);
    }
    moisture = Math.min(250, next);
  }
  const ed =
    0.942 * rh ** 0.679 +
    11 * Math.exp((rh - 100) / 10) +
    0.18 * (21.1 - tempC) * (1 - Math.exp(-0.115 * rh));
  let m: number;
  if (moisture > ed) {
    const ko =
      0.424 * (1 - (rh / 100) ** 1.7) + 0.0694 * Math.sqrt(windKmh) * (1 - (rh / 100) ** 8);
    const kd = ko * 0.581 * Math.exp(0.0365 * tempC);
    m = ed + (moisture - ed) * 10 ** -kd;
  } else {
    const ew =
      0.618 * rh ** 0.753 +
      10 * Math.exp((rh - 100) / 10) +
      0.18 * (21.1 - tempC) * (1 - Math.exp(-0.115 * rh));
    if (moisture < ew) {
      const k1 =
        0.424 * (1 - ((100 - rh) / 100) ** 1.7) +
        0.0694 * Math.sqrt(windKmh) * (1 - ((100 - rh) / 100) ** 8);
      const kw = k1 * 0.581 * Math.exp(0.0365 * tempC);
      m = ew - (ew - moisture) * 10 ** -kw;
    } else {
      m = moisture;
    }
  }
  const ffmc = (59.5 * (250 - m)) / (147.2 + m);
  return clamp(ffmc, 0, 101);
}

export function duffMoistureCode(
  previous: number,
  tempC: number,
  rhPct: number,
  precipMm: number,
  lat: number,
  month: number,
): number {
  assertWeather(tempC, rhPct, 0, precipMm);
  const rh = Math.min(100, rhPct);
  let dmc = previous;
  if (precipMm > 1.5) {
    const rain = 0.92 * precipMm - 1.27;
    const moisture = 20 + Math.exp(5.6348 - dmc / 43.43);
    let b: number;
    if (dmc <= 33) b = 100 / (0.5 + 0.3 * dmc);
    else if (dmc <= 65) b = 14 - 1.3 * Math.log(dmc);
    else b = 6.2 * Math.log(dmc) - 17.2;
    const wet = moisture + (1000 * rain) / (48.77 + b * rain);
    const next = 244.72 - 43.43 * Math.log(wet - 20);
    dmc = next > 0 ? next : 0;
  }
  if (tempC <= -1.1) return Math.max(0, dmc);
  const k = 1.894 * (tempC + 1.1) * (100 - rh) * dmcDayLength(lat, month) * 1e-6;
  return Math.max(0, dmc + 100 * k);
}

export function droughtCode(
  previous: number,
  tempC: number,
  precipMm: number,
  lat: number,
  month: number,
): number {
  if (!Number.isFinite(tempC) || !Number.isFinite(precipMm) || precipMm < 0) {
    throw new Error("invalid DC weather input");
  }
  let dc = previous;
  if (precipMm > 2.8) {
    const rain = 0.83 * precipMm - 1.27;
    const qo = 800 * Math.exp(-dc / 400);
    const qr = qo + 3.937 * rain;
    const next = 400 * Math.log(800 / qr);
    dc = next > 0 ? next : 0;
  }
  const lf = dcDryingFactor(lat, month);
  let v = tempC > -2.8 ? 0.36 * (tempC + 2.8) + lf : lf;
  if (v < 0) v = 0;
  return Math.max(0, dc + 0.5 * v);
}

export function initialSpreadIndex(windKmh: number, ffmc: number): number {
  if (!Number.isFinite(windKmh) || windKmh < 0) throw new Error("invalid wind");
  const wind = Math.exp(0.05039 * windKmh);
  const moisture = 147.2 * (101 - ffmc) / (59.5 + ffmc);
  const fuel = 91.9 * Math.exp(-0.1386 * moisture) * (1 + moisture ** 5.31 / 49_300_000);
  return 0.208 * wind * fuel;
}

export function buildupIndex(dmc: number, dc: number): number {
  if (dmc === 0 && dc === 0) return 0;
  if (dmc <= 0.4 * dc) {
    const denominator = dmc + 0.4 * dc;
    if (denominator === 0) return 0;
    return Math.max(0, (0.8 * dmc * dc) / denominator);
  }
  const bui =
    dmc - (1 - (0.8 * dc) / (dmc + 0.4 * dc)) * (0.92 + (0.0114 * dmc) ** 1.7);
  return Math.max(0, bui);
}

export function fireWeatherIndex(isi: number, bui: number): number {
  const duff =
    bui <= 80 ? 0.626 * bui ** 0.809 + 2 : 1000 / (25 + 108.64 * Math.exp(-0.023 * bui));
  const b = 0.1 * isi * duff;
  if (b <= 1) return Math.max(0, b);
  return Math.exp(2.72 * (0.434 * Math.log(b)) ** 0.647);
}

export function nextFwi(previous: FwiPrevious, input: FwiNoonInput): FwiCodes {
  const ffmc = fineFuelMoistureCode(
    previous.ffmc,
    input.tempC,
    input.rhPct,
    input.windKmh,
    input.precipMm,
  );
  const dmc = duffMoistureCode(
    previous.dmc,
    input.tempC,
    input.rhPct,
    input.precipMm,
    input.lat,
    input.month,
  );
  const dc = droughtCode(previous.dc, input.tempC, input.precipMm, input.lat, input.month);
  const isi = initialSpreadIndex(input.windKmh, ffmc);
  const bui = buildupIndex(dmc, dc);
  const fwi = fireWeatherIndex(isi, bui);
  return { ffmc, dmc, dc, isi, bui, fwi };
}

function monthIndex(month: number): number {
  if (!Number.isInteger(month) || month < 1 || month > 12) {
    throw new Error(`month must be 1..12, got ${month}`);
  }
  return month - 1;
}

function assertWeather(tempC: number, rhPct: number, windKmh: number, precipMm: number): void {
  if (!Number.isFinite(tempC)) throw new Error("invalid temperature");
  if (!Number.isFinite(rhPct) || rhPct < 0) throw new Error("invalid relative humidity");
  if (!Number.isFinite(windKmh) || windKmh < 0) throw new Error("invalid wind");
  if (!Number.isFinite(precipMm) || precipMm < 0) throw new Error("invalid precipitation");
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
