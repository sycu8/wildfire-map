/** Canonical public origin. The previous hostname redirects here at the zone. */
export const CANONICAL_ORIGIN = "https://firetrace.orangecloud.vn";

/** Social card at the site root. Drawn for FireTrace, not a basemap tile. */
export const OG_IMAGE_URL = `${CANONICAL_ORIGIN}/og.png`;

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
