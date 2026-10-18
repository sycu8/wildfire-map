import firesText from "../../boundaries/provinces_with_fires.geojson";
import provincesText from "../../boundaries/vietnam_provinces_34.geojson";

const FILES: Record<string, string> = {
  "/data/provinces.geojson": provincesText,
  "/data/provinces_with_fires.geojson": firesText,
};

export function isBoundaryPath(pathname: string): boolean {
  return Object.prototype.hasOwnProperty.call(FILES, pathname);
}

/** Public ODbL offer. No approval gate. */
export function boundaryFileResponse(pathname: string): Response {
  const body = FILES[pathname];
  if (body == null) return new Response(null, { status: 404 });
  return new Response(body, {
    status: 200,
    headers: {
      "content-type": "application/geo+json; charset=utf-8",
      "Cache-Control": "public, max-age=86400",
    },
  });
}
