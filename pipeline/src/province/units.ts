import { ARCHIPELAGOS, PROVINCE_CATALOG } from "../admin/provinces.ts";

/**
 * URL slug for /tinh/{slug}.
 * Catalog units use `source_dir` with the Decision 19 prefix removed:
 * `01_ha_noi` becomes `ha-noi`. That field is the catalog's stable slug.
 * Hoàng Sa and Trường Sa use their API ids. They are map features, not
 * units named by Resolution 202/2025/QH15.
 */
export function slugFromSourceDir(sourceDir: string): string {
  const slug = sourceDir.replace(/^\d+_/, "").replaceAll("_", "-");
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) throw new Error(`bad province slug from ${sourceDir}`);
  return slug;
}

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
  /** True for the 34 units in Resolution 202/2025/QH15. */
  in_resolution: boolean;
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
    in_resolution: true,
  };
  const islands = ARCHIPELAGOS.filter((island) => island.parent_id === entry.code).map(
    (island): ProvinceUnit => ({
      slug: island.id,
      code: island.id,
      name_vi: island.name_vi,
      name_en: island.name_en,
      full_name_vi: island.name_vi,
      full_name_en: island.name_en,
      kind: "archipelago",
      parent_id: island.parent_id,
      in_resolution: false,
    }),
  );
  return [unit, ...islands];
});

export const PROVINCE_PAGE_COVERAGE = {
  api_features: PROVINCE_UNITS.length,
  resolution_units: PROVINCE_UNITS.filter((unit) => unit.in_resolution).length,
  resolution: "202/2025/QH15",
  archipelago_slugs: PROVINCE_UNITS.filter((unit) => !unit.in_resolution).map((unit) => unit.slug),
} as const;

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
