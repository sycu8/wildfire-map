/**
 * Snapshot the deep-dive API for the demo fires, for web e2e tests and screenshots.
 *
 *   python3 scripts/gfs_point_sample.py /tmp/gfs.json 19.09,104.71 22.335,103.80
 *   SPREAD_JSON=/tmp/gfs.json npx tsx scripts/deepdive-fixture.ts [outDir]
 *
 * Weather is NOAA GFS for the demo coordinates: SPREAD_JSON from the GRIB-filter helper, or
 * else the spread cron's own fetch. Then it uses the bundled OSM tiles in
 * web/public/osm/v1, and range reads of the Copernicus DEM and WorldCover COGs. The fires,
 * points, and articles are the fixtures in src/deepdive/fixtures.ts (labelled demo).
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { buildDeepDive, sceneBox, usablePoints } from "../src/deepdive/build.ts";
import { DEMO_VERIFIED_FIRE_IDS, fixtureFire } from "../src/deepdive/fixtures.ts";
import { parseOsmTile, type OsmTiles } from "../src/deepdive/osm.ts";
import { sceneGrids, type GridImage } from "../src/deepdive/scene.ts";
import { runSpreadRefresh } from "../src/jobs/spread.ts";
import type { ObjectStore } from "../src/store/types.ts";
import { readSpreadCache, spreadCacheKey } from "../src/weather/spread-cache.ts";
import { openRemoteTiff } from "../src/worldcover/ingest.ts";

const out = path.resolve(process.argv[2] ?? "../web/tests/fixtures/deepdive");
const osmDir = path.resolve("../web/public/osm/v1");
const now = new Date();

const memory = new Map<string, unknown>();
const objects = {
  async getJson(key: string) {
    return memory.get(key) ?? null;
  },
  async putJson(key: string, value: unknown) {
    memory.set(key, value);
  },
} as unknown as ObjectStore;

const osm: OsmTiles = {
  async tile(key) {
    try {
      return parseOsmTile(JSON.parse(await readFile(path.join(osmDir, `${key}.json`), "utf8")));
    } catch {
      return null;
    }
  },
};

const fires = DEMO_VERIFIED_FIRE_IDS.map((id) => fixtureFire(id, now)).filter((fire) => fire != null);
const spreadJson = process.env.SPREAD_JSON;
if (spreadJson) {
  memory.set(spreadCacheKey(), JSON.parse(await readFile(spreadJson, "utf8")));
} else {
  console.log("gfs", await runSpreadRefresh({ objects, fetch, now, points: fires.flatMap((fire) => fire.points) }));
}
const spread = await readSpreadCache(objects, now);

await mkdir(out, { recursive: true });
for (const fire of fires) {
  const body = await buildDeepDive(fire, { now, spread, noon: null, osm });
  await writeFile(path.join(out, `${fire.id}.json`), `${JSON.stringify(body, null, 1)}\n`);
  const { bbox } = sceneBox(usablePoints(fire.points));
  const started = performance.now();
  const grids = await sceneGrids(fire.id, bbox, (url) => openRemoteTiff<GridImage>(url, fetch), (what, error) => console.warn(what, error));
  console.log(fire.id, "scene", Math.round(performance.now() - started), "ms", "dem", grids.dem?.min, grids.dem?.max, "cover", grids.landcover?.classes);
  await writeFile(path.join(out, `${fire.id}.scene.json`), `${JSON.stringify(grids)}\n`);
  console.log(fire.id, body?.severity.state, body?.summary_vi);
}
