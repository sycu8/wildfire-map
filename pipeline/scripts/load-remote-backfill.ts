import { execFile } from "node:child_process";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import os from "node:os";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { provinceIndexFromGeoJson } from "../src/admin/provinces.ts";
import {
  acquireImportLock,
  lockDetail,
  manualRunOwner,
  onProcessSignal,
  otherActiveBackfillCount,
  releaseLockSql,
  wranglerD1ExecuteArgs,
} from "../src/backfill/import-lock.ts";
import {
  REMOTE_BACKFILL_INGESTED_AT,
  coverageSql,
  ledgerGeneration,
  ledgerMode,
  pendingChunks,
  progressSql,
  rowsFromWranglerJson,
  wranglerResultRows,
  type SqlChunk,
} from "../src/backfill/remote.ts";
import { streamBackfill } from "../src/backfill/stream.ts";
import { isRemoteD1Execute, withWranglerRetry, wranglerFailureText } from "../src/backfill/wrangler-retry.ts";
import {
  SWAP_COUNT_PATH,
  SWAP_RENAME_PATH,
  decideSwapRename,
  parseSwapExpect,
  swapAlreadyRenamed,
  swapCountQuery,
  swapRestoreStatements,
  swapTableQuery,
  type SwapCounts,
} from "../src/export/event-swap.ts";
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
const runId = process.env.GITHUB_RUN_ID;
const detail = runId
  ? lockDetail("backfill", runId)
  : manualRunOwner({ user: os.userInfo().username, host: os.hostname(), pid: process.pid, nowMs: Date.now() });
let releaseOnExit = false;
let released = false;
let exitCode = 0;

async function releaseHeld(status: "ok" | "failed"): Promise<void> {
  if (released || !releaseOnExit) return;
  released = true;
  await withWranglerRetry(() => execLockSql(releaseLockSql(detail, status, new Date().toISOString())), { retry: true });
  log("info", "import_lock_release", { status, owner: detail });
}

onProcessSignal(() => releaseHeld("failed"));

try {
  if (remote) {
    const count = await otherActiveBackfillCount({
      repo: process.env.GITHUB_REPOSITORY || "sycu8/wildfire-map",
      token: process.env.GITHUB_TOKEN || process.env.GH_TOKEN || null,
      ownRunId: process.env.GITHUB_RUN_ID ?? null,
      ghApi,
    });
    if (count == null) {
      log("warn", "backfill_status_unknown", {
        message:
          "GitHub Backfill status could not be read. A free lock can still be taken. A stale lock will not be taken over.",
      });
    }
    const outcome = await acquireImportLock({
      execSql: execLockSql,
      detail,
      nowMs: Date.now(),
      otherActiveBackfillRuns: count,
    });
    releaseOnExit = outcome === "acquired";
    log("info", "import_lock_acquire", { outcome, detail });
  }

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
    exitCode = 1;
  } else {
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
    } else {
      await loadChunks(built.chunks.map((chunk) => ({ path: chunk.path, sha256: chunk.sha256 })), built, catchup.missing);
    }
  }
} catch (error) {
  exitCode = 1;
  if (error instanceof Error) log("error", "backfill_remote_failed", { message: error.message });
} finally {
  try {
    await releaseHeld(exitCode === 0 ? "ok" : "failed");
  } catch (error) {
    exitCode = 1;
    log("error", "import_lock_release_failed", {
      message: error instanceof Error ? error.message : "could not release the D1 import lock",
    });
  }
}

if (exitCode !== 0) process.exit(exitCode);

async function loadChunks(
  chunks: SqlChunk[],
  built: { from: string; to: string; summary: { detections: number; events: number } },
  missing: readonly { source: string; date: string; day_range: number }[],
): Promise<void> {
  const mode = ledgerMode(includeNoaa);
  const generation = ledgerGeneration(mode, chunks);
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
  if (pending.length > 0) await restoreHalfFinishedRename();
  const started = new Date().toISOString();
  for (const chunk of pending) {
    const chunkStart = new Date().toISOString();
    try {
      if (chunk.path === SWAP_COUNT_PATH || chunk.path === SWAP_RENAME_PATH) {
        const gate = await gateSwapChunk(chunk.path);
        if (gate === "skip") {
          await runSql(progressSql(chunk, generation, chunkStart, new Date().toISOString(), "ok", mode));
          log("info", "backfill_chunk_ok", { path: chunk.path, reason: "already-renamed" });
          continue;
        }
        if (gate === "mismatch") {
          await runSql(progressSql(chunk, generation, chunkStart, new Date().toISOString(), "failed", mode)).catch(() => undefined);
          throw new Error("event_swap_count_mismatch");
        }
      }
      await wrangler(["d1", "execute", "vn_wildfire", "--remote", `--file=${join(outDir, chunk.path)}`]);
      await runSql(progressSql(chunk, generation, chunkStart, new Date().toISOString(), "ok", mode));
      log("info", "backfill_chunk_ok", { path: chunk.path });
    } catch (error) {
      if (!(error instanceof Error && error.message === "event_swap_count_mismatch")) {
        await runSql(progressSql(chunk, generation, chunkStart, new Date().toISOString(), "failed", mode)).catch(() => undefined);
        log("error", "backfill_chunk_failed", {
          path: chunk.path,
          message: error instanceof Error ? error.message : "execute failed",
        });
      }
      throw error;
    }
  }

  const from = built.from || "2021-01-01";
  const to = built.to || now.toISOString().slice(0, 10);
  await runSql(coverageSql(from, to, generation, started, new Date().toISOString(), missing, mode));
  log("info", "backfill_remote_done", {
    chunks: pending.length,
    skipped: chunks.length - pending.length,
    from,
    to,
    detections: built.summary.detections,
    events: built.summary.events,
  });
}

