import { detectionId, latE4, lonE4 } from "../ids.ts";
import type { Detection } from "../types.ts";

export interface ParseIssue {
  line: number;
  reason: string;
}

export interface ParseResult {
  detections: Detection[];
  /** Rows dropped because type is present and not vegetation (0). */
  droppedNonVegetation: number;
  rejected: ParseIssue[];
  /** Rows ignored because satellite + time + rounded lat/lon was already kept. */
  duplicates: number;
}

export interface ParseOptions {
  /** When true (default), drop FIRMS type 1, 2, and 3. Type null is kept. */
  vegetationOnly?: boolean;
}

/**
 * Parse a FIRMS active-fire CSV (VIIRS or MODIS, archive or area API).
 * Header names are matched case-insensitively. Extra columns are ignored.
 */
export interface FirmsHeader {
  names: readonly string[];
}

/** Header row for a FIRMS CSV. Null when the required columns are missing. */
export function firmsHeader(headerLine: string): FirmsHeader | null {
  const names = splitCsvLine(headerLine.replace(/^\uFEFF/, "")).map((cell) => cell.trim().toLowerCase());
  const has = (name: string) => names.includes(name);
  if (!has("latitude") || !has("longitude") || !has("acq_date") || !has("acq_time")) return null;
  return { names };
}

export function firmsCell(header: FirmsHeader, cells: readonly string[], name: string): string {
  const index = header.names.indexOf(name);
  return index < 0 ? "" : (cells[index] ?? "").trim();
}

export type ParsedFirmsLine =
  | { kind: "empty" }
  | { kind: "reject"; reason: string }
  | { kind: "ok"; detection: Detection };

/** One data line. The caller applies the vegetation filter and dedup. */
export function parseFirmsDataLine(line: string, header: FirmsHeader, source: string, lineNumber: number): ParsedFirmsLine {
  if (line.trim().length === 0) return { kind: "empty" };
  const cells = splitCsvLine(line);
  if (cells.length !== header.names.length) return { kind: "reject", reason: "wrong column count" };
  const parsed = parseRow((name) => firmsCell(header, cells, name), source, lineNumber);
  if (!parsed.ok) return { kind: "reject", reason: parsed.reason };
  return { kind: "ok", detection: parsed.detection };
}

export function parseFirmsCsv(text: string, source: string, options: ParseOptions = {}): ParseResult {
  const vegetationOnly = options.vegetationOnly ?? true;
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/);
  const headerLine = lines.findIndex((line) => line.trim().length > 0);
  if (headerLine < 0) {
    return { detections: [], droppedNonVegetation: 0, rejected: [{ line: 1, reason: "empty file" }], duplicates: 0 };
  }
  const header = firmsHeader(lines[headerLine] ?? "");
  if (!header) {
    return {
      detections: [],
      droppedNonVegetation: 0,
      rejected: [{ line: headerLine + 1, reason: "missing latitude, longitude, acq_date, or acq_time" }],
      duplicates: 0,
    };
  }

  const detections: Detection[] = [];
  const seen = new Set<string>();
  const rejected: ParseIssue[] = [];
  let droppedNonVegetation = 0;
  let duplicates = 0;

  for (let i = headerLine + 1; i < lines.length; i++) {
    const parsed = parseFirmsDataLine(lines[i] ?? "", header, source, i + 1);
    if (parsed.kind === "empty") continue;
    if (parsed.kind === "reject") {
      rejected.push({ line: i + 1, reason: parsed.reason });
      continue;
    }
    if (vegetationOnly && parsed.detection.type != null && parsed.detection.type !== 0) {
      droppedNonVegetation++;
      continue;
    }
    if (seen.has(parsed.detection.id)) {
      duplicates++;
      continue;
    }
    seen.add(parsed.detection.id);
    detections.push(parsed.detection);
  }

  return { detections, droppedNonVegetation, rejected, duplicates };
}

function parseRow(
  get: (name: string) => string,
  source: string,
  _line: number,
): { ok: true; detection: Detection } | { ok: false; reason: string } {
  const lat = get("latitude") === "" ? Number.NaN : Number(get("latitude"));
  const lon = get("longitude") === "" ? Number.NaN : Number(get("longitude"));
  if (!Number.isFinite(lat) || lat < -90 || lat > 90) return { ok: false, reason: "bad latitude" };
  if (!Number.isFinite(lon) || lon < -180 || lon > 180) return { ok: false, reason: "bad longitude" };

  const date = get("acq_date");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { ok: false, reason: "bad acq_date" };
  const dateMs = Date.parse(`${date}T00:00:00Z`);
  if (!Number.isFinite(dateMs) || new Date(dateMs).toISOString().slice(0, 10) !== date) {
    return { ok: false, reason: "bad acq_date" };
  }
  const rawTime = get("acq_time");
  if (!/^\d{1,4}$/.test(rawTime)) return { ok: false, reason: "bad acq_time" };
  const time = rawTime.padStart(4, "0");
  if (!/^\d{4}$/.test(time)) return { ok: false, reason: "bad acq_time" };
  const hours = Number(time.slice(0, 2));
  const minutes = Number(time.slice(2));
  if (hours > 23 || minutes > 59) return { ok: false, reason: "bad acq_time" };
  const acq = `${date}T${time.slice(0, 2)}:${time.slice(2)}:00Z`;

  const daynight = get("daynight").toUpperCase();
  if (daynight !== "D" && daynight !== "N") return { ok: false, reason: "bad daynight" };

  const satellite = get("satellite");
  const instrument = get("instrument");
  if (!satellite || !instrument) return { ok: false, reason: "missing satellite or instrument" };

  const typeRaw = get("type");
  let type: number | null = null;
  if (typeRaw !== "") {
    type = Number(typeRaw);
    if (!Number.isInteger(type)) return { ok: false, reason: "bad type" };
  }

  const detection: Detection = {
    id: detectionId(satellite, acq, lat, lon),
    satellite,
    instrument,
    acq_datetime_utc: acq,
    lat,
    lon,
    frp: numberOrNull(get("frp")),
    confidence: get("confidence"),
    brightness: numberOrNull(get("bright_ti4") || get("brightness")),
    daynight,
    source,
    type,
    scan: numberOrNull(get("scan")),
    track: numberOrNull(get("track")),
    version: get("version") || null,
    brightness_2: numberOrNull(get("bright_ti5") || get("bright_t31")),
  };
  // Touch the rounded key so a bad rounding cannot drift from the id.
  void latE4(lat);
  void lonE4(lon);
  return { ok: true, detection };
}

function numberOrNull(value: string): number | null {
  if (value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/** Small CSV splitter. FIRMS fields are usually unquoted; quotes are accepted. */
export function splitCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (quoted) {
      if (char === '"') {
        if (line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          quoted = false;
        }
      } else {
        current += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === ",") {
      cells.push(current);
      current = "";
    } else {
      current += char;
    }
  }
  cells.push(current);
  return cells;
}
