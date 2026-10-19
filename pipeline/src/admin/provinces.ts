import { WORLDCOVER_FOREST_CLASSES } from "../config.ts";
import { pointInPolygon } from "../weather/grid.ts";
import type { Detection, FireEvent } from "../types.ts";

/**
 * Vietnam's 34 provincial units after Resolution 202/2025/QH15 (1 July 2025).
 * Codes are Decision 19/2025/QĐ-TTg. `old_provinces` lists the pre-merger
 * provinces dissolved into the unit, in the order Article 1 names them.
 * Units the resolution left unchanged have an empty list. Huế was already a
 * centrally-run city and is one of those unchanged units.
 *
 * Resolutions 36/2026/QH16 and 39/2026/QH16 later made Quảng Ninh and Bắc Ninh
 * centrally-run cities. The polygons did not change. Names here are the
 * 1 July 2025 names.
 */
export interface ProvinceCatalogEntry {
  code: string;
  name_vi: string;
  name_en: string;
  full_name_vi: string;
  full_name_en: string;
  /** July 2025 status. Quảng Ninh and Bắc Ninh became cities in 2026. */
  kind: "province" | "city";
  old_provinces: readonly string[];
  /** Stable slug for this unit. Not a download path. */
  source_dir: string;
  /** Set when the polygon is the one that contains that archipelago. */
  archipelago?: "Hoàng Sa" | "Trường Sa";
}

/**
 * Province geometry is OpenStreetMap, ODbL 1.0. The committed GeoJSON is a
 * Derivative Database: share-alike applies to that file, not to the rest of
 * the pipeline. Names and `old_provinces` come from Resolution 202/2025/QH15
 * and Decision 19/2025/QĐ-TTg, not from the OSM `name` tag.
 */
export const PROVINCE_BOUNDARY_SOURCE = {
  provider: "OpenStreetMap",
  licence: "ODbL-1.0",
  licence_name: "Open Database License 1.0",
  licence_url: "https://opendatacommons.org/licenses/odbl/1-0/",
  copyright_url: "https://www.openstreetmap.org/copyright",
  attribution: "© OpenStreetMap contributors",
  simplify_epsilon_deg: 0.002,
  resolution: "202/2025/QH15",
  decision: "19/2025/QĐ-TTg",
  /** Public offer of this Derivative Database. Cuong approved publication on the site. */
  public_provinces_url: "https://firetrace.orangecloud.vn/data/provinces.geojson",
  public_fires_url: "https://firetrace.orangecloud.vn/data/provinces_with_fires.geojson",
} as const;

export const BOUNDARY_SHARE_ALIKE =
  "This GeoJSON is a Derivative Database of OpenStreetMap under the Open Database License 1.0. The files are offered at https://firetrace.orangecloud.vn/data/provinces.geojson and https://firetrace.orangecloud.vn/data/provinces_with_fires.geojson. Share-alike applies to those files, not to the application, the fire detections, or other layers kept as a separate database. A rendered map is a Produced Work and can be licensed separately; these boundary files stay under ODbL.";

/**
 * OSM `admin_level=4` relation for each July 2025 unit.
 * Queried from Overpass on 2026-10-18 (34 relations).
 * OSM may already say Thành phố for Quảng Ninh, Bắc Ninh, and Đồng Nai.
 * Catalog names stay the 1 July 2025 names.
 */
export const OSM_PROVINCE_RELATIONS: Readonly<Record<string, number>> = {
  "01": 1903516,
  "04": 1844412,
  "08": 1903418,
  "11": 1903340,
  "12": 1903322,
  "14": 1903291,
  "15": 1903400,
  "19": 1902967,
  "20": 5522596,
  "22": 1902947,
  "24": 1902690,
  "25": 1902930,
  "31": 1902682,
  "33": 1901032,
  "37": 1900963,
  "38": 1898590,
  "40": 1898509,
  "42": 1898458,
  "44": 1895630,
  "46": 1891483,
  "48": 1891418,
  "51": 1890793,
  "52": 1884018,
  "56": 1887959,
  "66": 1884034,
  "68": 1885367,
  "75": 1904421,
  "79": 1973756,
  "80": 1898961,
  "82": 1875866,
  "86": 1875887,
  "91": 1875748,
  "92": 1874283,
  "96": 1873490,
};

