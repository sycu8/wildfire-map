import { ARCHIPELAGOS, PROVINCE_CATALOG, provinceCodeAt, type ProvinceIndex } from "../admin/provinces.ts";
import { isUrbanAdminUnit, urbanUnitKept } from "../admin/units.ts";
import {
  BUILTUP_MIN_DISTANCE_KM,
  COORD_DECIMALS,
  LOCAL_UTC_OFFSET_HOURS,
  WORLDCOVER_CROPLAND_CLASS,
  WORLDCOVER_FOREST_CLASSES,
} from "../config.ts";
import { haversineKm } from "../cluster/geo.ts";
import { withinBuiltUp } from "../urban/builtup.ts";
import { buildMaskIndex, maskHit, type MaskFeature } from "../urban/geom.ts";
import industrialFeatures from "../urban/industrial-features.json";
import { isStaticCell } from "./static-heat.ts";
import type { Detection } from "../types.ts";

const industrialIndex = buildMaskIndex(industrialFeatures as MaskFeature[]);
/**
 * Public map rules. A detection is shown only when every drop check fails.
 * Reasons are stored for audit. The public JSON never includes the dropped points.
 *
 * Order is first match:
 * 1. outside_vn — not inside the OSM land polygons (province units, Hoàng Sa, Trường Sa).
 * 2. non_vegetation — FIRMS type is present and not 0 (volcano, static land, offshore).
 * 3. cropland — WorldCover 40, including Sơn La. The 2017 scale still names that class; the point is not public.
 * 4. built_up — WorldCover 50. WorldCover has no separate industrial class.
 * 5. not_forest — a null class, or any other known class (shrub, grass, water, bare, wetland, …).
 * 6. industrial — OSM industrial land, man_made=works, power=plant, industrial=*, or a named KCN/KCX/CCN within 1 km.
 * 7. urban — WorldCover class 50 within 400 m, or OSM residential/commercial/retail within 500 m.
 * 8. static — the same ~375 m pixel on at least 12 distinct days in 3 different years,
 *    and those days are not concentrated in February–April.
 * 9. persistent — the same ~1 km cell is detected in at least 8 distinct months
 *    inside some rolling 12-month window, and those days are not concentrated in
 *    February–April. Repeat burning across years is not persistent. Only a forest class can be persistent.
 * 10. urban_unit — a phường, or an old thành phố, thị xã, or thị trấn, unless the
 *    pixel is tree or mangrove and a news match already verified the cluster.
 *    Stored commune_kind and district_kind decide this. The check does not
 *    read the commune polygons itself.
 * 11. near_built_up — forest landcover closer than BUILTUP_MIN_DISTANCE_KM
 *    (default 5 km) to the bundled built-up points. This is on top of the
 *    news gate: a confirmed fire inside that distance stays off every view.
 *
 * Undefined landcover_class means the column is absent. Null means WorldCover was not stored:
 * the point is not public. `landcoverSharePending` is informational only.
 *
 * A kept point is tree cover (10) or mangrove (95), one public dot after dedupe across MODIS, VIIRS, and NOAA.
 * `likely_fire` is a hotspot in forest, not a confirmed fire. It needs that forest class,
 * confidence that is not low, and another satellite or another pass within 24 h and 1 km.
 * A single forest detection stays the internal label `heat`. Both public wordings are
 * điểm nhiệt trong vùng rừng / hotspot in forest. `agricultural_burning` is not issued
 * and is not returned by the public API.
 */
export const FILTER_RULES = {
  forestClasses: WORLDCOVER_FOREST_CLASSES,
  croplandClass: WORLDCOVER_CROPLAND_CLASS,
  builtUpClass: 50,
  persistentMinMonths: 8,
  persistentWindowMonths: 12,
  /** February, March, April. A higher share of days in these months is the burn season, not a mill. */
  persistentBurnMonths: [2, 3, 4] as readonly number[],
  /** Share of distinct detection-days in Feb–Apr above this is seasonal, not persistent. */
  persistentBurnSeasonMaxShare: 0.5,
  /** 0.01° is about 1.1 km. Same scale as the 1 km corroboration window. */
  persistentCellDeg: 0.01,
  corroborationKm: 1,
  corroborationHours: 24,
  /** Dedup grid and the number of decimals shown to people. About 11 m. */
  coordinateDecimals: COORD_DECIMALS,
  displayOffsetHours: LOCAL_UTC_OFFSET_HOURS,
} as const;

