import { ARCHIPELAGOS, PROVINCE_CATALOG } from "../admin/provinces.ts";

/**
 * URL slug for /tinh/{slug}.
 * Catalog units use `source_dir` with the Decision 19 prefix removed:
 * `01_ha_noi` becomes `ha-noi`. That field is the catalog's stable slug.
 * Hoàng Sa and Trường Sa use their API ids. Both are part of Vietnam.
 * Đặc khu Hoàng Sa belongs to TP. Đà Nẵng. Đặc khu Trường Sa belongs to tỉnh Khánh Hòa.
 */
export function slugFromSourceDir(sourceDir: string): string {
  const slug = sourceDir.replace(/^\d+_/, "").replaceAll("_", "-");
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) throw new Error(`bad province slug from ${sourceDir}`);
  return slug;
}

/**
 * Page titles for the two đặc khu. The parent is part of the name.
 * Hoàng Sa belongs to Đà Nẵng. Trường Sa belongs to Khánh Hòa.
 */
const ZONE_NAME: Record<string, { vi: string; en: string }> = {
  "hoang-sa": {
    vi: "Đặc khu Hoàng Sa (TP Đà Nẵng)",
    en: "Hoang Sa Special Zone (Da Nang)",
  },
  "truong-sa": {
    vi: "Đặc khu Trường Sa (tỉnh Khánh Hòa)",
    en: "Truong Sa Special Zone (Khanh Hoa)",
  },
};

export type ProvinceKind = "province" | "city" | "archipelago";

export interface ProvinceUnit {
  slug: string;
  code: string;
  name_vi: string;
  name_en: string;
  full_name_vi: string;
  full_name_en: string;
  kind: ProvinceKind;
  parent_id: string | null;
  /** Parent province page slug. Null when this page is the province itself. */
  parent_province: string | null;
}

/**
 * 36 page units, in the same order as `/api/provinces` and `/api/stats`:
 * each catalog unit, with Hoàng Sa after Đà Nẵng and Trường Sa after Khánh Hòa.
 */
export const PROVINCE_UNITS: readonly ProvinceUnit[] = PROVINCE_CATALOG.flatMap((entry) => {
  const unit: ProvinceUnit = {
    slug: slugFromSourceDir(entry.source_dir),
    code: entry.code,
    name_vi: entry.name_vi,
    name_en: entry.name_en,
    full_name_vi: entry.full_name_vi,
    full_name_en: entry.full_name_en,
    kind: entry.kind,
    parent_id: null,
    parent_province: null,
  };
  const islands = ARCHIPELAGOS.filter((island) => island.parent_id === entry.code).map(
    (island): ProvinceUnit => ({
      slug: island.id,
      code: island.id,
      name_vi: island.name_vi,
      name_en: ZONE_NAME[island.id]?.en ?? island.name_en,
      full_name_vi: ZONE_NAME[island.id]?.vi ?? island.name_vi,
      full_name_en: ZONE_NAME[island.id]?.en ?? island.name_en,
      kind: "archipelago",
      parent_id: island.parent_id,
      parent_province: unit.slug,
    }),
  );
  return [unit, ...islands];
});

export const PROVINCE_PAGE_COVERAGE = {
  api_features: PROVINCE_UNITS.length,
  parent_province: Object.fromEntries(
    PROVINCE_UNITS.flatMap((unit) => (unit.parent_province ? [[unit.slug, unit.parent_province] as const] : [])),
  ),
};

const BY_SLUG = new Map(PROVINCE_UNITS.map((unit) => [unit.slug, unit]));
const BY_CODE = new Map(PROVINCE_UNITS.map((unit) => [unit.code, unit]));

export function unitBySlug(slug: string): ProvinceUnit | null {
  return BY_SLUG.get(slug) ?? null;
}

export function unitByCode(code: string): ProvinceUnit | null {
  return BY_CODE.get(code) ?? null;
}

export function slugForCode(code: string): string | null {
  return BY_CODE.get(code)?.slug ?? null;
}

const PARENT_PAGES: Record<string, string> = { "hoang-sa": "da-nang", "truong-sa": "khanh-hoa" };
for (const [slug, parent] of Object.entries(PARENT_PAGES)) {
  const unit = BY_SLUG.get(slug);
  if (!unit || unit.parent_province !== parent) {
    throw new Error(`${slug} belongs with /tinh/${parent}`);
  }
}