/**
 * Quần đảo Hoàng Sa (`name:vi` on relation 2417005). The Đà Nẵng
 * admin_level=4 relation does not contain it. The build script unions this
 * multipolygon into code 48. Trường Sa is already inside the Khánh Hòa relation.
 */
export const OSM_HOANG_SA_RELATION = 2417005;

/**
 * Hoàng Sa and Trường Sa are part of Vietnam. Đặc khu Hoàng Sa belongs to
 * TP. Đà Nẵng. Đặc khu Trường Sa belongs to tỉnh Khánh Hòa. `parent_id` is
 * the Decision 19 code of that province. Each đặc khu is stored as its own
 * polygon. Parts of the parent whose centroid is at or east of `min_lon` are that đặc khu.
 */
export const ARCHIPELAGOS = [
  { id: "hoang-sa", name_vi: "Hoàng Sa", name_en: "Hoàng Sa", parent_id: "48", min_lon: 110.5 },
  { id: "truong-sa", name_vi: "Trường Sa", name_en: "Trường Sa", parent_id: "56", min_lon: 110.5 },
] as const;

const ARCHIPELAGO_BY_ID = new Map(ARCHIPELAGOS.map((entry) => [entry.id, entry]));

const province = (
  code: string,
  name_vi: string,
  name_en: string,
  old_provinces: readonly string[],
  source_dir: string,
  kind: "province" | "city" = "province",
  archipelago?: "Hoàng Sa" | "Trường Sa",
): ProvinceCatalogEntry => ({
  code,
  name_vi,
  name_en,
  full_name_vi: kind === "city" ? `Thành phố ${name_vi}` : `Tỉnh ${name_vi}`,
  full_name_en: kind === "city" ? `${name_en} City` : `${name_en} Province`,
  kind,
  old_provinces,
  source_dir,
  ...(archipelago ? { archipelago } : {}),
});

export const PROVINCE_CATALOG: readonly ProvinceCatalogEntry[] = [
  province("01", "Hà Nội", "Ha Noi", [], "01_ha_noi", "city"),
  province("04", "Cao Bằng", "Cao Bang", [], "04_cao_bang"),
  province("08", "Tuyên Quang", "Tuyen Quang", ["Hà Giang", "Tuyên Quang"], "08_tuyen_quang"),
  province("11", "Điện Biên", "Dien Bien", [], "11_dien_bien"),
  province("12", "Lai Châu", "Lai Chau", [], "12_lai_chau"),
  province("14", "Sơn La", "Son La", [], "14_son_la"),
  province("15", "Lào Cai", "Lao Cai", ["Yên Bái", "Lào Cai"], "15_lao_cai"),
  province("19", "Thái Nguyên", "Thai Nguyen", ["Bắc Kạn", "Thái Nguyên"], "19_thai_nguyen"),
  province("20", "Lạng Sơn", "Lang Son", [], "20_lang_son"),
  province("22", "Quảng Ninh", "Quang Ninh", [], "22_quang_ninh"),
  province("24", "Bắc Ninh", "Bac Ninh", ["Bắc Giang", "Bắc Ninh"], "24_bac_ninh"),
  province("25", "Phú Thọ", "Phu Tho", ["Vĩnh Phúc", "Hòa Bình", "Phú Thọ"], "25_phu_tho"),
  province("31", "Hải Phòng", "Hai Phong", ["Hải Phòng", "Hải Dương"], "31_hai_phong", "city"),
  province("33", "Hưng Yên", "Hung Yen", ["Thái Bình", "Hưng Yên"], "33_hung_yen"),
  province("37", "Ninh Bình", "Ninh Binh", ["Hà Nam", "Nam Định", "Ninh Bình"], "37_ninh_binh"),
  province("38", "Thanh Hóa", "Thanh Hoa", [], "38_thanh_hoa"),
  province("40", "Nghệ An", "Nghe An", [], "40_nghe_an"),
  province("42", "Hà Tĩnh", "Ha Tinh", [], "42_ha_tinh"),
  province("44", "Quảng Trị", "Quang Tri", ["Quảng Bình", "Quảng Trị"], "44_quang_tri"),
  province("46", "Huế", "Hue", [], "46_hue", "city"),
  province("48", "Đà Nẵng", "Da Nang", ["Đà Nẵng", "Quảng Nam"], "48_da_nang", "city"),
  province("51", "Quảng Ngãi", "Quang Ngai", ["Kon Tum", "Quảng Ngãi"], "51_quang_ngai"),
  province("52", "Gia Lai", "Gia Lai", ["Bình Định", "Gia Lai"], "52_gia_lai"),
  province("56", "Khánh Hòa", "Khanh Hoa", ["Ninh Thuận", "Khánh Hòa"], "56_khanh_hoa"),
  province("66", "Đắk Lắk", "Dak Lak", ["Phú Yên", "Đắk Lắk"], "66_dak_lak"),
  province("68", "Lâm Đồng", "Lam Dong", ["Đắk Nông", "Bình Thuận", "Lâm Đồng"], "68_lam_dong"),
  province("75", "Đồng Nai", "Dong Nai", ["Bình Phước", "Đồng Nai"], "75_dong_nai"),
  province("79", "Hồ Chí Minh", "Ho Chi Minh", ["Hồ Chí Minh", "Bà Rịa - Vũng Tàu", "Bình Dương"], "79_ho_chi_minh", "city"),
  province("80", "Tây Ninh", "Tay Ninh", ["Long An", "Tây Ninh"], "80_tay_ninh"),
  province("82", "Đồng Tháp", "Dong Thap", ["Tiền Giang", "Đồng Tháp"], "82_dong_thap"),
  province("86", "Vĩnh Long", "Vinh Long", ["Bến Tre", "Trà Vinh", "Vĩnh Long"], "86_vinh_long"),
  province("91", "An Giang", "An Giang", ["Kiên Giang", "An Giang"], "91_an_giang"),
  province("92", "Cần Thơ", "Can Tho", ["Cần Thơ", "Sóc Trăng", "Hậu Giang"], "92_can_tho", "city"),
  province("96", "Cà Mau", "Ca Mau", ["Bạc Liêu", "Cà Mau"], "96_ca_mau"),
];

