/**
 * One-off fill of detections.filter_reason and label.
 *
 * The firms cron does not do this. Run it after migration 0008 and before
 * `npm run rebuild:daily-stats`. The rebuild writes the 0009 public columns
 * from this reason, so this script does not update event_daily_stats.
 * Stop it at any month and run it again: progress is the next month.
 * A month that is already classified writes no rows.
 *
 *   npm run fill-filter -- --db path/to/vn_wildfire.sqlite
 *   npm run fill-filter -- --db path/to/vn_wildfire.sqlite --from 2023-06
 *
 * Local file only. It does not call wrangler and it does not touch remote D1.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { FILTER_RECOMPUTE_SINCE } from "../src/jobs/firms.ts";
import { sqliteD1 } from "../src/migrate/sqlite-d1.ts";
import { D1FireStore } from "../src/store/d1.ts";

const args = process.argv.slice(2);
let dbPath = "";
let from = "";
for (let i = 0; i < args.length; i++) {
  const arg = args[i];
  if (arg === "--db") dbPath = args[++i] ?? "";
  else if (arg === "--from") from = args[++i] ?? "";
}
if (!dbPath) {
  console.error("usage: npm run fill-filter -- --db path.sqlite [--from YYYY-MM]");
  process.exit(1);
}

const progressPath = `${dbPath}.filter-fill.json`;
const db = new DatabaseSync(dbPath);
const names = new Set(
  (db.prepare("PRAGMA table_info(detections)").all() as { name: string }[]).map((row) => row.name),
);
if (!names.has("filter_reason") || !names.has("label")) {
  console.error("detections.filter_reason is missing. Apply migrations/0008_filter_reason.sql first.");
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

const span = db.prepare("SELECT MAX(acq_datetime_utc) AS end FROM detections").get() as { end: string | null };
if (!span.end) {
  console.log("no detections");
  process.exit(0);
}

const saved = readProgress();
if (saved.done && !from) {
  console.log("fill already finished");
  process.exit(0);
}
let cursor = monthStart(from || saved.nextMonth || FILTER_RECOMPUTE_SINCE);
const end = nextMonth(monthStart(span.end));
const store = new D1FireStore(sqliteD1(db));
if (saved.statsAfter == null || from) {
  while (cursor < end) {
    const updated = await store.recomputePublicFilterMonth(cursor);
    console.log(`${cursor.slice(0, 7)} updated ${updated}`);
    cursor = nextMonth(cursor);
    writeProgress({ nextMonth: cursor < end ? cursor : null, statsAfter: null, done: false });
  }
}

writeProgress({ nextMonth: null, statsAfter: null, done: true });
console.log("filter_reason filled. Next, after migration 0009: npm run rebuild:daily-stats");
