import { bundledProvinceIndex, boundaryFeature } from "../boundaries/bundled.ts";
import type { PreparedProvince } from "../admin/provinces.ts";
import { addDays, utcDay, windowBounds, type DateWindow } from "../api/validate.ts";
import {combinedCounts,provinceHotspots} from "../store/forest.ts";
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
  /** Slug of the parent province page, or null. */
  parent_province: string | null;
  parent_label_vi: string | null;
  parent_label_en: string | null;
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

/** Plain belonging copy. Both districts are part of Vietnam. */
const BELONGING: Record<string, { parent: string; label_vi: string; label_en: string; note_vi: string; note_en: string }> = {
  "hoang-sa": {
    parent: "da-nang",
    label_vi: "TP. Đà Nẵng",
    label_en: "Da Nang",
    note_vi: "Đặc khu Hoàng Sa là một phần của Việt Nam. Đặc khu Hoàng Sa thuộc TP. Đà Nẵng.",
    note_en: "Hoang Sa Special Zone (Da Nang) is part of Vietnam. Hoang Sa Special Zone (Da Nang) belongs to Da Nang.",
  },
  "truong-sa": {
    parent: "khanh-hoa",
    label_vi: "tỉnh Khánh Hòa",
    label_en: "Khanh Hoa",
    note_vi: "Đặc khu Trường Sa là một phần của Việt Nam. Đặc khu Trường Sa thuộc tỉnh Khánh Hòa.",
    note_en: "Truong Sa Special Zone (Khanh Hoa) is part of Vietnam. Truong Sa Special Zone (Khanh Hoa) belongs to Khanh Hoa.",
  },
};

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
  const cutoff=Math.floor(+now/300000)*300000;
  const iso=(t:number)=>new Date(t).toISOString().replace(".000Z","Z");
  const rolling=(days:number)=>({start:iso(cutoff-days*86400000),end:iso(cutoff)});
  const weekBounds = deps.api.forestPasses?rolling(7):windowBounds(week.from, week.to);
  const monthBounds = deps.api.forestPasses?rolling(30):windowBounds(month.from, month.to);
  if(deps.api.forestPasses){
    week.from=weekBounds.start.slice(0,10);month.from=monthBounds.start.slice(0,10);
  }
  const [weekCounts, monthCounts, hotspots, updated, notices,passes] = await Promise.all([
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
    deps.api.forestPasses?.({...monthBounds,province:unit.code})??Promise.resolve([]),
  ]);
  const weekly=passes.filter(p=>p.time>=weekBounds.start);
  const shape = bundledProvinceIndex.provinces.find((item) => item.code === unit.code) ?? null;
  const feature = boundaryFeature(unit.code);
  const belonging = BELONGING[unit.slug] ?? null;
  return {
    slug: unit.slug,
    code: unit.code,
    kind: unit.kind,
    parent_id: unit.parent_id,
    parent_province: belonging ? belonging.parent : unit.parent_province,
    parent_label_vi: belonging?.label_vi ?? null,
    parent_label_en: belonging?.label_en ?? null,
    name_vi: unit.name_vi,
    name_en: unit.name_en,
    full_name_vi: unit.full_name_vi,
    full_name_en: unit.full_name_en,
    front_matter: frontMatter(unit, updated),
    disclaimer: HOTSPOT_DISCLAIMER,
    note_vi: belonging?.note_vi ?? null,
    note_en: belonging?.note_en ?? null,
    center: shape ? centerOf(shape) : null,
    bbox: shape && Number.isFinite(shape.west) ? [shape.west, shape.south, shape.east, shape.north] : null,
    zoom: shape && Number.isFinite(shape.west) ? zoomFor(shape) : null,
    geometry: feature?.geometry ?? null,
    stats: {
      days_7: windowStat(week, combinedCounts(weekCounts,weekly), unit.code),
      days_30: windowStat(month, combinedCounts(monthCounts,passes), unit.code),
    },
    hotspots:provinceHotspots(hotspots,weekly,RECENT_LIMIT),
    notices,
    coverage: PROVINCE_PAGE_COVERAGE,
  };
}

export function frontMatter(unit: ProvinceUnit, updated: string | null): ProvinceFrontMatter {
  return {
    slug: unit.slug,
    title_vi: `${unit.parent_province ? unit.full_name_vi : unit.name_vi}: điểm nhiệt vệ tinh`,
    title_en: `${unit.parent_province ? unit.full_name_en : unit.name_en}: satellite hotspots`,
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