export const FILTER_REASONS = [
  "outside_vn",
  "non_vegetation",
  "cropland",
  "built_up",
  "not_forest",
  "persistent",
  "duplicate",
  "urban",
  "industrial",
  "static",
  "urban_unit",
  "near_built_up",
] as const;

export type FilterReason = (typeof FILTER_REASONS)[number];

export type FireLabel = "heat" | "likely_fire" | "agricultural_burning";

export const LABEL_TEXT: Record<FireLabel, { vi: string; en: string }> = {
  heat: { vi: "điểm nhiệt trong vùng rừng", en: "hotspot in forest" },
  likely_fire: { vi: "điểm nhiệt trong vùng rừng", en: "hotspot in forest" },
  /** Stored by an older classifier. The public API remaps this to `heat`. */
  agricultural_burning: { vi: "Đốt nương rẫy", en: "Agricultural burning" },
};

/** Wording and label key the public API returns. An old `agricultural_burning` value becomes `heat`. */
export function publicLabel(label: string | null | undefined): { label: "heat" | "likely_fire"; vi: string; en: string } {
  if (label === "likely_fire") return { label: "likely_fire", vi: LABEL_TEXT.likely_fire.vi, en: LABEL_TEXT.likely_fire.en };
  return { label: "heat", vi: LABEL_TEXT.heat.vi, en: LABEL_TEXT.heat.en };
}

export const LANDCOVER_TEXT: Record<number, { vi: string; en: string }> = {
  10: { vi: "rừng cây", en: "tree cover" },
  20: { vi: "cây bụi", en: "shrub" },
  30: { vi: "cỏ", en: "grass" },
  40: { vi: "đất trồng", en: "cropland" },
  50: { vi: "đất xây dựng", en: "built-up" },
  60: { vi: "đất trống", en: "bare ground" },
  70: { vi: "tuyết", en: "snow" },
  80: { vi: "mặt nước", en: "water" },
  90: { vi: "đất ngập nước", en: "wetland" },
  95: { vi: "rừng ngập mặn", en: "mangrove" },
  100: { vi: "rêu", en: "moss" },
};

const KNOWN_PROVINCES = new Set<string>([
  ...PROVINCE_CATALOG.map((entry) => entry.code),
  ...ARCHIPELAGOS.map((entry) => entry.id),
]);

export interface ClassifiedInput {
  id: string;
  lat: number;
  lon: number;
  frp: number | null;
  confidence: string;
  satellite: string;
  instrument?: string;
  acq_datetime_utc: string;
  /**
   * Stored province from the OSM boundary pass.
   * Undefined means the caller did not supply it, so the polygon test is used.
   * Null or a code outside the 36 units is outside Vietnam.
   */
  province_code?: string | null;
  /**
   * Undefined means the land-cover column is absent.
   * Null is missing WorldCover: the point is not public.
   */
  landcover_class?: number | null;
  type?: number | null;
  /**
   * True when ESA WorldCover class 50, or an OpenStreetMap town polygon,
   * sits within the urban buffer. Undefined means the mask was not run.
   */
  near_built_up?: boolean;
  /**
   * GPS mask from OpenStreetMap polygons. Undefined means that mask was not run.
   * `urban` is residential, commercial, or retail. `industrial` is a plant,
   * industrial landuse, or a named KCN/KCX/CCN.
   */
  mask_reason?: "urban" | "industrial" | null;
  /**
   * Post-July 2025 commune kind. Undefined means the caller did not load it.
   * Null means the point was tested and sits in no commune.
   */
  commune_kind?: string | null;
  /** Old district kind: huyen, thanh_pho, thi_xa, or thi_tran. */
  district_kind?: string | null;
  /** True when this detection's event already has an http(s) news match at or above 0.75. */
  news_verified?: boolean;
}

export interface PublicPoint extends ClassifiedInput {
  label: FireLabel;
}

