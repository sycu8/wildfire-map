import { USER_AGENT, VIETNAM_BBOX } from "../config.ts";
import { modelIndex, type WeatherSample } from "./spread.ts";

/**
 * NOAA GFS 0.25° via the NOMADS GRIB filter.
 * OpenDAP on nomads.ncep.noaa.gov was retired (Service Change Notice 25-81).
 * One request asks for temperature, humidity, and 10 m wind inside Vietnam.
 * The reply is a few GRIB2 messages, decoded here. The R2 cache shape is unchanged.
 */
export const GFS_FILTER_URL = "https://nomads.ncep.noaa.gov/cgi-bin/filter_gfs_0p25.pl";

export const NOAA_GFS_ATTRIBUTION =
  "NOAA GFS 0.25° forecast, U.S. National Weather Service / National Centers for Environmental Prediction. Public domain (U.S. Government work). Accessed from the NOMADS GRIB filter (https://nomads.ncep.noaa.gov/).";

const VARIABLES = ["tmp2m", "rh2m", "ugrd10m", "vgrd10m"] as const;

export type GfsCycle = { date: string; hour: "00" | "06" | "12" | "18" };

/** Latest GFS cycle that has had about five hours to reach NOMADS. */
export function gfsCycle(now: Date): GfsCycle {
  const ready = new Date(now.getTime() - 5 * 3_600_000);
  const hour = (Math.floor(ready.getUTCHours() / 6) * 6) as 0 | 6 | 12 | 18;
  const stamp = ["00", "06", "12", "18"][hour / 6] as GfsCycle["hour"];
  return { date: ready.toISOString().slice(0, 10).replaceAll("-", ""), hour: stamp };
}

/** GFS 0.25° grid index. Longitude is 0–360. */
export function gfsIndex(lat: number, lon: number): { lat: number; lon: number } {
  const latIndex = Math.round((lat + 90) / 0.25);
  const lon360 = ((lon % 360) + 360) % 360;
  const lonIndex = Math.round(lon360 / 0.25) % 1440;
  return { lat: Math.max(0, Math.min(720, latIndex)), lon: lonIndex };
}

/** +6 h GFS fields for the Vietnam box. The same host as before; the path is the GRIB filter. */
export function gfsFilterUrl(args: { date: string; hour: string; stepHours?: number }): string {
  const step = String(args.stepHours ?? 6).padStart(3, "0");
  const params = new URLSearchParams({
    dir: `/gfs.${args.date}/${args.hour}/atmos`,
    file: `gfs.t${args.hour}z.pgrb2.0p25.f${step}`,
    var_TMP: "on",
    var_RH: "on",
    var_UGRD: "on",
    var_VGRD: "on",
    lev_2_m_above_ground: "on",
    lev_10_m_above_ground: "on",
    subregion: "",
    toplat: String(VIETNAM_BBOX.north),
    bottomlat: String(VIETNAM_BBOX.south),
    leftlon: String(VIETNAM_BBOX.west),
    rightlon: String(VIETNAM_BBOX.east),
  });
  return `${GFS_FILTER_URL}?${params.toString()}`;
}

type GfsField = {
  cat: number;
  num: number;
  levelType: number;
  level: number;
  ni: number;
  nj: number;
  la1: number;
  lo1: number;
  la2: number;
  lo2: number;
  values: Float64Array;
};

export type GfsGrid = {
  /** Nearest 0.25° point. Null when the grid is empty or the point is outside it. */
  sample(lat: number, lon: number): WeatherSample | null;
};

const FIELD_TMP = { cat: 0, num: 0, level: 2 };
const FIELD_RH = { cat: 1, num: 1, level: 2 };
const FIELD_U = { cat: 2, num: 2, level: 10 };
const FIELD_V = { cat: 2, num: 3, level: 10 };

/**
 * Decode a NOMADS filter subset. An empty body, a retired-endpoint HTML page,
 * or a grid with no finite temperature, humidity, and wind is null.
 */
