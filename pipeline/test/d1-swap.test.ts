import { execFile } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { convertV4MiniflareOptions, Miniflare } from "miniflare";
import { unstable_readConfig, unstable_splitSqlQuery } from "wrangler";
import { describe, expect, it } from "vitest";
import { buildBackfill, buildFwiHistory } from "../src/backfill.ts";
import { annotateLandcover, landcoverSqlFiles } from "../src/worldcover/sql.ts";
import { sampleClassLookup } from "../src/worldcover/sample.ts";
import { fixturePath, readFixture } from "./helpers.ts";

const FIRMS = [
  "fixtures/firms/viirs-snpp_2024_Vietnam.csv",
  "fixtures/firms/modis_2024_Vietnam.csv",
  "fixtures/firms/viirs-noaa20_2024_Vietnam.csv",
  "fixtures/firms/viirs-noaa21_2024_Vietnam.csv",
];

/** Statement-level transaction control. Comments and string literals are ignored. */
function transactionControlStatements(sql: string): string[] {
  const found: string[] = [];
  let index = 0;
  let atStatement = true;
  while (index < sql.length) {
    const char = sql[index];
    if (atStatement && /\s/.test(char ?? "")) {
      index += 1;
      continue;
    }
    if (char === "-" && sql[index + 1] === "-") {
      const newline = sql.indexOf("\n", index);
      index = newline === -1 ? sql.length : newline + 1;
      continue;
    }
    if (char === "/" && sql[index + 1] === "*") {
      const end = sql.indexOf("*/", index + 2);
      index = end === -1 ? sql.length : end + 2;
      continue;
    }
    if (char === "'") {
      index += 1;
      while (index < sql.length) {
        if (sql[index] === "'") {
          if (sql[index + 1] === "'") {
            index += 2;
            continue;
          }
          index += 1;
          break;
        }
        index += 1;
      }
      atStatement = false;
      continue;
    }
    if (char === ";") {
      atStatement = true;
      index += 1;
      continue;
    }
    if (atStatement) {
      const match = /^(begin|commit|rollback|savepoint|release)\b/i.exec(sql.slice(index));
      if (match?.[1]) {
        found.push(match[1].toUpperCase());
        index += match[1].length;
        atStatement = false;
        continue;
      }
      atStatement = false;
    }
    index += 1;
  }
  return found;
}

function firmsInputs(): { name: string; text: string }[] {
  return FIRMS.map((name) => ({ name, text: readFixture(name) }));
}

function sqlBodies(): { label: string; contents: string }[] {
  const bodies: { label: string; contents: string }[] = [];
  const migrations = fixturePath("migrations");
  for (const name of readdirSync(migrations).filter((item) => item.endsWith(".sql")).sort()) {
    bodies.push({ label: `migrations/${name}`, contents: readFileSync(join(migrations, name), "utf8") });
  }
  for (const resetEvents of [false, true]) {
    const built = buildBackfill(firmsInputs(), { ingestedAt: "2026-10-18T00:00:00.000Z", resetEvents });
    for (const file of built.files) {
      if (!file.relativePath.endsWith(".sql")) continue;
      bodies.push({ label: `backfill resetEvents=${resetEvents} ${file.relativePath}`, contents: file.contents });
    }
  }
  const labeled = buildBackfill(firmsInputs(), { ingestedAt: "2026-10-18T00:00:00.000Z" });
  const samples = JSON.parse(readFixture("fixtures/worldcover/samples.json")) as {
    samples: { lat: number; lon: number; class: number }[];
  };
  const annotation = annotateLandcover(labeled.detections, labeled.events, (lat, lon) =>
    sampleClassLookup(lat, lon, samples.samples),
  );
  for (const file of landcoverSqlFiles(annotation)) {
    if (!file.relativePath.endsWith(".sql")) continue;
    bodies.push({ label: file.relativePath, contents: file.contents });
  }
  const fwi = buildFwiHistory(
    [
      {
        date: "2024-04-01",
        cells: [
          {
            cell_id: "c16.00_108.00",
            lat: 16,
            lon: 108,
            date: "2024-04-01",
            temp_c: 30,
            rh_pct: 50,
            wind_kmh: 10,
            precip_mm: 0,
          },
        ],
      },
    ],
    { updatedAt: "2026-10-18T00:00:00.000Z", kind: "era5" },
  );
  for (const file of fwi.files) {
    if (!file.relativePath.endsWith(".sql")) continue;
    bodies.push({ label: file.relativePath, contents: file.contents });
  }
  return bodies;
}