async function ghApi(apiPath: string): Promise<string> {
  const { stdout } = await exec("gh", ["api", apiPath], { maxBuffer: 8 * 1024 * 1024 });
  return stdout;
}

async function wranglerOnce(args: string[]): Promise<string> {
  try {
    const { stdout, stderr } = await exec("npx", ["wrangler", ...args], {
      maxBuffer: 64 * 1024 * 1024,
    });
    return `${stdout}\n${stderr}`;
  } catch (error) {
    throw new Error(wranglerFailureText(error));
  }
}

async function wrangler(args: string[]): Promise<string> {
  return withWranglerRetry(() => wranglerOnce(args), {
    retry: isRemoteD1Execute(args),
    onRetry: ({ attempt, delayMs }) => {
      const file = args.find((arg) => arg.startsWith("--file="));
      log("warn", "wrangler_retry", { attempt, delay_ms: delayMs, file: file ?? "d1-execute" });
    },
  });
}

async function execLockSql(sql: string): Promise<string> {
  const path = join(outDir, "sql/_lock.sql");
  const args = wranglerD1ExecuteArgs(sql, path);
  if (args.some((arg) => arg.startsWith("--file="))) {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, sql);
  }
  return wranglerOnce(args);
}

async function runSql(sql: string): Promise<void> {
  const path = join(outDir, "sql/_progress.sql");
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, sql);
  await wrangler(["d1", "execute", "vn_wildfire", "--remote", `--file=${path}`]);
}

async function catalogNames(): Promise<string[] | null> {
  const text = await wrangler(["d1", "execute", "vn_wildfire", "--remote", "--json", "--command", swapTableQuery()]);
  const rows = wranglerResultRows(text);
  if (rows == null) return null;
  return rows.flatMap((row) => (typeof row.name === "string" ? [row.name] : []));
}

/** A rename that stopped after live→*_old is put back before any DROP of *_old. */
async function restoreHalfFinishedRename(): Promise<void> {
  let names: string[] | null;
  try {
    names = await catalogNames();
  } catch (error) {
    log("error", "event_swap_restore_failed", {
      message: error instanceof Error ? error.message : "catalog failed",
    });
    throw error;
  }
  if (names == null) {
    log("error", "event_swap_restore_failed", { reason: "catalog unreadable" });
    throw new Error("event_swap_restore_failed");
  }
  const statements = swapRestoreStatements(names);
  if (statements.length === 0) return;
  try {
    await runSql(`${statements.join("\n")}\n`);
  } catch (error) {
    log("error", "event_swap_restore_failed", {
      message: error instanceof Error ? error.message : "restore failed",
    });
    throw error;
  }
  log("info", "event_swap_restored", { statements: statements.length });
}

async function gateSwapChunk(path: string): Promise<"run" | "skip" | "mismatch"> {
  let names: string[] | null;
  try {
    names = await catalogNames();
  } catch (error) {
    log("error", "event_swap_count_mismatch", {
      path,
      reason: "catalog unreadable",
      message: error instanceof Error ? error.message : "catalog failed",
    });
    return "mismatch";
  }
  if (names == null) {
    log("error", "event_swap_count_mismatch", { path, reason: "catalog unreadable" });
    return "mismatch";
  }
  if (swapAlreadyRenamed(names)) return "skip";
  const expected = parseSwapExpect(await readFile(join(outDir, SWAP_RENAME_PATH), "utf8"));
  if (!expected) {
    log("error", "event_swap_count_mismatch", { path, reason: "rename file has no expected counts" });
    return "mismatch";
  }
  const observed = await readSwapCounts(expected.stamp);
  const decision = decideSwapRename({
    tables: names,
    actual: observed?.counts ?? null,
    expected: expected.counts,
    orphans: observed?.orphans,
    memberDelta: observed?.memberDelta,
    guardOk: observed?.guardOk,
    phase: path === SWAP_COUNT_PATH ? "count" : "rename",
  });
  if (decision.action === "mismatch") {
    log("error", "event_swap_count_mismatch", {
      path,
      expected: expected.counts,
      actual: observed?.counts ?? null,
      orphans: observed?.orphans ?? null,
      member_delta: observed?.memberDelta ?? null,
      guard_ok: observed?.guardOk ?? null,
    });
    return "mismatch";
  }
  if ((observed?.memberDelta ?? 0) > 0) {
    log("info", "event_swap_member_delta", {
      path,
      added: observed?.memberDelta,
      expected_members: expected.counts.members,
      actual_members: observed?.counts.members,
    });
  }
  return "run";
}

async function readSwapCounts(
  stamp: string,
): Promise<{ counts: SwapCounts; orphans: number; memberDelta: number; guardOk: number } | null> {
  try {
    const text = await wrangler(["d1", "execute", "vn_wildfire", "--remote", "--json", "--command", swapCountQuery(stamp)]);
    const row = wranglerResultRows(text)?.[0];
    if (!row) return null;
    const events = asCount(row.events);
    const members = asCount(row.members);
    const daily = asCount(row.daily);
    const orphans = asCount(row.orphans);
    const memberDelta = asCount(row.member_delta);
    const guardOk = asCount(row.guard_ok);
    if (events == null || members == null || daily == null || orphans == null || memberDelta == null || guardOk == null) return null;
    return { counts: { events, members, daily }, orphans, memberDelta, guardOk };
  } catch {
    return null;
  }
}

function asCount(value: unknown): number | null {
  if (typeof value === "number" && Number.isInteger(value) && value >= 0) return value;
  if (typeof value === "bigint" && value >= 0n) return Number(value);
  if (typeof value === "string" && /^[0-9]+$/.test(value)) return Number(value);
  return null;
}