const CATALOG_BY_CODE = new Map(PROVINCE_CATALOG.map((entry) => [entry.code, entry]));

export interface PreparedProvince {
  code: string;
  name_vi: string;
  name_en: string;
  full_name_vi: string;
  full_name_en: string;
  old_provinces: readonly string[];
  archipelago: "Hoàng Sa" | "Trường Sa" | null;
  parent_id: string | null;
  west: number;
  south: number;
  east: number;
  north: number;
  bboxArea: number;
  polygons: readonly (readonly (readonly [number, number][])[])[];
}

export interface ProvinceIndex {
  provinces: readonly PreparedProvince[];
}

type Position = [number, number];
type Ring = Position[];
type PolygonCoords = Ring[];

interface GeoJsonGeometry {
  type: string;
  coordinates: unknown;
}

interface GeoJsonFeature {
  properties?: Record<string, unknown>;
  geometry?: GeoJsonGeometry;
}

interface GeoJsonCollection {
  features?: GeoJsonFeature[];
}

export function provinceIndexFromGeoJson(geojson: unknown): ProvinceIndex {
  const features = (geojson as GeoJsonCollection).features;
  if (!features) throw new Error("province GeoJSON has no features");
  const provinces: PreparedProvince[] = [];
  const seen = new Set<string>();
  for (const feature of features) {
    const props = feature.properties ?? {};
    const code = String(props.code ?? props.id ?? "");
    const archipelago = ARCHIPELAGO_BY_ID.get(code as "hoang-sa" | "truong-sa");
    if (archipelago) {
      if (seen.has(code)) throw new Error(`duplicate province code ${code}`);
      seen.add(code);
      provinces.push(prepareFeature(code, archipelago.name_vi, archipelago.name_en, [], archipelago.name_vi, archipelago.parent_id, feature.geometry));
      continue;
    }
    const catalog = CATALOG_BY_CODE.get(code);
    if (!catalog) throw new Error(`unknown province code ${code}`);
    if (seen.has(code)) throw new Error(`duplicate province code ${code}`);
    seen.add(code);
    if (props.name_vi !== catalog.name_vi || props.name_en !== catalog.name_en) {
      throw new Error(`province ${code} names do not match the July 2025 catalog`);
    }
    const old = Array.isArray(props.old_provinces) ? props.old_provinces.map(String) : [];
    if (old.join("|") !== catalog.old_provinces.join("|")) {
      throw new Error(`province ${code} old_provinces do not match Resolution 202/2025/QH15`);
    }
    provinces.push(
      prepareFeature(
        code,
        catalog.name_vi,
        catalog.name_en,
        catalog.old_provinces,
        catalog.archipelago ?? null,
        null,
        feature.geometry,
        catalog.full_name_vi,
        catalog.full_name_en,
      ),
    );
  }
  for (const entry of PROVINCE_CATALOG) {
    if (!seen.has(entry.code)) throw new Error("province GeoJSON is missing a catalog code");
  }
  return { provinces };
}