export interface FilterSummary {
  counts: Record<FilterReason | "kept" | "public", number>;
  rules: {
    forest_classes: readonly number[];
    persistent_min_months: number;
    persistent_window_months: number;
    persistent_burn_months: readonly number[];
    persistent_burn_season_max_share: number;
    persistent_cell_deg: number;
    corroboration_km: number;
    corroboration_hours: number;
    coordinate_decimals: number;
    display_offset_hours: number;
    label: string;
  };
  truncated: boolean;
}

export function emptySummary(truncated = false): FilterSummary {
  const counts = {
    outside_vn: 0,
    non_vegetation: 0,
    cropland: 0,
    built_up: 0,
    not_forest: 0,
    persistent: 0,
    duplicate: 0,
    urban: 0,
    industrial: 0,
    static: 0,
    urban_unit: 0,
    near_built_up: 0,
    kept: 0,
    public: 0,
  };
  return {
    counts,
    rules: {
      forest_classes: FILTER_RULES.forestClasses,
      persistent_min_months: FILTER_RULES.persistentMinMonths,
      persistent_window_months: FILTER_RULES.persistentWindowMonths,
      persistent_burn_months: FILTER_RULES.persistentBurnMonths,
      persistent_burn_season_max_share: FILTER_RULES.persistentBurnSeasonMaxShare,
      persistent_cell_deg: FILTER_RULES.persistentCellDeg,
      corroboration_km: FILTER_RULES.corroborationKm,
      corroboration_hours: FILTER_RULES.corroborationHours,
      coordinate_decimals: FILTER_RULES.coordinateDecimals,
      display_offset_hours: FILTER_RULES.displayOffsetHours,
      label:
        "Public points are WorldCover tree cover (10) or mangrove (95) only. A null class, cropland including Sơn La, built-up, and every other class are hidden. Likely forest fire: forest on the shown point, confidence not low (VIIRS n/h or MODIS at least 30), and another satellite or pass within 24 h and 1 km. A single forest detection stays the internal label heat. Both public wordings are điểm nhiệt trong vùng rừng / hotspot in forest. Persistent means at least 8 distinct months inside a rolling 12-month window, and not concentrated in February–April. Repeat seasons across years are not persistent. Urban is WorldCover class 50 within 400 m, or OpenStreetMap residential, commercial, or retail within 500 m. Industrial is a factory, power plant, industrial landuse, or named KCN/KCX/CCN within 1 km. A forest point within 5 km of the bundled built-up layer (residential, commercial, retail, city, town, suburb, industrial, works, plants, and the KCN/KCX/factory list) is near_built_up. Static is the same 375 m pixel on at least 12 distinct days in 3 years, outside the February–April burn season. Public dots are deduped across MODIS, VIIRS, and NOAA within 1 km of the earliest point, so a fire front is not one dot.",
    },
    truncated,
  };
}

export function knownProvince(code: string | null | undefined): boolean {
  return typeof code === "string" && KNOWN_PROVINCES.has(code);
}

export function provinceNames(code: string | null | undefined): { vi: string | null; en: string | null } {
  if (!code) return { vi: null, en: null };
  const island = ARCHIPELAGOS.find((entry) => entry.id === code);
  if (island) return { vi: island.name_vi, en: island.name_en };
  const province = PROVINCE_CATALOG.find((entry) => entry.code === code);
  if (!province) return { vi: null, en: null };
  return { vi: province.name_vi, en: province.name_en };
}

/** True when the point sits in an OSM province or island polygon from `index`. */
export function insideVietnam(lon: number, lat: number, index: ProvinceIndex): boolean {
  return provinceCodeAt(index, lon, lat) != null;
}

export function spotKey(lat: number, lon: number): string {
  const scale = 1 / FILTER_RULES.persistentCellDeg;
  const latKey = Math.round(lat * scale) / scale;
  const lonKey = Math.round(lon * scale) / scale;
  return `${latKey.toFixed(2)}:${lonKey.toFixed(2)}`;
}

const BURN_MONTHS = new Set<number>(FILTER_RULES.persistentBurnMonths);

