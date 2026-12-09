/** Canonical public origin. The previous hostname redirects here at the zone. */
export const CANONICAL_ORIGIN = "https://firetrace.orangecloud.vn";

/** Hostname that may be indexed. workers.dev, preview, and the old hostname are not. */
export const CANONICAL_HOST = "firetrace.orangecloud.vn";

/** Publisher and author on every public JSON-LD graph. Defined on the hub. */
export const PERSON_ID = "https://orangecloud.vn/#person";

/** Project identity, shared by public pages. */
export const SITE_FOOTER = [
  { href: "https://orangecloud.vn/", label: "Orange Cloud" },
  { href: "https://www.linkedin.com/in/sycule/", label: "Lê Sỹ Cường" },
] as const;

/** Short answer shown as plain text and repeated in FAQPage JSON-LD. */
export const PLAIN_Q_VI = "Điểm nhiệt có phải đám cháy đã xác nhận không?";
export const PLAIN_Q_EN = "Is a hotspot a confirmed fire?";
export const PLAIN_A_VI =
  "Không. Điểm nhiệt là chỗ vệ tinh thấy nhiệt, chưa phải đám cháy đã có người kiểm tra.";
export const PLAIN_A_EN = "No. A hotspot is a place a satellite saw heat, not a fire someone has checked.";

export function isCanonicalHost(hostname: string): boolean {
  return hostname === CANONICAL_HOST;
}

/** Social cards drawn for FireTrace, one file per page type. Not a basemap tile. */
export type OgCard = "home" | "province" | "article";

export const PROJECT_CARD_PATH = "/og/firetrace-forest.png";
export const PROJECT_CARD_ALT = "FireTrace — Vì những cánh rừng Việt Nam. Minh họa núi, rừng thông và mặt trời từ trang Giới thiệu.";

export function ogImageUrl(card: OgCard): string {
  return canonicalUrl(card === "home" ? PROJECT_CARD_PATH : `/og/${card}.png`);
}

export function ogCardForPath(path: string): OgCard {
  if (path.startsWith("/tinh/")) return "province";
  if (path.startsWith("/bai-viet/")) return "article";
  return "home";
}

export const SITE_NAME = "FireTrace";

/** Keep this sentence intact on every public HTML page. */
export const DISCLAIMER = "Điểm nhiệt không phải đám cháy đã xác nhận / A hotspot is not a confirmed fire";

export const FIRMS_LICENSE_URL =
  "https://www.earthdata.nasa.gov/engage/open-data-services-software-policies/data-use-guidance";

export const FIRMS_DATASET_URL = "https://www.earthdata.nasa.gov/data/tools/firms";

export function canonicalUrl(path: string): string {
  if (path === "/") return `${CANONICAL_ORIGIN}/`;
  return `${CANONICAL_ORIGIN}${path}`;
}

export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