function prepareFeature(
  code: string,
  name_vi: string,
  name_en: string,
  old_provinces: readonly string[],
  archipelago: "Hoàng Sa" | "Trường Sa" | null,
  parent_id: string | null,
  geometry: GeoJsonGeometry | undefined,
  full_name_vi = name_vi,
  full_name_en = name_en,
): PreparedProvince {
  const polygons = polygonsOf(geometry);
  let west = Infinity;
  let south = Infinity;
  let east = -Infinity;
  let north = -Infinity;
  for (const polygon of polygons) {
    for (const ring of polygon) {
      for (const [lon, lat] of ring) {
        if (lon < west) west = lon;
        if (lon > east) east = lon;
        if (lat < south) south = lat;
        if (lat > north) north = lat;
      }
    }
  }
  return {
    code,
    name_vi,
    name_en,
    full_name_vi,
    full_name_en,
    old_provinces,
    archipelago,
    parent_id,
    west,
    south,
    east,
    north,
    bboxArea: (east - west) * (north - south),
    polygons,
  };
}

/** Province code containing this point, or null in open water. Ties take the smaller bbox, then the lower code. */
export function provinceCodeAt(index: ProvinceIndex, lon: number, lat: number): string | null {
  let best: PreparedProvince | null = null;
  for (const province of index.provinces) {
    if (lon < province.west || lon > province.east || lat < province.south || lat > province.north) continue;
    if (!multiContains(lon, lat, province.polygons)) continue;
    if (
      !best ||
      province.bboxArea < best.bboxArea ||
      (province.bboxArea === best.bboxArea && province.code < best.code)
    ) {
      best = province;
    }
  }
  return best?.code ?? null;
}

/**
 * Writes `province` (Decision 19 code) onto each detection and each event.
 * An event takes the code shared by the most member detections. A tie uses
 * the province that contains the centroid when that code is one of the tied
 * codes, otherwise the lowest code. Open water stays null.
 */
export function assignProvinceCodes(
  detections: readonly Detection[],
  events: readonly FireEvent[],
  index: ProvinceIndex,
): void {
  for (const detection of detections) {
    detection.province = provinceCodeAt(index, detection.lon, detection.lat);
  }
  const byId = new Map(detections.map((detection) => [detection.id, detection]));
  for (const event of events) {
    const members = event.detection_ids
      .map((id) => byId.get(id))
      .filter((row): row is Detection => row != null);
    event.province = provinceForMembers(members, event.centroid, index);
  }
}

export interface ProvinceFireCount {
  code: string;
  name_vi: string;
  name_en: string;
  old_provinces: string[];
  detection_count: number;
  event_count: number;
}

const FOREST_CLASSES = new Set<number>(WORLDCOVER_FOREST_CLASSES);

/** Snapshot rule for `provinces_with_fires`. Counts are tree cover (10) and mangrove (95) only. */
export const PROVINCE_FIRE_COUNT_RULE =
  "A province qualifies when at least one detection has WorldCover class 10 (tree cover) or 95 (mangrove). Cropland, a null class, and every other class do not qualify.";

export const PROVINCE_FIRE_COUNTS_NOTE =
  "detection_count and event_count count only WorldCover tree cover (10) and mangrove (95). They are a snapshot of the CSVs in --input. as_of is the newest acquisition date in those files, not the time this script ran. They are not a live query of D1.";

