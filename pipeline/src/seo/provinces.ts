import { ARCHIPELAGOS, PROVINCE_CATALOG } from "../admin/provinces.ts";
import { bundledProvinceIndex } from "../boundaries/bundled.ts";
import { PROVINCE_UNITS, slugForCode, slugFromSourceDir } from "../province/units.ts";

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
    const unit = PROVINCE_UNITS.find((item) => item.slug === island.id);
    const parentEn = island.id === "hoang-sa" ? "Da Nang" : island.id === "truong-sa" ? "Khanh Hoa" : parent?.full_name_en ?? null;
    list.push({
      code: island.id,
      slug: island.id,
      nameVi: unit?.full_name_vi ?? island.name_vi,
      nameEn: unit?.full_name_en ?? island.name_en,
      fullNameVi: unit?.full_name_vi ?? island.name_vi,
      fullNameEn: unit?.full_name_en ?? island.name_en,
      kind: "archipelago",
      oldProvinces: [],
      parentNameVi: parent?.full_name_vi ?? null,
      parentNameEn: parentEn,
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

export interface ProvinceCrumb {
  name: string;
  path: string;
}

/** FireTrace, then the parent province when this page has one, then this page. */
export function provinceCrumbs(page: ProvincePage): ProvinceCrumb[] {
  const crumbs: ProvinceCrumb[] = [{ name: "FireTrace", path: "/" }];
  if (page.parentSlug && page.parentNameVi) {
    crumbs.push({ name: page.parentNameVi, path: `/tinh/${page.parentSlug}` });
  }
  crumbs.push({ name: page.fullNameVi, path: `/tinh/${page.slug}` });
  return crumbs;
}

export interface ProvinceBranch {
  page: ProvincePage;
  children: ProvincePage[];
}

/** Provinces in name order. Hoàng Sa and Trường Sa sit under their parent, not beside it. */
export function provinceForest(): ProvinceBranch[] {
  const children = new Map<string, ProvincePage[]>();
  const roots: ProvincePage[] = [];
  for (const page of provincesByName()) {
    if (page.parentSlug) {
      const list = children.get(page.parentSlug) ?? [];
      list.push(page);
      children.set(page.parentSlug, list);
    } else {
      roots.push(page);
    }
  }
  return roots.map((page) => ({ page, children: children.get(page.slug) ?? [] }));
}

export function provinceBox(code: string): ProvinceBox | null {
  const found = bundledProvinceIndex.provinces.find((province) => province.code === code);
  if (!found || !Number.isFinite(found.west)) return null;
  const round = (value: number) => Math.round(value * 1e5) / 1e5;
  return { south: round(found.south), west: round(found.west), north: round(found.north), east: round(found.east) };
}