export function parseGfsSubset(body: ArrayBuffer | Uint8Array): GfsGrid | null {
  const bytes = body instanceof Uint8Array ? body : new Uint8Array(body);
  const fields = readGfsFields(bytes);
  const tmp = pickField(fields, FIELD_TMP);
  const rh = pickField(fields, FIELD_RH);
  const u = pickField(fields, FIELD_U);
  const v = pickField(fields, FIELD_V);
  if (!tmp || !rh || !u || !v) return null;
  if (tmp.values.length === 0 || rh.values.length === 0 || u.values.length === 0 || v.values.length === 0) return null;
  return {
    sample(lat: number, lon: number): WeatherSample | null {
      const temp = valueAt(tmp, lat, lon);
      const humidity = valueAt(rh, lat, lon);
      const east = valueAt(u, lat, lon);
      const north = valueAt(v, lat, lon);
      if (temp == null || humidity == null || east == null || north == null) return null;
      return weatherFromRaw(temp, humidity, east, north);
    },
  };
}

export function windFromUv(uMs: number, vMs: number): { windKmh: number; windFromDeg: number } {
  const toward = (Math.atan2(uMs, vMs) * 180) / Math.PI;
  const toDeg = (toward + 360) % 360;
  return { windKmh: Math.hypot(uMs, vMs) * 3.6, windFromDeg: (toDeg + 180) % 360 };
}

const DATA_LINE = /^\[\d+\]\[\d+\]\[\d+\],?\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)/;
const NAME_LINE = /^(tmp2m|rh2m|ugrd10m|vgrd10m)\b/;

/** First finite value of each variable in a NOMADS ASCII body. */
export function parseGfsAscii(text: string): WeatherSample | null {
  let name = "";
  const values: Partial<Record<(typeof VARIABLES)[number], number>> = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    const named = NAME_LINE.exec(line);
    if (named) {
      name = named[1];
      continue;
    }
    if (!name || values[name as (typeof VARIABLES)[number]] != null) continue;
    const data = DATA_LINE.exec(line);
    if (!data) continue;
    const value = Number(data[1]);
    if (Number.isFinite(value)) values[name as (typeof VARIABLES)[number]] = value;
  }
  if (values.tmp2m == null || values.rh2m == null || values.ugrd10m == null || values.vgrd10m == null) return null;
  return weatherFromRaw(values.tmp2m, values.rh2m, values.ugrd10m, values.vgrd10m);
}

function weatherFromRaw(tempRaw: number, rhRaw: number, uMs: number, vMs: number): WeatherSample | null {
  const tempC = tempRaw > 150 ? tempRaw - 273.15 : tempRaw;
  const rhPct = rhRaw <= 1.5 ? rhRaw * 100 : rhRaw;
  const wind = windFromUv(uMs, vMs);
  if (!Number.isFinite(tempC) || !Number.isFinite(rhPct) || !Number.isFinite(wind.windKmh)) return null;
  return { tempC, rhPct: Math.min(100, Math.max(0, rhPct)), ...wind };
}

function pickField(fields: readonly GfsField[], want: { cat: number; num: number; level: number }): GfsField | null {
  return (
    fields.find((field) => field.cat === want.cat && field.num === want.num && field.levelType === 103 && field.level === want.level) ??
    null
  );
}

function valueAt(field: GfsField, lat: number, lon: number): number | null {
  if (field.ni < 1 || field.nj < 1 || field.values.length < field.ni * field.nj) return null;
  const di = field.ni === 1 ? 0 : (field.lo2 - field.lo1) / (field.ni - 1);
  const dj = field.nj === 1 ? 0 : (field.la2 - field.la1) / (field.nj - 1);
  const i = field.ni === 1 ? 0 : Math.round((lon - field.lo1) / di);
  const j = field.nj === 1 ? 0 : Math.round((lat - field.la1) / dj);
  if (i < 0 || j < 0 || i >= field.ni || j >= field.nj) return null;
  const value = field.values[j * field.ni + i];
  return Number.isFinite(value) ? value : null;
}

function readGfsFields(bytes: Uint8Array): GfsField[] {
  const fields: GfsField[] = [];
  let cursor = 0;
  while (cursor + 16 <= bytes.length) {
    const start = findAscii(bytes, cursor, "GRIB");
    if (start < 0 || start + 16 > bytes.length) break;
    const length = readUint(bytes, start + 8, 8);
    if (length < 16 || start + length > bytes.length) break;
    const message = bytes.subarray(start, start + length);
    const field = readField(message);
    if (field) fields.push(field);
    cursor = start + length;
  }
  return fields;
}