function execFileText(
  file: string,
  args: readonly string[],
  options: {
    cwd: string;
    env: Record<string, string | undefined>;
    encoding: "utf8";
    timeout: number;
    maxBuffer: number;
  },
): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(file, args, options, (error, stdout, stderr) => {
      if (error) {
        const failed = error as Error & { status?: number; code?: number | string; stdout?: string; stderr?: string };
        failed.stdout = stdout;
        failed.stderr = stderr;
        if (failed.status == null && typeof failed.code === "number") failed.status = failed.code;
        reject(failed);
        return;
      }
      resolve(stdout);
    });
  });
}

interface D1Result {
  results: Record<string, unknown>[];
  success: boolean;
}

async function localD1(persistTo: string, input: { file?: string; command?: string }): Promise<D1Result[]> {
  const pipelineRoot = dirname(fixturePath("wrangler.jsonc"));
  const wrangler = join(pipelineRoot, "node_modules", "wrangler", "bin", "wrangler.js");
  const args = ["d1", "execute", "vn_wildfire", "--local", "--persist-to", persistTo, "--json", "--yes"];
  if (input.file) args.push("--file", input.file);
  if (input.command) args.push("--command", input.command);
  if (args.includes("--remote") || args.includes("--preview")) {
    throw new Error("local D1 test must not target a remote database");
  }
  const env: Record<string, string | undefined> = { ...process.env, CI: "true", WRANGLER_SEND_METRICS: "false" };
  for (const key of Object.keys(env)) {
    if (/CLOUDFLARE|FIRMS|MAP_KEY|API_KEY|TOKEN|SECRET|CDSAPI/i.test(key)) delete env[key];
  }
  let stdout = "";
  try {
    stdout = await execFileText(process.execPath, [wrangler,...args], {
      cwd: pipelineRoot,
      env,
      encoding: "utf8",
      timeout: 60_000,
      maxBuffer: 16 * 1024 * 1024,
    });
  } catch (error) {
    const failed = error as { status?: number; stdout?: string; stderr?: string };
    const detail = `${failed.stdout ?? ""}\n${failed.stderr ?? ""}`.trim();
    throw new Error(
      `wrangler d1 execute --local failed for ${input.file ?? "query"} (${failed.status ?? "?"}): ${detail.slice(0, 2_000)}`,
      { cause: error },
    );
  }
  const parsed = JSON.parse(stdout) as D1Result[];
  if (!Array.isArray(parsed) || parsed.some((row) => row.success !== true)) {
    throw new Error(`local D1 execute returned a failure: ${stdout.slice(0, 2_000)}`);
  }
  return parsed;
}

// Mirror Wrangler's local D1 store. One emulator prepares the fixture, with a
// separate batch per file. Close it before the CLI opens the same database.
async function prepareLocalD1(persistTo: string, inputs: { name: string; sql: string }[]): Promise<void> {
  const config = unstable_readConfig({ config: fixturePath("wrangler.jsonc") });
  const binding = config.d1_databases.find((db: { database_name?: string }) => db.database_name === "vn_wildfire");
  if (!binding) throw new Error("Missing vn_wildfire binding");
  const mf = new Miniflare(convertV4MiniflareOptions({
    modules: true,
    script: "",
    resourcePersistencePath: join(persistTo, "v3"),
    d1Databases: { DB: binding.preview_database_id ?? binding.database_id ?? binding.binding },
  }));
  try {
    const db = await mf.getD1Database("DB");
    for (const { name, sql } of inputs) {
      try {
        await applyFile(db, sql);
      } catch (error) {
        throw new Error(`Local D1 setup failed in ${name}`, { cause: error });
      }
    }
  } finally {
    await mf.dispose();
  }
}