/**
 * Detection ids in a cell that burns year-round.
 * A cell qualifies only inside a rolling 12-month window: at least 8 distinct
 * months, and the share of distinct days in February–April is at most half.
 * Months outside that window stay public, so a later season does not hide an older fire.
 */
/**
 * `${spotKey}|${monthIndex}` for every month inside a qualifying window.
 * Built from one row per cell-day so a multi-year load does not hold every detection.
 */
export function persistentSpotMonths(points: readonly { lat: number; lon: number; day: string }[]): Set<string> {
  const cells = new Map<string, Map<number, Map<string, boolean>>>();
  for (const point of points) {
    const parsed = parseYearMonth(point.day);
    if (!parsed) continue;
    const key = spotKey(point.lat, point.lon);
    let months = cells.get(key);
    if (!months) {
      months = new Map();
      cells.set(key, months);
    }
    let days = months.get(parsed.monthIndex);
    if (!days) {
      days = new Map();
      months.set(parsed.monthIndex, days);
    }
    if (!days.has(parsed.day)) days.set(parsed.day, parsed.burn);
  }
  const marked = new Set<string>();
  const span = FILTER_RULES.persistentWindowMonths - 1;
  for (const [key, months] of cells) {
    let min = Infinity;
    let max = -Infinity;
    for (const index of months.keys()) {
      if (index < min) min = index;
      if (index > max) max = index;
    }
    const hit = new Set<number>();
    for (let end = min; end <= max; end++) {
      const start = end - span;
      const seen: number[] = [];
      let days = 0;
      let burnDays = 0;
      for (let month = start; month <= end; month++) {
        const bucket = months.get(month);
        if (!bucket) continue;
        seen.push(month);
        for (const burn of bucket.values()) {
          days += 1;
          if (burn) burnDays += 1;
        }
      }
      if (seen.length < FILTER_RULES.persistentMinMonths) continue;
      if (days === 0 || burnDays / days > FILTER_RULES.persistentBurnSeasonMaxShare) continue;
      for (const month of seen) hit.add(month);
    }
    for (const month of hit) marked.add(`${key}|${month}`);
  }
  return marked;
}

export function persistentIds(rows: readonly ClassifiedInput[]): Set<string> {
  const marked = persistentSpotMonths(rows.map((row) => ({ lat: row.lat, lon: row.lon, day: row.acq_datetime_utc })));
  return persistentIdsFromMarked(rows, marked);
}

/** Ids whose own month sits in `marked`. The mark set may come from a wider history than `rows`. */
export function persistentIdsFromMarked(
  rows: readonly { id: string; lat: number; lon: number; acq_datetime_utc: string }[],
  marked: ReadonlySet<string>,
): Set<string> {
  const persistent = new Set<string>();
  for (const row of rows) {
    const parsed = parseYearMonth(row.acq_datetime_utc);
    if (!parsed) continue;
    if (marked.has(`${spotKey(row.lat, row.lon)}|${parsed.monthIndex}`)) persistent.add(row.id);
  }
  return persistent;
}

function parseYearMonth(iso: string): { day: string; monthIndex: number; burn: boolean } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!match) return null;
  const month = Number(match[2]);
  if (month < 1 || month > 12) return null;
  return {
    day: `${match[1]}-${match[2]}-${match[3]}`,
    monthIndex: Number(match[1]) * 12 + (month - 1),
    burn: BURN_MONTHS.has(month),
  };
}

export function dropReason(
  row: ClassifiedInput,
  persistent: ReadonlySet<string>,
  index?: ProvinceIndex,
  builtUpKm = BUILTUP_MIN_DISTANCE_KM,
): FilterReason | null {
  const outside =
    row.province_code !== undefined
      ? !knownProvince(row.province_code)
      : !index || !insideVietnam(row.lon, row.lat, index);
  if (outside) return "outside_vn";
  if (row.type != null && row.type !== 0) return "non_vegetation";
  if (row.landcover_class === undefined) return null;
  if (row.landcover_class === null) return "not_forest";
  if (row.landcover_class === FILTER_RULES.croplandClass) return "cropland";
  if (row.landcover_class === FILTER_RULES.builtUpClass) return "built_up";
  if (!isForestClass(row.landcover_class)) return "not_forest";
  if (row.mask_reason === "industrial") return "industrial";
  if (row.near_built_up || row.mask_reason === "urban") return "urban";
  if (isStaticCell(row.lat, row.lon)) return "static";
  if (persistent.has(row.id)) return "persistent";
  if (inUrbanUnit(row) && !urbanUnitKept(row.landcover_class, row.news_verified === true)) return "urban_unit";
  if (isForestClass(row.landcover_class) && withinBuiltUp(row.lat, row.lon, builtUpKm)) return "near_built_up";
  return null;
}

