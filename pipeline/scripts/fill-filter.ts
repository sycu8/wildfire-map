/**
 * Fill detections.filter_reason and label.
 *
 * The firms cron does not do this. Run it after migration 0009 and before
 * `npm run rebuild:daily-stats`. The rebuild writes the 0010 public columns
 * from this reason, so this script does not update event_daily_stats.
 * Stop it at any month and run it again: progress is the next month.
 * A month that is already classified writes no rows.
 *
 *   npx tsx scripts/fill-filter.ts --dry-run
 *   npm run fill-filter -- --db path/to/vn_wildfire.sqlite
 *   npm run fill-filter -- --db path/to/vn_wildfire.sqlite --from 2023-06
 *   npm run fill-filter -- --db path/to/vn_wildfire.sqlite --sql-out out/sql/fill-filter
 *
 * `--sql-out` reads the local sqlite and writes UPDATE batches plus order.txt.
 * It does not modify the sqlite and it does not connect to remote D1.
 * Tech Assistant applies the files with `wrangler d1 execute --remote`.
 * `--dry-run` loads this script under plain tsx and exits. It does not need a database.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { bundledProvinceIndex, provinceCatalogError } from "../src/boundaries/bundled.ts";
import { FILTER_RECOMPUTE_SINCE } from "../src/jobs/firms.ts";
import { sqliteD1 } from "../src/migrate/sqlite-d1.ts";
import { D1FireStore, type FilterWrite } from "../src/store/d1.ts";

const args = process.argv.slice(2);
let dbPath = "";
let from = "";
let sqlOut = "";
let dryRun = false;
for (let i = 0; i < args.length; i++) {
  const arg = args[i];
  if (arg === "--db") dbPath = args[++i] ?? "";
  else if (arg === "--from") from = args[++i] ?? "";
  else if (arg === "--sql-out") sqlOut = args[++i] ?? "";
  else if (arg === "--dry-run") dryRun = true;
}
if (dryRun) {
  const provinces = bundledProvinceIndex.provinces.length;
  const catalogError = provinceCatalogError(provinces);
  if (catalogError) {
    console.error(catalogError);
    process.exit(1);
  }
  console.log(JSON.stringify({ event: "fill_filter_dry_run", provinces }));
  process.exit(0);
}
if (!dbPath) {
  console.error(
    "usage: npm run fill-filter -- --db path.sqlite [--from YYYY-MM] [--sql-out dir] | npx tsx scripts/fill-filter.ts --dry-run",
  );
  process.exit(1);
}

const progressPath = `${dbPath}.filter-fill.json`;
const db = new DatabaseSync(dbPath, sqlOut ? { readOnly: true } : {});
const names = new Set(
  (db.prepare("PRAGMA table_info(detections)").all() as { name: string }[]).map((row) => row.name),
);
if (!names.has("filter_reason") || !names.has("label")) {
  console.error("detections.filter_reason is missing. Apply migrations/0009_filter_reason.sql first.");
  process.exit(1);
}

interface Progress {
  nextMonth: string | null;
  statsAfter: string | null;
  done: boolean;
}

function readProgress(): Progress {
  try {
    const parsed = JSON.parse(readFileSync(progressPath, "utf8")) as Partial<Progress>;
    return { nextMonth: parsed.nextMonth ?? null, statsAfter: parsed.statsAfter ?? null, done: parsed.done === true };
  } catch {
    return { nextMonth: null, statsAfter: null, done: false };
  }
}

function writeProgress(progress: Progress): void {
  writeFileSync(progressPath, `${JSON.stringify(progress)}\n`);
}

function monthStart(iso: string): string {
  const match = /^(\d{4})-(\d{2})/.exec(iso);
  if (!match) return iso;
  return `${match[1]}-${match[2]}-01T00:00:00.000Z`;
}

function nextMonth(iso: string): string {
  const match = /^(\d{4})-(\d{2})/.exec(iso);
  if (!match) return iso;
  let year = Number(match[1]);
  let month = Number(match[2]) + 1;
  if (month === 13) {
    month = 1;
    year += 1;
  }
  return `${year}-${String(month).padStart(2, "0")}-01T00:00:00.000Z`;
}

function sqlText(value: string | null): string {
  if (value == null) return "NULL";
  return `'${value.replaceAll("'", "''")}'`;
}

function updateStatement(row: FilterWrite): string {
  return `UPDATE detections SET filter_reason = ${sqlText(row.filter_reason)}, label = ${sqlText(row.label)} WHERE id = ${sqlText(row.id)};`;
}

function writeSqlOut(dir: string, rows: string[]): void {
  mkdirSync(dir, { recursive: true });
  const paths: string[] = [];
  const batches: string[][] = [];
  for (let index = 0; index < rows.length; index += 400) batches.push(rows.slice(index, index + 400));
  if (batches.length === 0) batches.push(["-- no rows"]);
  batches.forEach((batch, index) => {
    const name = `${String(index + 1).padStart(4, "0")}.sql`;
    const relative = join(dir, name);
    const banner = `-- Fill detections.filter_reason and label. Does not update event_daily_stats.\n`;
    writeFileSync(relative, `${banner}${batch.join("\n")}\n`);
    paths.push(relative);
  });
  const order = join(dir, "order.txt");
  writeFileSync(order, `${paths.join("\n")}\n`);
  console.log(JSON.stringify({ event: "fill_filter_sql_wrote", files: paths.length, updates: rows.length, order }));
}

const span = db.prepare("SELECT MAX(acq_datetime_utc) AS end FROM detections").get() as { end: string | null };
if (!span.end) {
  if (sqlOut) {
    writeSqlOut(sqlOut, []);
    process.exit(0);
  }
  console.log("no detections");
  process.exit(0);
}

const saved = readProgress();
if (saved.done && !from && !sqlOut) {
  console.log("fill already finished");
  process.exit(0);
}
let cursor = monthStart(from || (!sqlOut ? saved.nextMonth : null) || FILTER_RECOMPUTE_SINCE);
const end = nextMonth(monthStart(span.end));
const store = new D1FireStore(sqliteD1(db));
const statements: string[] = [];
if (sqlOut || saved.statsAfter == null || from) {
  while (cursor < end) {
    if (sqlOut) {
      const writes = await store.diffPublicFilterMonth(cursor);
      for (const row of writes) statements.push(updateStatement(row));
      console.log(`${cursor.slice(0, 7)} planned ${writes.length}`);
    } else {
      const updated = await store.recomputePublicFilterMonth(cursor);
      console.log(`${cursor.slice(0, 7)} updated ${updated}`);
      writeProgress({ nextMonth: nextMonth(cursor) < end ? nextMonth(cursor) : null, statsAfter: null, done: false });
    }
    cursor = nextMonth(cursor);
  }
}

if (sqlOut) {
  writeSqlOut(sqlOut, statements);
  process.exit(0);
}

writeProgress({ nextMonth: null, statsAfter: null, done: true });
console.log("filter_reason filled. Next, after migration 0010: npm run rebuild:daily-stats");
