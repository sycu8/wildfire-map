import { bundledProvinceIndex, boundaryFeature } from "../boundaries/bundled.ts";
import type { PreparedProvince } from "../admin/provinces.ts";
import { addDays, utcDay, windowBounds, type DateWindow } from "../api/validate.ts";
import type { FirePoint, FireRead, ProvinceCount } from "../store/read.ts";
import type { NoticeRead, ProvinceNotice } from "./notices.ts";
import { PROVINCE_PAGE_COVERAGE, unitBySlug, type ProvinceUnit } from "./units.ts";

/** Shown together, in this order, on every province page. */
export const HOTSPOT_DISCLAIMER = {
  vi: "Điểm nhiệt không phải đám cháy đã xác nhận",
  en: "A hotspot is not a confirmed fire",
} as const;

/**
 * Fields an article front matter block and the SSR renderer can share.
 * `updated` is the store refresh time, or null when D1 has no timestamp.
 */
export const PROVINCE_FRONT_MATTER_KEYS = [
  "slug",
  "title_vi",
  "title_en",
  "description_vi",
  "description_en",
  "updated",
] as const;

export interface ProvinceFrontMatter {
  slug: string;
  title_vi: string;
  title_en: string;
  description_vi: string;
  description_en: string;
  updated: string | null;
}

export interface ProvinceWindowStats {
  from: string;
  to: string;
  count: number;
  frp_sum: number;
  frp_max: number | null;
}

export interface ProvincePageData {
  slug: string;
  code: string;
  kind: ProvinceUnit["kind"];
  parent_id: string | null;
  in_resolution: boolean;
  name_vi: string;
  name_en: string;
  full_name_vi: string;
  full_name_en: string;
  front_matter: ProvinceFrontMatter;
  disclaimer: typeof HOTSPOT_DISCLAIMER;
  note_vi: string | null;
  note_en: string | null;
  center: [number, number] | null;
  bbox: [number, number, number, number] | null;
  zoom: number | null;
  geometry: unknown;
  stats: { days_7: ProvinceWindowStats; days_30: ProvinceWindowStats };
  hotspots: FirePoint[];
  notices: ProvinceNotice[];
  coverage: typeof PROVINCE_PAGE_COVERAGE;
}

export interface ProvincePageDeps {
  api: FireRead;
  notices?: NoticeRead | null;
  now?: Date;
}

const RECENT_LIMIT = 100;

/**
 * Data for `/tinh/{slug}`. SSR imports this. The SPA reads the same object
 * from `GET /api/tinh/:slug`. Returns null when the slug is not one of the
 * 36 `/api/provinces` features.
 */
export async function loadProvincePage(slug: string, deps: ProvincePageDeps): Promise<ProvincePageData | null> {
  const unit = unitBySlug(slug);
  if (!unit) return null;
  const now = deps.now ?? new Date();
  const today = utcDay(now);
  const week = { from: addDays(today, -6), to: today };
  const month = { from: addDays(today, -29), to: today };
  const weekBounds = windowBounds(week.from, week.to);
  const monthBounds = windowBounds(month.from, month.to);
  const [weekCounts, monthCounts, hotspots, updated, notices] = await Promise.all([
    deps.api.counts(weekBounds.start, weekBounds.end),
    deps.api.counts(monthBounds.start, monthBounds.end),
    deps.api.queryProvinceFires({
      province: unit.code,
      start: weekBounds.start,
      end: weekBounds.end,
      limit: RECENT_LIMIT,
    }),
    deps.api.lastUpdated(),
    deps.notices ? deps.notices.forSlug(unit.slug) : Promise.resolve([]),
  ]);
  const shape = bundledProvinceIndex.provinces.find((item) => item.code === unit.code) ?? null;
  const feature = boundaryFeature(unit.code);
  return {
    slug: unit.slug,
    code: unit.code,
    kind: unit.kind,
    parent_id: unit.parent_id,
    in_resolution: unit.in_resolution,
    name_vi: unit.name_vi,
    name_en: unit.name_en,
    full_name_vi: unit.full_name_vi,
    full_name_en: unit.full_name_en,
    front_matter: frontMatter(unit, updated),
    disclaimer: HOTSPOT_DISCLAIMER,
    note_vi: unit.in_resolution
      ? null
      : `${unit.name_vi} là quần đảo trong dữ liệu bản đồ, không phải đơn vị của Nghị quyết 202/2025/QH15.`,
    note_en: unit.in_resolution
      ? null
      : `${unit.name_en} is an island group in the map data, not a unit of Resolution 202/2025/QH15.`,
    center: shape ? centerOf(shape) : null,
    bbox: shape && Number.isFinite(shape.west) ? [shape.west, shape.south, shape.east, shape.north] : null,
    zoom: shape && Number.isFinite(shape.west) ? zoomFor(shape) : null,
    geometry: feature?.geometry ?? null,
    stats: {
      days_7: windowStat(week, weekCounts, unit.code),
      days_30: windowStat(month, monthCounts, unit.code),
    },
    hotspots,
    notices,
    coverage: PROVINCE_PAGE_COVERAGE,
  };
}

export function frontMatter(unit: ProvinceUnit, updated: string | null): ProvinceFrontMatter {
  return {
    slug: unit.slug,
    title_vi: `${unit.name_vi}: điểm nhiệt vệ tinh`,
    title_en: `${unit.name_en}: satellite hotspots`,
    description_vi: `Điểm nhiệt vệ tinh tại ${unit.full_name_vi}. ${HOTSPOT_DISCLAIMER.vi}.`,
    description_en: `Satellite hotspots in ${unit.full_name_en}. ${HOTSPOT_DISCLAIMER.en}.`,
    updated,
  };
}

function windowStat(window: DateWindow, rows: ProvinceCount[], code: string): ProvinceWindowStats {
  const row = rows.find((item) => item.province_code === code);
  return {
    from: window.from,
    to: window.to,
    count: row?.count ?? 0,
    frp_sum: row?.frp_sum ?? 0,
    frp_max: row?.frp_max ?? null,
  };
}

function centerOf(province: PreparedProvince): [number, number] | null {
  const rings = province.polygons.map((part) => part[0]).filter((ring) => ring && ring.length > 0);
  if (!rings.length) return null;
  let lon = 0;
  let lat = 0;
  for (const ring of rings) {
    let sumLon = 0;
    let sumLat = 0;
    for (const pair of ring) {
      sumLon += pair[0];
      sumLat += pair[1];
    }
    lon += sumLon / ring.length;
    lat += sumLat / ring.length;
  }
  return [lon / rings.length, lat / rings.length];
}

function zoomFor(province: PreparedProvince): number {
  const span = Math.max(province.east - province.west, province.north - province.south);
  if (span > 5) return 5.5;
  if (span > 3) return 6.5;
  if (span > 1.5) return 7.2;
  if (span > 0.6) return 8;
  return 9;
}
