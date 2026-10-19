import { describe, expect, it } from "vitest";
import { handleRequest } from "../src/api/http.ts";
import { EMPTY_FRESHNESS, type FireRead } from "../src/store/read.ts";
import { TILE_HIT_CACHE, TILE_MISS_CACHE, type TileBucket, type StoredTile } from "../src/tiles/route.ts";

const emptyRead: FireRead = {
  async queryFires() {
    return [];
  },
  async queryProvinceFires() {
    return [];
  },
  async countFires() {
    return 0;
  },
  async heat() {
    return [];
  },
  async counts() {
    return [];
  },
  async lastUpdated() {
    return null;
  },
  async provincesSince() {
    return [];
  },
  async lastRuns() {
    return [];
  },
  async freshness() {
    return EMPTY_FRESHNESS;
  },
};

class MemoryTiles implements TileBucket {
  gets: string[] = [];
  constructor(private readonly objects: Map<string, StoredTile>) {}

  async get(key: string): Promise<StoredTile | null> {
    this.gets.push(key);
    return this.objects.get(key) ?? null;
  }
}

describe("map tiles", () => {
  it("serves a sentinel jpeg from tiles/sentinel and a terrain png from tiles/terrain", async () => {
    const tiles = new MemoryTiles(
      new Map([
        ["tiles/sentinel/3/6/4.jpg", { body: new Uint8Array([0xff, 0xd8, 0xff]), httpMetadata: { contentType: "image/jpeg" } }],
        ["tiles/terrain/0/0/0", { body: new Uint8Array([137, 80, 78, 71]) }],
      ]),
    );
    const jpeg = await handleRequest(new Request("https://firetrace.orangecloud.vn/tiles/sentinel/3/6/4.jpg"), {
      api: emptyRead,
      tiles,
    });
    expect(jpeg.status).toBe(200);
    expect(jpeg.headers.get("Content-Type")).toBe("image/jpeg");
    expect(jpeg.headers.get("Cache-Control")).toBe(TILE_HIT_CACHE);
    expect(new Uint8Array(await jpeg.arrayBuffer())).toEqual(new Uint8Array([0xff, 0xd8, 0xff]));

    const dem = await handleRequest(new Request("https://firetrace.orangecloud.vn/tiles/terrain/0/0/0"), {
      api: emptyRead,
      tiles,
    });
    expect(dem.status).toBe(200);
    expect(dem.headers.get("Content-Type")).toBe("image/png");
    expect(tiles.gets).toEqual(["tiles/sentinel/3/6/4.jpg", "tiles/terrain/0/0/0"]);
  });

  it("returns an empty 404 for a missing tile and does not look up an illegal z", async () => {
    const tiles = new MemoryTiles(new Map());
    const missing = await handleRequest(new Request("https://firetrace.orangecloud.vn/tiles/terrain/3/6/4.png"), {
      api: emptyRead,
      tiles,
    });
    expect(missing.status).toBe(404);
    expect(await missing.text()).toBe("");
    expect(missing.headers.get("content-type")).toBeNull();
    expect(missing.headers.get("Cache-Control")).toBe(TILE_MISS_CACHE);
    const illegal = await handleRequest(new Request("https://firetrace.orangecloud.vn/tiles/sentinel/99/0/0"), {
      api: emptyRead,
      tiles,
    });
    expect(illegal.status).toBe(404);
    expect(tiles.gets).toEqual(["tiles/terrain/3/6/4.png"]);
  });
});