function inUrbanUnit(row: ClassifiedInput): boolean {
  if (row.commune_kind === undefined && row.district_kind === undefined) return false;
  return isUrbanAdminUnit(row.commune_kind, row.district_kind);
}

/** VIIRS n/h and MODIS at least 30 are not low. Low stays a heat detection. */
export function confidenceOk(confidence: string): boolean {
  return confidenceRank(confidence) >= 2;
}

export function confidenceRank(confidence: string): number {
  const value = confidence.trim().toLowerCase();
  if (value === "h" || value === "high") return 3;
  if (value === "n" || value === "nominal") return 2;
  if (value === "l" || value === "low") return 1;
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return 0;
  if (numeric >= 80) return 3;
  if (numeric >= 30) return 2;
  return 1;
}

export function withinCorroboration(left: ClassifiedInput, right: ClassifiedInput): boolean {
  const hours = FILTER_RULES.corroborationHours * 3_600_000;
  const a = Date.parse(left.acq_datetime_utc);
  const b = Date.parse(right.acq_datetime_utc);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
  if (Math.abs(a - b) > hours) return false;
  return haversineKm(left.lat, left.lon, right.lat, right.lon) <= FILTER_RULES.corroborationKm;
}

export function displayCoordinate(value: number): number {
  const factor = 10 ** FILTER_RULES.coordinateDecimals;
  return Math.round(value * factor) / factor;
}

