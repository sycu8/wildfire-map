import { r2Keys } from "../export/keys.ts";

/** One year. Tile bytes are content-addressed by their path. */
export const TILE_HIT_CACHE = "public, max-age=31536000, immutable";

/** Short, so a tile uploaded later replaces the miss. */
export const TILE_MISS_CACHE = "public, max-age=60";

const TILE_PATH = /^\/tiles\/(sentinel|terrain)\/(\d+)\/(\d+)\/(\d+)(\.(?:jpe?g|png|webp))?$/;

export interface StoredTile {
  body?: ReadableStream | ArrayBuffer | Uint8Array | null;
  httpMetadata?: { contentType?: string };
}

export interface TileBucket {
  get(key: string): Promise<StoredTile | null>;
}

export function isTilePath(pathname: string): boolean {
  return pathname === "/tiles" || pathname.startsWith("/tiles/");
}

export function tileObjectKey(pathname: string): { key: string; contentType: string } | null {
  const match = TILE_PATH.exec(pathname);
  if (!match) return null;
  const kind = match[1] as "sentinel" | "terrain";
  const z = Number(match[2]);
  const x = Number(match[3]);
  const y = Number(match[4]);
  const extension = match[5] ?? "";
  if (!Number.isInteger(z) || z < 0 || z > 22) return null;
  const span = 2 ** z;
  if (x < 0 || y < 0 || x >= span || y >= span) return null;
  const key = kind === "sentinel" ? r2Keys.servedSentinelTile(z, x, y, extension) : r2Keys.servedTerrainTile(z, x, y, extension);
  return { key, contentType: contentTypeFor(kind, extension) };
}

export async function tileResponse(request: Request, bucket: TileBucket | null): Promise<Response> {
  const url = new URL(request.url);
  const parsed = tileObjectKey(url.pathname);
  if (!parsed || !bucket) return tileMiss();
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response(null, {
      status: 405,
      headers: { Allow: "GET, HEAD, OPTIONS", "Cache-Control": "no-store" },
    });
  }
  const object = await bucket.get(parsed.key);
  if (!object?.body) return tileMiss();
  const headers = new Headers();
  headers.set("Cache-Control", TILE_HIT_CACHE);
  headers.set("Content-Type", object.httpMetadata?.contentType || parsed.contentType);
  const body = request.method === "HEAD" ? null : object.body;
  return new Response(body, { status: 200, headers });
}

export function tileMiss(): Response {
  return new Response(null, {
    status: 404,
    headers: { "Cache-Control": TILE_MISS_CACHE, "X-Content-Type-Options": "nosniff" },
  });
}

function contentTypeFor(kind: "sentinel" | "terrain", extension: string): string {
  if (extension === ".png") return "image/png";
  if (extension === ".webp") return "image/webp";
  if (extension === ".jpg" || extension === ".jpeg") return "image/jpeg";
  return kind === "terrain" ? "image/png" : "image/jpeg";
}
