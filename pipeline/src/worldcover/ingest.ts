import { BUILT_UP_BUFFER_M, USER_AGENT } from "../config.ts";
import { withDeadline } from "../net/deadline.ts";
import type { Detection } from "../types.ts";
import { coordKey, nearestClassMetres, sampleImageClasses, type ClassImage } from "./cog.ts";
import { worldcoverHttpUrl, worldcoverPixel } from "./sample.ts";

export interface IngestLandcover {
  labeled: number;
  missed: number;
}

/**
 * Sample ESA WorldCover 2021 v200 for this cron's new rows and set
 * `landcover_class` before insert. A miss leaves the field unset so the
 * filter does not store not_forest for a class we never read. The COG is
 * read with HTTP ranges. A failed tile does not fail the FIRMS ingest.
 */
export async function labelIngestLandcover(
  detections: Detection[],
  fetchImpl: typeof fetch,
): Promise<IngestLandcover> {
  const byTile = new Map<string, Detection[]>();
  for (const detection of detections) {
    const tile = worldcoverPixel(detection.lat, detection.lon).tile.id;
    const list = byTile.get(tile);
    if (list) list.push(detection);
    else byTile.set(tile, [detection]);
  }
  const classes = new Map<string, number | null>();
  const near = new Set<string>();
  for (const [tile, points] of byTile) {
    try {
      const image = await openWorldcoverTile(worldcoverHttpUrl(tile), fetchImpl);
      const sampled = await sampleImageClasses(image, points);
      for (const [key, value] of sampled) classes.set(key, value);
      const urban = await nearestClassMetres(image, points, 50, BUILT_UP_BUFFER_M);
      for (const [key, metres] of urban) {
        if (metres != null) near.add(key);
      }
    } catch {
      for (const point of points) classes.set(coordKey(point.lat, point.lon), null);
    }
  }
  let labeled = 0;
  let missed = 0;
  for (const detection of detections) {
    const value = classes.get(coordKey(detection.lat, detection.lon));
    if (value == null) {
      missed++;
      continue;
    }
    detection.landcover_class = value;
    labeled++;
  }
  for (const detection of detections) {
    if (near.has(coordKey(detection.lat, detection.lon))) detection.near_built_up = true;
  }
  return { labeled, missed };
}

async function openWorldcoverTile(url: string, fetchImpl: typeof fetch): Promise<ClassImage> {
  const tiff = await openRemoteTiff<ClassImage>(url, fetchImpl);
  return tiff.getImage();
}

/** A COG read with HTTP ranges through `fetchImpl`. Overviews are images 1..n. */
export async function openRemoteTiff<Image>(
  url: string,
  fetchImpl: typeof fetch,
): Promise<{ getImage: (index?: number) => Promise<Image>; getImageCount: () => Promise<number> }> {
  const geotiff = (await import("geotiff")) as unknown as {
    fromCustomClient: (
      client: WorldcoverClient,
      options?: object,
    ) => Promise<{ getImage: (index?: number) => Promise<Image>; getImageCount: () => Promise<number> }>;
  };
  return geotiff.fromCustomClient(new WorldcoverClient(url, fetchImpl));
}

/** geotiff's client shape. Requests stay on the URL passed in. */
export class WorldcoverClient {
  constructor(
    readonly url: string,
    private readonly fetchImpl: typeof fetch,
  ) {}

  async request(options?: { headers?: HeadersInit; signal?: AbortSignal }): Promise<{
    status: number;
    ok: boolean;
    getHeader: (name: string) => string | null;
    getData: () => Promise<ArrayBuffer>;
  }> {
    const headers = new Headers(options?.headers);
    if (!headers.has("user-agent")) headers.set("user-agent", USER_AGENT);
    // Called as a method, the Workers runtime's fetch throws "Illegal invocation".
    const fetchImpl = this.fetchImpl;
    const { response, data } = await withDeadline(async (signal) => {
      const response = await fetchImpl(this.url, { headers, signal });
      if (!response.ok || (headers.has("range") && response.status !== 206)) {
        await response.body?.cancel();
        throw new Error(`WorldCover range request failed: HTTP ${response.status}`);
      }
      const data = await response.arrayBuffer();
      return { response, data };
    }, 20_000, options?.signal);
    return {
      status: response.status,
      get ok() {
        return response.ok;
      },
      getHeader: (name: string) => response.headers.get(name),
      getData: async () => data,
    };
  }
}