/**
 * Provinces with at least one WorldCover tree-cover (10) or mangrove (95)
 * detection. `detection_count` counts those detections in the province.
 * `event_count` counts events assigned to the province that include at least
 * one such detection. Cropland, a null class, and every other class are omitted.
 */
export function provincesWithFires(
  index: ProvinceIndex,
  detections: readonly Detection[],
  events: readonly FireEvent[],
): ProvinceFireCount[] {
  const detectionCount = new Map<string, number>();
  const qualifyingIds = new Set<string>();
  for (const detection of detections) {
    if (detection.landcover_class == null || !FOREST_CLASSES.has(detection.landcover_class)) continue;
    if (!detection.province) continue;
    detectionCount.set(detection.province, (detectionCount.get(detection.province) ?? 0) + 1);
    qualifyingIds.add(detection.id);
  }
  const eventCount = new Map<string, number>();
  for (const event of events) {
    if (!event.province) continue;
    if (!event.detection_ids.some((id) => qualifyingIds.has(id))) continue;
    eventCount.set(event.province, (eventCount.get(event.province) ?? 0) + 1);
  }
  const rows: ProvinceFireCount[] = [];
  for (const province of index.provinces) {
    const count = detectionCount.get(province.code) ?? 0;
    if (count === 0) continue;
    rows.push({
      code: province.code,
      name_vi: province.name_vi,
      name_en: province.name_en,
      old_provinces: [...province.old_provinces],
      detection_count: count,
      event_count: eventCount.get(province.code) ?? 0,
    });
  }
  rows.sort((a, b) => a.code.localeCompare(b.code));
  return rows;
}

function provinceForMembers(
  members: readonly Detection[],
  centroid: { lat: number; lon: number },
  index: ProvinceIndex,
): string | null {
  const counts = new Map<string, number>();
  for (const member of members) {
    const code = member.province ?? null;
    if (!code) continue;
    counts.set(code, (counts.get(code) ?? 0) + 1);
  }
  if (counts.size === 0) return provinceCodeAt(index, centroid.lon, centroid.lat);
  let bestCount = 0;
  for (const count of counts.values()) if (count > bestCount) bestCount = count;
  const tied = [...counts.keys()].filter((code) => counts.get(code) === bestCount).sort();
  if (tied.length === 1) return tied[0];
  const atCentroid = provinceCodeAt(index, centroid.lon, centroid.lat);
  if (atCentroid && tied.includes(atCentroid)) return atCentroid;
  return tied[0] ?? null;
}

function polygonsOf(geometry: GeoJsonGeometry | undefined): PolygonCoords[] {
  if (!geometry) throw new Error("province feature has no geometry");
  if (geometry.type === "Polygon") return [asPolygon(geometry.coordinates)];
  if (geometry.type === "MultiPolygon") {
    if (!Array.isArray(geometry.coordinates)) throw new Error("MultiPolygon coordinates are not an array");
    return geometry.coordinates.map((polygon) => asPolygon(polygon));
  }
  throw new Error(`unsupported province geometry ${geometry.type}`);
}

function asPolygon(value: unknown): PolygonCoords {
  if (!Array.isArray(value) || value.length === 0) throw new Error("polygon has no rings");
  return value.map((ring) => {
    if (!Array.isArray(ring)) throw new Error("ring is not an array");
    const positions: Ring = [];
    for (const point of ring) {
      if (!Array.isArray(point) || point.length < 2) throw new Error("position is not a coordinate pair");
      const lon = Number(point[0]);
      const lat = Number(point[1]);
      if (!Number.isFinite(lon) || !Number.isFinite(lat)) throw new Error("position is not finite");
      positions.push([lon, lat]);
    }
    return positions;
  });
}

function multiContains(lon: number, lat: number, polygons: PreparedProvince["polygons"]): boolean {
  for (const polygon of polygons) {
    const [outer, ...holes] = polygon;
    if (!outer || !pointInPolygon(lon, lat, outer)) continue;
    let inHole = false;
    for (const hole of holes) {
      if (pointInPolygon(lon, lat, hole)) {
        inHole = true;
        break;
      }
    }
    if (!inHole) return true;
  }
  return false;
}