/** Asia/Ho_Chi_Minh has no daylight-saving shift. Stored instants stay UTC. */
export function formatUtcPlus7(isoUtc: string): string {
  const date = new Date(isoUtc);
  if (Number.isNaN(date.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? "";
  const hour = get("hour") === "24" ? "00" : get("hour");
  return `${get("year")}-${get("month")}-${get("day")}T${hour}:${get("minute")}:${get("second")}+07:00`;
}

export function localDay(isoUtc: string): string {
  return formatUtcPlus7(isoUtc).slice(0, 10);
}

export interface Classification {
  dropped: { id: string; reason: FilterReason }[];
  publicPoints: PublicPoint[];
  summary: FilterSummary;
}

export function classifyDetections(
  rows: readonly ClassifiedInput[],
  truncated = false,
  index?: ProvinceIndex,
  persistentOverride?: ReadonlySet<string>,
  builtUpKm = BUILTUP_MIN_DISTANCE_KM,
): Classification {
  const persistent = persistentOverride ?? persistentIds(rows);
  const dropped: { id: string; reason: FilterReason }[] = [];
  const kept: ClassifiedInput[] = [];
  for (const row of rows) {
    const reason = dropReason(row, persistent, index, builtUpKm);
    if (reason) dropped.push({ id: row.id, reason });
    else kept.push(row);
  }
  const { publicPoints, duplicates } = dedupeKept(kept);
  dropped.push(...duplicates);
  const summary = emptySummary(truncated);
  for (const item of dropped) summary.counts[item.reason] += 1;
  summary.counts.kept = kept.length;
  summary.counts.public = publicPoints.length;
  return { dropped, publicPoints, summary };
}

export function detectionToClassified(row: Detection): ClassifiedInput {
  return {
    id: row.id,
    lat: row.lat,
    lon: row.lon,
    frp: row.frp,
    confidence: row.confidence,
    satellite: row.satellite,
    instrument: row.instrument,
    acq_datetime_utc: row.acq_datetime_utc,
    province_code: row.province ?? null,
    landcover_class: row.landcover_class,
    type: row.type,
    near_built_up: row.near_built_up === true,
    mask_reason: maskHit(industrialIndex, row.lat, row.lon)?.reason ?? null,
  };
}

export interface FilterAssignment {
  filter_reason: FilterReason | null;
  label: FireLabel | null;
}

/** Reason and label for every id. Public rows keep a null reason. */
export function filterAssignment(
  rows: readonly ClassifiedInput[],
  persistentOverride?: ReadonlySet<string>,
): Map<string, FilterAssignment> {
  const { dropped, publicPoints } = classifyDetections(rows, false, undefined, persistentOverride);
  const assigned = new Map<string, FilterAssignment>();
  for (const row of rows) assigned.set(row.id, { filter_reason: null, label: "heat" });
  for (const item of dropped) assigned.set(item.id, { filter_reason: item.reason, label: null });
  for (const point of publicPoints) assigned.set(point.id, { filter_reason: null, label: point.label });
  return assigned;
}

export function dedupeKept(kept: readonly ClassifiedInput[]): {
  publicPoints: PublicPoint[];
  duplicates: { id: string; reason: "duplicate" }[];
} {
  const clusters = clusterKept(kept);
  const publicPoints: PublicPoint[] = [];
  const duplicates: { id: string; reason: "duplicate" }[] = [];
  for (const members of clusters) {
    const label = labelCluster(members);
    const representative = pickRepresentative(members);
    publicPoints.push({ ...representative, label });
    for (const member of members) {
      if (member.id !== representative.id) duplicates.push({ id: member.id, reason: "duplicate" });
    }
  }
  publicPoints.sort((a, b) => (a.acq_datetime_utc < b.acq_datetime_utc ? 1 : a.acq_datetime_utc > b.acq_datetime_utc ? -1 : a.id < b.id ? 1 : -1));
  return { publicPoints, duplicates };
}

export function isForestClass(landcover: number | null | undefined): boolean {
  return landcover != null && FILTER_RULES.forestClasses.includes(landcover as 10 | 95);
}

function labelCluster(members: readonly ClassifiedInput[]): FireLabel {
  if (!isForestClass(pickRepresentative(members).landcover_class)) return "heat";
  const hours = FILTER_RULES.corroborationHours * 3_600_000;
  const times = members.map((member) => Date.parse(member.acq_datetime_utc));
  for (let i = 0; i < members.length; i++) {
    for (let j = i + 1; j < members.length; j++) {
      if (!Number.isFinite(times[i]) || !Number.isFinite(times[j])) continue;
      if (Math.abs(times[i] - times[j]) > hours) continue;
      if (haversineKm(members[i].lat, members[i].lon, members[j].lat, members[j].lon) > FILTER_RULES.corroborationKm) continue;
      const differentPass =
        members[i].satellite !== members[j].satellite || members[i].acq_datetime_utc !== members[j].acq_datetime_utc;
      if (!differentPass) continue;
      if (confidenceOk(members[i].confidence) || confidenceOk(members[j].confidence)) return "likely_fire";
    }
  }
  return "heat";
}

function pickRepresentative(members: readonly ClassifiedInput[]): ClassifiedInput {
  return members.slice().sort((a, b) => {
    const rank = confidenceRank(b.confidence) - confidenceRank(a.confidence);
    if (rank) return rank;
    const frp = (b.frp ?? -1) - (a.frp ?? -1);
    if (frp) return frp;
    if (a.acq_datetime_utc !== b.acq_datetime_utc) return a.acq_datetime_utc < b.acq_datetime_utc ? -1 : 1;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  })[0];
}

/**
 * Each cluster stays inside the 1 km corroboration radius of its earliest point.
 * A fire front of points 0.8 km apart is several dots, not one chain.
 */
function clusterKept(kept: readonly ClassifiedInput[]): ClassifiedInput[][] {
  const order = kept
    .map((row, index) => ({ row, index, time: Date.parse(row.acq_datetime_utc) }))
    .sort((a, b) => a.time - b.time || (a.row.id < b.row.id ? -1 : a.row.id > b.row.id ? 1 : 0));
  const assigned = new Array<boolean>(order.length).fill(false);
  const clusters: ClassifiedInput[][] = [];
  const hours = FILTER_RULES.corroborationHours * 3_600_000;
  const km = FILTER_RULES.corroborationKm;
  const cell = 0.02;
  const buckets = new Map<string, number[]>();
  const bucketKey = (lat: number, lon: number) => `${Math.floor(lat / cell)}:${Math.floor(lon / cell)}`;
  order.forEach((item, index) => {
    const key = bucketKey(item.row.lat, item.row.lon);
    const list = buckets.get(key) ?? [];
    list.push(index);
    buckets.set(key, list);
  });
  for (let index = 0; index < order.length; index++) {
    if (assigned[index]) continue;
    const seed = order[index];
    assigned[index] = true;
    const members = [seed.row];
    const memberIdx = [index];
    const latBin = Math.floor(seed.row.lat / cell);
    const lonBin = Math.floor(seed.row.lon / cell);
    const candidates: number[] = [];
    for (let dLat = -1; dLat <= 1; dLat++) {
      for (let dLon = -1; dLon <= 1; dLon++) {
        for (const other of buckets.get(`${latBin + dLat}:${lonBin + dLon}`) ?? []) {
          if (other !== index && !assigned[other]) candidates.push(other);
        }
      }
    }
    let grew = true;
    while (grew) {
      grew = false;
      for (const other of candidates) {
        if (assigned[other]) continue;
        const candidate = order[other];
        if (haversineKm(seed.row.lat, seed.row.lon, candidate.row.lat, candidate.row.lon) > km) continue;
        let nearMember = false;
        for (const member of memberIdx) {
          const current = order[member];
          if (!Number.isFinite(current.time) || !Number.isFinite(candidate.time)) continue;
          if (Math.abs(current.time - candidate.time) > hours) continue;
          if (haversineKm(current.row.lat, current.row.lon, candidate.row.lat, candidate.row.lon) > km) continue;
          nearMember = true;
          break;
        }
        if (!nearMember) continue;
        assigned[other] = true;
        members.push(candidate.row);
        memberIdx.push(other);
        grew = true;
      }
    }
    clusters.push(members);
  }
  return clusters;
}

export function forestSql(column: string): string {
  return `${column} IN (${FILTER_RULES.forestClasses.join(", ")})`;
}

export const LANDCOVER_SHARE_DENOMINATOR = 20;

/**
 * True when NULL landcover is strictly more than 5% of the rows in the window.
 * `1 / 20` is the cutoff: `nullCount * 20 > total`. Exactly 5% (1 of 20) is not pending.
 * An empty window is not pending.
 */
export function landcoverSharePending(nullCount: number, total: number): boolean {
  if (!Number.isFinite(nullCount) || !Number.isFinite(total) || total <= 0 || nullCount <= 0) return false;
  return nullCount * LANDCOVER_SHARE_DENOMINATOR > total;
}

/** Tree cover (10) or mangrove (95). A null class is not public. */
export function landcoverSql(alias: string): string {
  return forestSql(`${alias}.landcover_class`);
}

export function isFilterReason(value: string): value is FilterReason {
  return (FILTER_REASONS as readonly string[]).includes(value);
}

export function sensorLabel(satellite: string, instrument: string | undefined): string {
  const name = satelliteName(satellite);
  const inst = instrument?.trim() || instrumentGuess(satellite);
  return inst ? `${inst} · ${name}` : name;
}

function instrumentGuess(satellite: string): string {
  const key = satellite.trim().toUpperCase();
  if (key === "T" || key === "A" || key === "TERRA" || key === "AQUA" || key === "MODIS") return "MODIS";
  return "VIIRS";
}

export function satelliteName(satellite: string): string {
  const key = satellite.trim().toUpperCase();
  const names: Record<string, string> = {
    N: "Suomi NPP",
    NPP: "Suomi NPP",
    N20: "NOAA-20",
    NOAA20: "NOAA-20",
    "NOAA-20": "NOAA-20",
    N21: "NOAA-21",
    NOAA21: "NOAA-21",
    "NOAA-21": "NOAA-21",
    T: "Terra",
    TERRA: "Terra",
    A: "Aqua",
    AQUA: "Aqua",
  };
  return names[key] ?? satellite;
}
