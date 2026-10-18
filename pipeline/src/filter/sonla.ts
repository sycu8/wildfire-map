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
  `${THACH_DOI} Table 2 is the forest-type susceptibility scale for Sơn La (1 lowest, 5 highest). ` +
  "Table 5 counts fires by district for 2011–2015. The 2001–2015 total in the same paper is 327 fires and 1,005.9 ha. " +
  "Figures and maps from the paper are not reproduced.";

/**
 * Forest-type rungs stated for Table 2. Levels 2 and 4 are not listed:
 * the cited text names IIIa as lowest, nương rẫy as 3, and the level-5 types.
 */
export const FOREST_TYPE_SCALE = [
  { score: 1, vi: "rừng lá rộng thường xanh giàu (IIIa)", en: "rich evergreen broadleaf (IIIa)" },
  { score: 3, vi: "nương rẫy", en: "swidden field" },
  { score: 5, vi: "tre, nứa, Loi, rừng phục hồi (NR), rừng trồng thông hoặc keo (RT)", en: "bamboo, nứa, Loi, regenerating forest (NR), and pine or acacia plantation (RT)" },
] as const;

/**
 * Province totals from the paper. Not locations. Do not plot these as map points.
 * District figures are the 2011–2015 totals in Table 5.
 */
export const SON_LA_HISTORY = {
  fires_2001_2015: 327,
  burned_ha_2001_2015: 1005.9,
  districts_2011_2015: [
    { name: "Bắc Yên", fires: 24 },
    { name: "Thuận Châu", fires: 16 },
    { name: "Sốp Cộp", fires: 15 },
    { name: "Mường La", fires: 15 },
  ],
  citation: THACH_ATTRIBUTION,
  doi: THACH_DOI,
} as const;

export function isSonLaSwidden(row: { province_code?: string | null; landcover_class?: number | null }): boolean {
  return row.province_code === SON_LA_PROVINCE && row.landcover_class === WORLDCOVER_CROPLAND_CLASS;
}

/** WorldCover tree cover is not IIIa, bamboo, or plantation. Unmatched types stay unscored. */
export function susceptibilityFor(
  province: string | null | undefined,
  landcover: number | null | undefined,
): {
  score: 1 | 3 | 5 | null;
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
    score: rung ? rung.score : null,
    type_vi: rung ? rung.vi : null,
    type_en: rung ? rung.en : null,
    scale: FOREST_TYPE_SCALE,
    citation: THACH_ATTRIBUTION,
    doi: THACH_DOI,
  };
}
