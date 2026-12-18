// Node 22.13+. Only open a private SQLite snapshot, never a live ingestion database.
import { DatabaseSync } from "node:sqlite";
import { reconcileWeek } from "./reconcile.mjs";

const [, , filename, date] = process.argv;
if (!filename || !date) throw Error("Expected private SQLite snapshot path and last day YYYY-MM-DD");
const db = new DatabaseSync(filename, { readOnly: true });
try {
  const source = {
    prepare(sql) {
      const stmt = db.prepare(sql);
      return {
        bind(...args) {
          const numbered = Object.fromEntries(args.map((v, i) => ["?" + (i + 1), v]));
          return { all: () => ({ results: sql.includes("?1") ? stmt.all(numbered) : stmt.all(...args) }) };
        },
      };
    },
  };
  const report = await reconcileWeek(source, date);
  console.log(JSON.stringify(report, null, 2));
  if (report.summary.unexplained || report.days.some(d => d.unexplained)) process.exitCode = 1;
} finally {
  db.close();
}
