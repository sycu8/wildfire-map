import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { provinceIndexFromGeoJson } from "../src/admin/provinces.ts";
import { buildBackfill } from "../src/backfill.ts";
import {
  REMOTE_BACKFILL_INGESTED_AT,
  coverageSql,
  pendingChunks,
  progressSql,
  rowsFromWranglerJson,
  type SqlChunk,
} from "../src/backfill/remote.ts";
import { USER_AGENT } from "../src/config.ts";
import { ARCHIVE_DATASETS } from "../src/firms/catalog.ts";
import { downloadNoaaArchive } from "../src/firms/archive.ts";
import { COUNTRY_CSV_LAST_YEAR, countryArchiveYears, downloadAreaCatchup, type AreaCache } from "../src/firms/catchup.ts";
import { log } from "../src/log.ts";

const exec = promisify(execFile);
const remote = process.argv.includes("--remote");
const includeNoaa = process.argv.includes("--include-noaa");
const inputDir = "data/firms";
const cacheDir = "data/firms-area";
const outDir = "out";
const now = new Date();

const { years, skipped } = countryArchiveYears(now);
for (const year of skipped) {
  log("warn", "country_csv_skipped", {
    year,
    reason: "country CSV returns 404; area API covers this year",
  });
}

await mkdir(inputDir, { recursive: true });
for (const year of years) {
  for (const dataset of ARCHIVE_DATASETS) {
    if (!dataset.countryUrl) continue;
    const response = await fetch(dataset.countryUrl(year), { headers: { "user-agent": USER_AGENT } });
    if (!response.ok) {
      log("warn", "archive_download_failed", { source: dataset.id, year, status: response.status });
      continue;
    }
    await writeFile(join(inputDir, dataset.filename(year)), Buffer.from(await response.arrayBuffer()));
    log("info", "archive_downloaded", { source: dataset.id, year });
  }
}

if (includeNoaa) {
  const noaa = await downloadNoaaArchive({
    token: process.env.EARTHDATA_TOKEN,
    yearFrom: years[0] ?? COUNTRY_CSV_LAST_YEAR,
    yearTo: COUNTRY_CSV_LAST_YEAR,
    fetch,
  });
  for (const file of noaa.saved) {
    await writeFile(join(inputDir, file.filename), file.body);
  }
} else {
  log("info", "noaa_backfill_disabled", { reason: "pass --include-noaa to load NOAA-20 and NOAA-21" });
}

const cache: AreaCache = {
  async read(source, date) {
    return readFile(join(cacheDir, source, `${date}.csv`), "utf8").catch(() => null);
  },
  async write(source, date, body) {
    const path = join(cacheDir, source, `${date}.csv`);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, body);
  },
};

const catchup = await downloadAreaCatchup({
  mapKey: process.env.FIRMS_MAP_KEY,
  now,
  fetch,
  cache,
  includeNoaa,
});
for (const file of catchup.files) {
  if (!file.text) continue;
  await writeFile(join(inputDir, file.name), file.text);
}

const names = (await readdir(inputDir).catch(() => [] as string[])).filter((name) => name.toLowerCase().endsWith(".csv"));
if (names.length === 0) {
  log("error", "backfill_no_input", { input: inputDir });
  process.exit(1);
}

const inputs = await Promise.all(
  names.map(async (name) => ({ name, text: await readFile(join(inputDir, name), "utf8") })),
);
const provinces = provinceIndexFromGeoJson(JSON.parse(await readFile("boundaries/vietnam_provinces_34.geojson", "utf8")));
const built = buildBackfill(inputs, {
  provinces,
  includeNoaa,
  ingestedAt: REMOTE_BACKFILL_INGESTED_AT,
});
for (const file of built.files) {
  const path = join(outDir, file.relativePath);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, file.contents);
}
log("info", "backfill_wrote", {
  out: outDir,
  detections: built.summary.detections,
  events: built.summary.events,
});

if (!remote) {
  log("info", "backfill_remote_skipped", { reason: "pass --remote to load D1" });
  process.exit(0);
}

const order = built.files.find((file) => file.relativePath === "sql/order.txt");
const paths = (order?.contents ?? "")
  .split("\n")
  .map((line) => line.trim())
  .filter((line) => line.endsWith(".sql"));
const chunks: SqlChunk[] = paths.map((path) => {
  const file = built.files.find((item) => item.relativePath === path);
  if (!file) throw new Error(`missing SQL chunk ${path}`);
  return { path, sha256: createHash("sha256").update(file.contents).digest("hex") };
});
const generation = createHash("sha256")
  .update(chunks.map((chunk) => `${chunk.path}:${chunk.sha256}`).join("\n"))
  .digest("hex");

const listed = await wrangler([
  "d1",
  "execute",
  "vn_wildfire",
  "--remote",
  "--json",
  "--command",
  "SELECT source, detail, status FROM pipeline_runs WHERE job = 'backfill' AND status = 'ok'",
]);
const pending = pendingChunks(chunks, generation, rowsFromWranglerJson(listed));
const started = new Date().toISOString();
for (const chunk of pending) {
  const chunkStart = new Date().toISOString();
  try {
    await wrangler(["d1", "execute", "vn_wildfire", "--remote", `--file=${join(outDir, chunk.path)}`]);
    await runSql(progressSql(chunk, generation, chunkStart, new Date().toISOString(), "ok"));
    log("info", "backfill_chunk_ok", { path: chunk.path });
  } catch (error) {
    await runSql(progressSql(chunk, generation, chunkStart, new Date().toISOString(), "failed")).catch(() => undefined);
    log("error", "backfill_chunk_failed", {
      path: chunk.path,
      message: error instanceof Error ? error.message : "execute failed",
    });
    process.exit(1);
  }
}

const stamps = built.detections.map((row) => row.acq_datetime_utc).sort();
const from = stamps[0]?.slice(0, 10) ?? "2021-01-01";
const to = stamps[stamps.length - 1]?.slice(0, 10) ?? now.toISOString().slice(0, 10);
await runSql(coverageSql(from, to, generation, started, new Date().toISOString(), catchup.missing));
log("info", "backfill_remote_done", {
  chunks: pending.length,
  skipped: chunks.length - pending.length,
  from,
  to,
  detections: built.summary.detections,
  events: built.summary.events,
});

async function wrangler(args: string[]): Promise<string> {
  const { stdout, stderr } = await exec("npx", ["wrangler", ...args], {
    maxBuffer: 64 * 1024 * 1024,
  });
  return `${stdout}\n${stderr}`;
}

async function runSql(sql: string): Promise<void> {
  const path = join(outDir, "sql/_progress.sql");
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, sql);
  await wrangler(["d1", "execute", "vn_wildfire", "--remote", `--file=${path}`]);
}
