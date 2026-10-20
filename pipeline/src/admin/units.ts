/**
 * Plain names for the post-July 2025 commune and the old district, when one was stored.
 * The stored Vietnamese name keeps the official prefix (Xã, Phường, Đặc khu, Huyện, Thị xã, Thị trấn, Thành phố).
 */

export type CommuneKind = "xa" | "phuong" | "dac_khu";
export type DistrictKind = "huyen" | "thi_xa" | "thi_tran" | "thanh_pho";

const COMMUNE_EN: Record<CommuneKind, string> = {
  xa: "commune",
  phuong: "ward",
  dac_khu: "special zone",
};

const DISTRICT_EN: Record<DistrictKind, string> = {
  huyen: "district",
  thi_xa: "town",
  thi_tran: "township",
  thanh_pho: "city",
};

const VI_PREFIX: Record<string, string> = {
  "Xã ": "xã ",
  "Phường ": "phường ",
  "Đặc khu ": "đặc khu ",
  "Huyện ": "huyện ",
  "Thị xã ": "thị xã ",
  "Thị trấn ": "thị trấn ",
  "Thành phố ": "thành phố ",
};

/** Lowercase the admin prefix. The proper name stays as stored. */
export function plainVi(name: string | null | undefined): string | null {
  if (!name) return null;
  for (const [prefix, plain] of Object.entries(VI_PREFIX)) {
    if (name.startsWith(prefix)) return `${plain}${name.slice(prefix.length)}`;
  }
  return name;
}

export function communeEnglish(nameVi: string, nameEn: string | null | undefined, kind: CommuneKind): string {
  return withKind(nameVi, nameEn, COMMUNE_EN[kind]);
}

export function districtEnglish(nameVi: string, nameEn: string | null | undefined, kind: DistrictKind): string {
  return withKind(nameVi, nameEn, DISTRICT_EN[kind]);
}

function withKind(nameVi: string, nameEn: string | null | undefined, kindWord: string): string {
  const proper = stripPrefix(nameVi);
  if (nameEn && nameEn.trim()) {
    const low = nameEn.toLowerCase();
    if (/(commune|ward|special|district|town|township|city)\b/.test(low)) return nameEn.trim();
    return `${nameEn.trim()} ${kindWord}`;
  }
  return `${proper} ${kindWord}`;
}

function stripPrefix(name: string): string {
  for (const prefix of Object.keys(VI_PREFIX)) {
    if (name.startsWith(prefix)) return name.slice(prefix.length);
  }
  return name;
}

/**
 * A phường, or an old thành phố, thị xã, or thị trấn, is an urban unit.
 * A tỉnh-level thành phố is not a district kind, so it does not match.
 * Xã and đặc khu are not urban units.
 */
export function isUrbanAdminUnit(communeKind: string | null | undefined, districtKind: string | null | undefined): boolean {
  if (communeKind === "phuong") return true;
  return districtKind === "thanh_pho" || districtKind === "thi_xa" || districtKind === "thi_tran";
}

/** Kept only when the pixel is tree or mangrove and a news match already verified the cluster. */
export function urbanUnitKept(landcoverClass: number | null | undefined, newsVerified: boolean): boolean {
  return newsVerified && (landcoverClass === 10 || landcoverClass === 95);
}
