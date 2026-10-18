import { execFile } from "node:child_process";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { provinceIndexFromGeoJson } from "../src/admin/provinces.ts";
import { streamBackfill } from "../src/backfill/stream.ts";
import {
  REMOTE_BACKFILL_INGESTED_AT,
  coverageSql,
  ledgerGeneration,
  ledgerMode,
  pendingChunks,
  progressSql,
  rowsFromWranglerJson,
  type SqlChunk,
} from "../src/backfill/remote.ts";
import { importLockSql } from "../src/backfill/import-lock.ts";
import { isRemoteD1Execute, withWranglerRetry } from "../src/backfill/wrangler-retry.ts";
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

const provinces = provinceIndexFromGeoJson(JSON.parse(await readFile("boundaries/vietnam_provinces_34.geojson", "utf8")));
const built = streamBackfill({
  files: names.map((name) => ({ name, path: join(inputDir, name) })),
  outDir,
  provinces,
  includeNoaa,
  ingestedAt: REMOTE_BACKFILL_INGESTED_AT,
});
log("info", "backfill_wrote", {
  out: outDir,
  detections: built.summary.detections,
  events: built.summary.events,
  tiles: built.tiles,
  peak_rss_bytes: built.peakRssBytes,
  peak_loaded_detections: built.peakLoadedDetections,
});

if (!remote) {
  log("info", "backfill_remote_skipped", { reason: "pass --remote to load D1" });
  process.exit(0);
}

const chunks: SqlChunk[] = built.chunks.map((chunk) => ({ path: chunk.path, sha256: chunk.sha256 }));
const mode = ledgerMode(includeNoaa);
const generation = ledgerGeneration(mode, chunks);
const lockStarted = new Date().toISOString();
let lockHeld = false;
try {
  await runSql(importLockSql({ owner: "backfill", status: "running", startedAt: lockStarted, finishedAt: lockStarted }));
  lockHeld = true;
  const listed = await wrangler([
    "d1",
    "execute",
    "vn_wildfire",
    "--remote",
    "--json",
    "--command",
    "SELECT source, detail, status FROM pipeline_runs WHERE job = 'backfill' AND status = 'ok'",
  ]);
  const pending = pendingChunks(chunks, generation, rowsFromWranglerJson(listed), mode);
  const started = new Date().toISOString();
  for (const chunk of pending) {
    const chunkStart = new Date().toISOString();
    try {
      await wrangler(["d1", "execute", "vn_wildfire", "--remote", `--file=${join(outDir, chunk.path)}`]);
      await runSql(progressSql(chunk, generation, chunkStart, new Date().toISOString(), "ok", mode));
      log("info", "backfill_chunk_ok", { path: chunk.path });
    } catch (error) {
      await runSql(progressSql(chunk, generation, chunkStart, new Date().toISOString(), "failed", mode)).catch(() => undefined);
      log("error", "backfill_chunk_failed", {
        path: chunk.path,
        message: error instanceof Error ? error.message : "execute failed",
      });
      throw error;
    }
  }

  const from = built.from || "2021-01-01";
  const to = built.to || now.toISOString().slice(0, 10);
  await runSql(coverageSql(from, to, generation, started, new Date().toISOString(), catchup.missing, mode));
  await runSql(importLockSql({ owner: "backfill", status: "ok", startedAt: lockStarted, finishedAt: new Date().toISOString() }));
  lockHeld = false;
  log("info", "backfill_remote_done", {
    chunks: pending.length,
    skipped: chunks.length - pending.length,
    from,
    to,
    detections: built.summary.detections,
    events: built.summary.events,
  });
} catch (error) {
  if (lockHeld) {
    await runSql(
      importLockSql({ owner: "backfill", status: "failed", startedAt: lockStarted, finishedAt: new Date().toISOString() }),
    ).catch(() => undefined);
  }
  if (error instanceof Error) log("error", "backfill_remote_failed", { message: error.message });
  process.exit(1);
}

async function wrangler(args: string[]): Promise<string> {
  return withWranglerRetry(
    async () => {
      const { stdout, stderr } = await exec("npx", ["wrangler", ...args], {
        maxBuffer: 64 * 1024 * 1024,
      });
      return `${stdout}\n${stderr}`;
    },
    {
      retry: isRemoteD1Execute(args),
      onRetry: ({ attempt, delayMs }) => {
        const file = args.find((arg) => arg.startsWith("--file="));
        log("warn", "wrangler_retry", { attempt, delay_ms: delayMs, file: file ?? "d1-execute" });
      },
    },
  );
}

async function runSql(sql: string): Promise<void> {
  const path = join(outDir, "sql/_progress.sql");
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, sql);
  await wrangler(["d1", "execute", "vn_wildfire", "--remote", `--file=${path}`]);
}