describe("D1 SQL files", () => {
  it("has no BEGIN, COMMIT, or SAVEPOINT in migrations or generated SQL", () => {
    expect(transactionControlStatements("BEGIN;\nSELECT 1;\nCOMMIT;")).toEqual(["BEGIN", "COMMIT"]);
    expect(transactionControlStatements("BEGIN TRANSACTION;\nCOMMIT TRANSACTION;")).toEqual(["BEGIN", "COMMIT"]);
    expect(transactionControlStatements("-- BEGIN;\nSELECT 'COMMIT;';\nSAVEPOINT keep;")).toEqual(["SAVEPOINT"]);
    const bodies = sqlBodies();
    expect(bodies.length).toBeGreaterThan(3);
    expect(bodies.some((file) => file.label.includes("events_swap.sql"))).toBe(true);
    expect(bodies.some((file) => file.label.startsWith("migrations/"))).toBe(true);
    expect(bodies.some((file) => file.label.includes("worldcover"))).toBe(true);
    expect(bodies.some((file) => file.label.includes("fwi_"))).toBe(true);
    for (const file of bodies) {
      expect(transactionControlStatements(file.contents), file.label).toEqual([]);
    }
  });

  it("swaps staged events into local D1 with wrangler d1 execute --local", async () => {
    const built = buildBackfill(firmsInputs(), { ingestedAt: "2026-10-18T00:00:00.000Z" });
    const order = built.files.find((file) => file.relativePath === "sql/order.txt");
    expect(order).toBeDefined();
    const paths = order!.contents
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line.endsWith(".sql"));
    expect(paths).toContain("sql/events_swap.sql");
    const swap = built.files.find((file) => file.relativePath === "sql/events_swap.sql");
    expect(transactionControlStatements(swap?.contents ?? "")).toEqual([]);

    const root = mkdtempSync(join(tmpdir(), "vn-wildfire-d1-"));
    const persistTo = join(root, "state");
    try {
      const migrations = fixturePath("migrations");
      const inputs = readdirSync(migrations)
        .filter((name) => name.endsWith(".sql"))
        .sort()
        .map((name) => ({ name, sql: readFileSync(join(migrations, name), "utf8") }));
      inputs.push({
        name: "cron event",
        sql: `INSERT INTO fire_events (
          id, start, end, centroid_lat, centroid_lon, bbox_west, bbox_south, bbox_east, bbox_north,
          detection_count, max_frp, sum_frp, est_area_ha, province, cluster_eps_km, cluster_eps_hours, updated_at
        ) VALUES (
          'cron-2026', '2026-10-01T00:00:00Z', '2026-10-01T00:00:00Z', 16, 108, 108, 16, 108, 16,
          1, 1, 1, 1, '48', 1.5, 36, '2026-10-01T00:00:00Z'
        )`,
      });
      // Keep the count gate, swap, cleanup and final read as independent
      // Wrangler processes, regardless of migration or staging file count.
      const gate = paths.indexOf("sql/events_swap_count.sql");
      expect(gate).toBeGreaterThan(0);
      const finalSteps = paths.slice(gate);
      expect(finalSteps).toEqual(["sql/events_swap_count.sql", "sql/events_swap.sql", "sql/events_swap_drop.sql"]);
      for (const path of paths.slice(0, gate)) {
        const file = built.files.find((item) => item.relativePath === path);
        expect(file, path).toBeDefined();
        inputs.push({ name: path, sql: file!.contents });
      }
      await prepareLocalD1(persistTo, inputs);
      for (const path of finalSteps) {
        const file = built.files.find((item) => item.relativePath === path);
        expect(file, path).toBeDefined();
        const absolute = join(root, path);
        mkdirSync(dirname(absolute), { recursive: true });
        writeFileSync(absolute, file!.contents);
        await localD1(persistTo, { file: absolute });
      }
      const queried = await localD1(persistTo, {
        command: `SELECT 'detections' AS k, COUNT(*) AS n FROM detections
UNION ALL SELECT 'events', COUNT(*) FROM fire_events
UNION ALL SELECT 'kept', COUNT(*) FROM fire_events WHERE id = 'cron-2026' AND province = '48'
UNION ALL SELECT 'members', COUNT(*) FROM event_detections
UNION ALL SELECT 'staging', COUNT(*) FROM sqlite_master
  WHERE type = 'table' AND name IN ('fire_events_load', 'event_detections_load', 'event_daily_stats_load')`,
      });
      const counts = Object.fromEntries(
        (queried[0]?.results ?? []).map((row) => [String(row.k), Number(row.n)]),
      );
      expect(counts).toEqual({ detections: 7, events: 5, kept: 1, members: 7, staging: 0 });
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }, 120_000);
});