function readField(message: Uint8Array): GfsField | null {
  const sections = new Map<number, Uint8Array>();
  let offset = 16;
  while (offset + 4 <= message.length) {
    if (message[offset] === 0x37 && message[offset + 1] === 0x37 && message[offset + 2] === 0x37 && message[offset + 3] === 0x37) break;
    const length = readUint(message, offset, 4);
    if (length < 5 || offset + length > message.length) return null;
    sections.set(message[offset + 4], message.subarray(offset, offset + length));
    offset += length;
  }
  const grid = sections.get(3);
  const product = sections.get(4);
  const packing = sections.get(5);
  const bitmap = sections.get(6);
  const data = sections.get(7);
  if (!grid || !product || !packing || !data) return null;
  if (bitmap && bitmap.length > 5 && bitmap[5] !== 255) return null;
  if (readUint(grid, 12, 2) !== 0 || readUint(product, 7, 2) !== 0 || readUint(packing, 9, 2) !== 0) return null;
  const ni = readUint(grid, 30, 4);
  const nj = readUint(grid, 34, 4);
  const count = readUint(packing, 5, 4);
  if (ni < 1 || nj < 1 || count !== ni * nj || count > 20_000) return null;
  const bits = packing[19] ?? 0;
  if (bits > 32) return null;
  const ref = readFloat(packing, 11);
  const binaryScale = readInt(packing, 15, 2);
  const decimalScale = readInt(packing, 17, 2);
  if (!Number.isFinite(ref)) return null;
  const raw = data.subarray(5);
  if (bits > 0 && raw.length < Math.ceil((count * bits) / 8)) return null;
  const values = new Float64Array(count);
  const scale = 2 ** binaryScale / 10 ** decimalScale;
  for (let index = 0; index < count; index += 1) {
    const packed = bits === 0 ? 0 : readBits(raw, index * bits, bits);
    values[index] = ref / 10 ** decimalScale + packed * scale;
  }
  return {
    cat: product[9] ?? -1,
    num: product[10] ?? -1,
    levelType: product[22] ?? -1,
    level: readInt(product, 24, 4),
    ni,
    nj,
    la1: readInt(grid, 46, 4) / 1e6,
    lo1: readInt(grid, 50, 4) / 1e6,
    la2: readInt(grid, 55, 4) / 1e6,
    lo2: readInt(grid, 59, 4) / 1e6,
    values,
  };
}

function findAscii(bytes: Uint8Array, from: number, text: string): number {
  const needle = [...text].map((char) => char.charCodeAt(0));
  for (let index = from; index <= bytes.length - needle.length; index += 1) {
    let match = true;
    for (let offset = 0; offset < needle.length; offset += 1) {
      if (bytes[index + offset] !== needle[offset]) {
        match = false;
        break;
      }
    }
    if (match) return index;
  }
  return -1;
}

function readUint(bytes: Uint8Array, offset: number, size: number): number {
  let value = 0;
  for (let index = 0; index < size; index += 1) value = value * 256 + (bytes[offset + index] ?? 0);
  return value;
}

function readInt(bytes: Uint8Array, offset: number, size: number): number {
  const value = readUint(bytes, offset, size);
  const sign = 2 ** (size * 8 - 1);
  return value >= sign ? value - sign * 2 : value;
}

function readFloat(bytes: Uint8Array, offset: number): number {
  const buffer = new ArrayBuffer(4);
  new Uint8Array(buffer).set(bytes.subarray(offset, offset + 4));
  return new DataView(buffer).getFloat32(0, false);
}

function readBits(bytes: Uint8Array, bitOffset: number, count: number): number {
  let value = 0;
  for (let index = 0; index < count; index += 1) {
    const position = bitOffset + index;
    const byte = bytes[Math.floor(position / 8)] ?? 0;
    value = (value << 1) | ((byte >> (7 - (position % 8))) & 1);
  }
  return value;
}

export function sampleIndex(sample: WeatherSample): number {
  return modelIndex(sample);
}

export function gfsRequestHeaders(): HeadersInit {
  return { accept: "application/octet-stream", "user-agent": USER_AGENT };
}
