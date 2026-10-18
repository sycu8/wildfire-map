import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { BACKFILL_START_YEAR } from "../src/config.ts";
import { addUtcDays, rebuildBatches, rebuildFinalSql, vietnamDay } from "../src/export/vietnam-stats.ts";

/**
 * Write idempotent SQL that rebuilds event and province daily stats from
 * Vietnam detections, then corrects fire_events.detection_count.
 * This does not connect to D1. Tech Assistant applies the files after merge.
 */
const tomorrow = addUtcDays(vietnamDay(Date.now()), 1);
const { values } = parseArgs({
  options: {
    from: { type: "string", default: `${BACKFILL_START_YEAR}-01-01` },
    to: { type: "string", default: tomorrow },
    "batch-days": { type: "string", default: "31" },
    out: { type: "string", default: "out/sql/rebuild-daily-stats" },
  },
});

const batchDays = Number(values["batch-days"]);
const batches = rebuildBatches(values.from, values.to, batchDays);
mkdirSync(values.out, { recursive: true });
const paths: string[] = [];
batches.forEach((batch, index) => {
  const name = `${String(index + 1).padStart(4, "0")}.sql`;
  const relative = join(values.out, name);
  writeFileSync(relative, batch.sql);
  paths.push(relative);
});
const countName = `${String(paths.length + 1).padStart(4, "0")}.sql`;
const countPath = join(values.out, countName);
writeFileSync(countPath, rebuildFinalSql(values.from, values.to));
paths.push(countPath);
const order = join(values.out, "order.txt");
writeFileSync(order, `${paths.join("\n")}\n`);
console.log(
  JSON.stringify({
    event: "rebuild_daily_stats_wrote",
    files: paths.length,
    from: values.from,
    to: values.to,
    order,
  }),
);