async function count(db: D1Database, sql: string): Promise<number> {
  const response = await db.prepare(sql).all<{ n: number }>();
  return response.results?.[0]?.n ?? 0;
}

/** Same path as `wrangler d1 execute --local --file`: split, then one D1 batch. */
async function applyFile(db: D1Database, sql: string): Promise<void> {
  const statements = unstable_splitSqlQuery(sql);
  const results = await db.batch(statements.map((statement) => db.prepare(statement)));
  if (results.length !== statements.length || results.some((result) => !result.success)) {
    throw new Error("Incomplete local D1 batch");
  }
}

describe("D1 event swap", () => {
  it("applies the swap on miniflare D1 without BEGIN or COMMIT", async () => {
    const names = [
      "fixtures/firms/viirs-snpp_2024_Vietnam.csv",
      "fixtures/firms/modis_2024_Vietnam.csv",
      "fixtures/firms/viirs-noaa20_2024_Vietnam.csv",
      "fixtures/firms/viirs-noaa21_2024_Vietnam.csv",
    ];
    const { files } = buildBackfill(
      names.map((name) => ({ name, text: readFixture(name) })),
      { ingestedAt: "2026-10-18T00:00:00.000Z" },
    );
    const swap = files.find((file) => file.relativePath === "sql/events_swap.sql");
    expect(swap).toBeDefined();
    expect(swap!.contents).not.toMatch(/^\s*BEGIN\b/m);
    expect(swap!.contents).not.toMatch(/^\s*COMMIT\b/m);
    expect(swap!.contents).not.toContain("BEGIN TRANSACTION");
    expect(swap!.contents).not.toContain("SAVEPOINT");

    const mf = new Miniflare({
      logRequests: false,
      workers: [
        {
          config: {
            name: "swap",
            compatibilityDate: "2026-10-18",
            manifest: {
              mainModule: "worker.js",
              modulesRoot: "/tmp",
              modules: {
                "worker.js": {
                  type: "esm",
                  contents: "export default { fetch() { return new Response('ok'); } }",
                },
              },
            },
            env: { DB: { type: "d1" } },
          },
        },
      ],
    });
    try {
      const db = await mf.getD1Database("DB");
      await applyFile(db, readFileSync(fixturePath("migrations/0001_init.sql"), "utf8"));
      await applyFile(db, readFileSync(fixturePath("migrations/0003_province.sql"), "utf8"));
      await applyFile(db, readFileSync(fixturePath("migrations/0009_filter_reason.sql"), "utf8"));
      await applyFile(db, readFileSync(fixturePath("migrations/0010_public_daily_stats.sql"), "utf8"));
      const order = files.find((file) => file.relativePath === "sql/order.txt");
      const paths = order!.contents
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => line.endsWith(".sql"));
      for (const path of paths) {
        const file = files.find((item) => item.relativePath === path);
        await applyFile(db, file!.contents);
      }
      expect(await count(db, "SELECT COUNT(*) AS n FROM detections")).toBe(7);
      expect(await count(db, "SELECT COUNT(*) AS n FROM fire_events")).toBe(4);
      expect(await count(db, "SELECT COUNT(*) AS n FROM event_detections")).toBe(7);
      await expect(db.prepare("SELECT COUNT(*) AS n FROM fire_events_load").all()).rejects.toThrow(/no such table/i);

      await applyFile(
        db,
        `INSERT INTO fire_events (
          id, start, end, centroid_lat, centroid_lon, bbox_west, bbox_south, bbox_east, bbox_north,
          detection_count, max_frp, sum_frp, est_area_ha, province, cluster_eps_km, cluster_eps_hours, updated_at
        ) VALUES (
          'cron-2026', '2026-10-01T00:00:00Z', '2026-10-01T00:00:00Z', 16, 108, 108, 16, 108, 16,
          1, 1, 1, 1, '48', 1.5, 36, '2026-10-01T00:00:00Z'
        )`,
      );
      for (const path of paths) {
        await applyFile(db, files.find((file) => file.relativePath === path)!.contents);
      }
      expect(await count(db, "SELECT COUNT(*) AS n FROM fire_events WHERE id = 'cron-2026'")).toBe(1);
      expect(await count(db, "SELECT COUNT(*) AS n FROM fire_events")).toBe(5);
    } finally {
      await mf.dispose();
    }
  }, 30_000);

  it("still swaps when events_0001 is skipped, because every chunk creates the load tables", async () => {
    const names = [
      "fixtures/firms/viirs-snpp_2024_Vietnam.csv",
      "fixtures/firms/modis_2024_Vietnam.csv",
      "fixtures/firms/viirs-noaa20_2024_Vietnam.csv",
      "fixtures/firms/viirs-noaa21_2024_Vietnam.csv",
    ];
    const { files } = buildBackfill(
      names.map((name) => ({ name, text: readFixture(name) })),
      { ingestedAt: "2026-10-18T00:00:00.000Z", statementsPerFile: 1 },
    );
    const staging = files.filter(
      (file) =>
        /^sql\/events_\d+\.sql$/.test(file.relativePath) ||
        /^sql\/event_detections_\d+\.sql$/.test(file.relativePath) ||
        /^sql\/event_daily_stats_\d+\.sql$/.test(file.relativePath) ||
        file.relativePath === "sql/events_swap.sql",
    );
    expect(staging.length).toBeGreaterThan(1);
    for (const file of staging) {
      expect(file.contents, file.relativePath).toContain("CREATE TABLE IF NOT EXISTS fire_events_load");
      expect(file.contents, file.relativePath).toContain("CREATE TABLE IF NOT EXISTS event_detections_load");
      expect(file.contents, file.relativePath).toContain("CREATE TABLE IF NOT EXISTS event_daily_stats_load");
    }
    const clears = files.filter((file) => file.contents.includes("DELETE FROM fire_events_load;"));
    expect(clears).toHaveLength(1);
    expect(clears[0]?.relativePath).toMatch(/^sql\/events_\d+\.sql$/);
    expect(clears[0]?.relativePath).not.toBe("sql/events_swap.sql");
    const insert = files.find(
      (file) => file.relativePath !== "sql/events_0001.sql" && file.contents.includes("INSERT OR REPLACE INTO fire_events_load"),
    );
    expect(insert).toBeDefined();

    const mf = new Miniflare({
      logRequests: false,
      workers: [
        {
          config: {
            name: "swap",
            compatibilityDate: "2026-10-18",
            manifest: {
              mainModule: "worker.js",
              modulesRoot: "/tmp",
              modules: {
                "worker.js": {
                  type: "esm",
                  contents: "export default { fetch() { return new Response('ok'); } }",
                },
              },
            },
            env: { DB: { type: "d1" } },
          },
        },
      ],
    });
    try {
      const db = await mf.getD1Database("DB");
      await applyFile(db, readFileSync(fixturePath("migrations/0001_init.sql"), "utf8"));
      await applyFile(db, readFileSync(fixturePath("migrations/0003_province.sql"), "utf8"));
      await applyFile(db, readFileSync(fixturePath("migrations/0009_filter_reason.sql"), "utf8"));
      await applyFile(db, readFileSync(fixturePath("migrations/0010_public_daily_stats.sql"), "utf8"));
      const order = files.find((file) => file.relativePath === "sql/order.txt");
      const paths = order!.contents
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => line.endsWith(".sql") && line !== "sql/events_0001.sql");
      for (const path of paths) {
        await applyFile(db, files.find((file) => file.relativePath === path)!.contents);
      }
      expect(await count(db, "SELECT COUNT(*) AS n FROM fire_events")).toBe(4);
      await expect(db.prepare("SELECT COUNT(*) AS n FROM fire_events_load").all()).rejects.toThrow(/no such table/i);
    } finally {
      await mf.dispose();
    }
  }, 30_000);
});
