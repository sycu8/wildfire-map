import { WORLDCOVER_CROPLAND_CLASS } from "../config.ts";

/** Sơn La in the 34-province catalog. The paper is about this province only. */
export const SON_LA_PROVINCE = "14";

export const THACH_DOI = "https://doi.org/10.25073/2588-1094/vnuees.4088";

/**
 * Citation for facts taken from the paper. Figures and maps are not copied.
 * Same DOI as the articles branch. Crossref deposits only Pham Xuan Canh.
 * The PDF byline names three authors, so the citation names all three and does not say "et al."
 * VNU Journal of Science: Earth and Environmental Sciences 33(3):53–66.
 */
export const THACH_AUTHORS = "Nguyễn Ngọc Thạch, Đặng Ngô Bảo Toàn, Phạm Xuân Cảnh";

export const THACH_ATTRIBUTION =
  `${THACH_AUTHORS} (2017). VNU Journal of Science: Earth and Environmental Sciences 33(3):53–66. ` +
  `${THACH_DOI} The paper describes forest-type fire susceptibility in Sơn La, including the classes in Table 2, and a historical fire record for the province. ` +
  "It is not a list of map points. Figures and maps from the paper are not reproduced.";

/** Table 2 classes for Sơn La. Names only: the paper's rung numbers are not published. */
export const FOREST_TYPE_SCALE = [
  { vi: "rừng lá rộng thường xanh giàu (IIIa)", en: "rich evergreen broadleaf (IIIa)" },
  { vi: "nương rẫy", en: "swidden field" },
  { vi: "tre, nứa, Loi, rừng phục hồi (NR), rừng trồng thông hoặc keo (RT)", en: "bamboo, nứa, Loi, regenerating forest (NR), and pine or acacia plantation (RT)" },
] as const;

/**
 * Qualitative province note. Not locations, and not the paper's counts.
 * Do not plot this as map points.
 */
export const SON_LA_HISTORY = {
  vi: "Không phải điểm trên bản đồ. Nguyễn Ngọc Thạch, Đặng Ngô Bảo Toàn, Phạm Xuân Cảnh (2017) mô tả mức dễ cháy và ghi nhận lịch sử cháy ở Sơn La.",
  en: "Not map points. Nguyễn Ngọc Thạch, Đặng Ngô Bảo Toàn, Phạm Xuân Cảnh (2017) describe fire susceptibility and a historical record for Sơn La.",
  authors: THACH_AUTHORS,
  doi: THACH_DOI,
} as const;

export function isSonLaSwidden(row: { province_code?: string | null; landcover_class?: number | null }): boolean {
  return row.province_code === SON_LA_PROVINCE && row.landcover_class === WORLDCOVER_CROPLAND_CLASS;
}

/** WorldCover tree cover is not IIIa, bamboo, or plantation. Unmatched types stay unnamed. */
export function susceptibilityFor(
  province: string | null | undefined,
  landcover: number | null | undefined,
): {
  type_vi: string | null;
  type_en: string | null;
  scale: typeof FOREST_TYPE_SCALE;
  citation: string;
  doi: string;
} | null {
  if (province !== SON_LA_PROVINCE) return null;
  const swidden = landcover === WORLDCOVER_CROPLAND_CLASS;
  const rung = swidden ? FOREST_TYPE_SCALE[1] : null;
  return {
    type_vi: rung ? rung.vi : null,
    type_en: rung ? rung.en : null,
    scale: FOREST_TYPE_SCALE,
    citation: THACH_ATTRIBUTION,
    doi: THACH_DOI,
  };
}
