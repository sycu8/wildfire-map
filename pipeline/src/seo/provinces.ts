import { ARCHIPELAGOS, PROVINCE_CATALOG } from "../admin/provinces.ts";
import { bundledProvinceIndex } from "../boundaries/bundled.ts";
import { slugForCode, slugFromSourceDir } from "../province/units.ts";

export interface ProvincePage {
  code: string;
  slug: string;
  nameVi: string;
  nameEn: string;
  fullNameVi: string;
  fullNameEn: string;
  kind: "province" | "city" | "archipelago";
  oldProvinces: readonly string[];
  parentNameVi: string | null;
  parentNameEn: string | null;
  /** `/tinh/{slug}` of the province this page belongs to, or null. */
  parentSlug: string | null;
}

export interface ProvinceBox {
  south: number;
  west: number;
  north: number;
  east: number;
}

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** ASCII slug. đ/Đ do not decompose under NFD, so they are replaced first. */
export function slugify(value: string): string {
  const ascii = value.normalize("NFD").replace(/đ/gi, "d").replace(/\p{M}/gu, "");
  return ascii
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function pages(): ProvincePage[] {
  const catalog = new Map(PROVINCE_CATALOG.map((entry) => [entry.code, entry]));
  const list: ProvincePage[] = PROVINCE_CATALOG.map((entry) => ({
    code: entry.code,
    slug: slugFromSourceDir(entry.source_dir),
    nameVi: entry.name_vi,
    nameEn: entry.name_en,
    fullNameVi: entry.full_name_vi,
    fullNameEn: entry.full_name_en,
    kind: entry.kind,
    oldProvinces: entry.old_provinces,
    parentNameVi: null,
    parentNameEn: null,
    parentSlug: null,
  }));
  for (const island of ARCHIPELAGOS) {
    const parent = catalog.get(island.parent_id);
    list.push({
      code: island.id,
      slug: island.id,
      nameVi: island.name_vi,
      nameEn: island.name_en,
      fullNameVi: `Quần đảo ${island.name_vi}`,
      fullNameEn: `${island.name_en} island group`,
      kind: "archipelago",
      oldProvinces: [],
      parentNameVi: parent?.full_name_vi ?? null,
      parentNameEn: parent?.full_name_en ?? null,
      parentSlug: slugForCode(island.parent_id),
    });
  }
  const seen = new Set<string>();
  for (const page of list) {
    if (!SLUG.test(page.slug)) throw new Error(`province slug is not URL-safe: ${page.slug}`);
    if (seen.has(page.slug)) throw new Error(`duplicate province slug ${page.slug}`);
    seen.add(page.slug);
  }
  if (list.length !== 36) throw new Error(`expected 36 province pages, found ${list.length}`);
  return list;
}

/** 34 units from Resolution 202/2025/QH15, plus Hoàng Sa and Trường Sa. */
export const PROVINCE_PAGES: readonly ProvincePage[] = pages();

const BY_SLUG = new Map(PROVINCE_PAGES.map((page) => [page.slug, page]));

export function provinceBySlug(slug: string): ProvincePage | undefined {
  return BY_SLUG.get(slug);
}

export function provincesByName(): ProvincePage[] {
  return [...PROVINCE_PAGES].sort((a, b) => a.nameVi.localeCompare(b.nameVi, "vi"));
}

export function provinceBox(code: string): ProvinceBox | null {
  const found = bundledProvinceIndex.provinces.find((province) => province.code === code);
  if (!found || !Number.isFinite(found.west)) return null;
  const round = (value: number) => Math.round(value * 1e5) / 1e5;
  return { south: round(found.south), west: round(found.west), north: round(found.north), east: round(found.east) };
}
