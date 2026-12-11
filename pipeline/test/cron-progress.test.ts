import { DatabaseSync } from "node:sqlite";
import { expect, it } from "vitest";
import { beginCronRun, noteCronProgress, CRON_RUN_TTL_MS } from "../src/store/runs.ts";

it("keeps the last phase on expiry and never updates a different invocation", async () => {
  const db = new DatabaseSync(":memory:");
  db.exec(`CREATE TABLE pipeline_runs (id INTEGER PRIMARY KEY, job TEXT, source TEXT,
    started_at TEXT, finished_at TEXT, status TEXT, detail TEXT)`);
  const adapter = {
    prepare(sql: string) {
      const query = {
        values: [] as unknown[],
        bind(...values: unknown[]) { query.values = values; return query; },
        statement() {
          const values: unknown[] = [];
          const text = sql.replace(/\?(\d+)/g, (_match, index: string) => {
            values.push(query.values[Number(index) - 1]);
            return "?";
          });
          return { statement: db.prepare(text), values: values as never[] };
        },
        async all() { const { statement, values } = query.statement(); return { results: statement.all(...values) }; },
        async run() { const { statement, values } = query.statement(); return { meta: statement.run(...values) }; },
      };
      return query;
    },
  };
  try {
    const first = "2026-12-11T09:00:00.000Z";
    await beginCronRun(adapter, "firms", "FIRMS", first, Date.parse(first));
    await noteCronProgress(adapter, "firms", first, "landcover");
    await noteCronProgress(adapter, "firms", "wrong-invocation", "imagery");
    expect(db.prepare("SELECT status, detail FROM pipeline_runs").get()).toMatchObject({ status: "running", detail: "stage=landcover" });
    const later = Date.parse(first) + CRON_RUN_TTL_MS;
    await beginCronRun(adapter, "firms", "FIRMS", new Date(later).toISOString(), later);
    expect(db.prepare("SELECT status, detail FROM pipeline_runs WHERE id=1").get())
      .toMatchObject({ status: "expired", detail: "previous run did not finish; stage=landcover" });
    await noteCronProgress(adapter, "firms", first, "exports");
    expect(db.prepare("SELECT detail FROM pipeline_runs WHERE status='running'").get()).toMatchObject({ detail: null });
  } finally { db.close(); }
});
