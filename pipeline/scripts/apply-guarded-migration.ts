/**
 * Re-apply a migration after a partial failure.
 *
 * SQLite has no ADD COLUMN IF NOT EXISTS. This skips an ALTER whose column
 * is already present and still runs CREATE INDEX IF NOT EXISTS.
 *
 *   npm run migrate:guarded -- --db path/to/vn_wildfire.sqlite migrations/0008_filter_reason.sql
 *
 * Local file only. It does not call wrangler and it does not touch remote D1.
 */
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { applyGuardedSql } from "../src/migrate/guard.ts";

const args = process.argv.slice(2);
let dbPath = "";
const files: string[] = [];
for (let i = 0; i < args.length; i++) {
  const arg = args[i];
  if (arg === "--db") dbPath = args[++i] ?? "";
  else if (arg) files.push(arg);
}
if (!dbPath || files.length === 0) {
  console.error("usage: npm run migrate:guarded -- --db path.sqlite migrations/0008_filter_reason.sql");
  process.exit(1);
}

const db = new DatabaseSync(dbPath);
for (const file of files) {
  applyGuardedSql(db, readFileSync(file, "utf8"));
  console.log(`applied ${file}`);
}
