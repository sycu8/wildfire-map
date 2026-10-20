import { describe, expect, it, vi } from "vitest";
import { CRON_FIRMS } from "../src/config.ts";
import {
  CRON_RUN_TTL_MS,
  beginCronRun,
  cronRunStillOpen,
  finishCronRun,
  notePipelineRun,
} from "../src/store/runs.ts";
import { runScheduled } from "../src/worker.ts";

interface RunRow {
  id: number;
  job: string;
  source: string;
  started_at: string;
  finished_at: string;
  status: string;
  detail: string | null;
}

function fakeDb(rows: RunRow[]) {
  let next = rows.reduce((max, row) => Math.max(max, row.id), 0) + 1;
  return {
    rows,
    prepare(sql: string) {
      const bound = {
        args: [] as unknown[],
        bind(...args: unknown[]) {
          bound.args = args;
          return bound;
        },
        async all() {
          const job = String(bound.args[0]);
          const open = rows
            .filter((row) => row.job === job && row.status === "running")
            .sort((a, b) => b.id - a.id);
          return { results: open.slice(0, 1) };
        },
        async run() {
          if (sql.includes("status = 'expired'")) {
            const row = rows.find((item) => item.id === Number(bound.args[1]) && item.status === "running");
            if (!row) return { meta: { changes: 0 } };
            row.status = "expired";
            row.finished_at = String(bound.args[0]);
            row.detail = "previous run did not finish";
            return { meta: { changes: 1 } };
          }
          if (sql.includes("SET finished_at")) {
            const job = String(bound.args[3]);
            const row = rows
              .filter((item) => item.job === job && item.status === "running")
              .sort((a, b) => b.id - a.id)[0];
            if (!row) return { meta: { changes: 0 } };
            row.finished_at = String(bound.args[0]);
            row.status = String(bound.args[1]);
            row.detail = bound.args[2] == null ? null : String(bound.args[2]);
            return { meta: { changes: 1 } };
          }
          if (sql.includes("'running'")) {
            const id = next++;
            rows.push({
              id,
              job: String(bound.args[0]),
              source: String(bound.args[1]),
              started_at: String(bound.args[2]),
              finished_at: String(bound.args[2]),
              status: "running",
              detail: null,
            });
            return { meta: { changes: 1 } };
          }
          const id = next++;
          rows.push({
            id,
            job: String(bound.args[0]),
            source: String(bound.args[1]),
            started_at: String(bound.args[2]),
            finished_at: String(bound.args[3]),
            status: String(bound.args[4]),
            detail: bound.args[5] == null ? null : String(bound.args[5]),
          });
          return { meta: { changes: 1 } };
        },
      };
      return bound;
    },
  };
}

describe("cron overrun", () => {
  it("treats a run as finished once the wall-clock cap has passed", () => {
    const started = Date.parse("2026-10-20T09:00:00.000Z");
    expect(cronRunStillOpen("2026-10-20T09:00:00.000Z", started + CRON_RUN_TTL_MS - 1)).toBe(true);
    expect(cronRunStillOpen("2026-10-20T09:00:00.000Z", started + CRON_RUN_TTL_MS)).toBe(false);
  });

  it("expires a running row left by a killed isolate and starts the next tick", async () => {
    const killedAt = "2026-10-20T09:00:00.000Z";
    const db = fakeDb([
      {
        id: 7,
        job: "firms",
        source: "FIRMS",
        started_at: killedAt,
        finished_at: killedAt,
        status: "running",
        detail: null,
      },
    ]);
    const now = Date.parse(killedAt) + CRON_RUN_TTL_MS + 60_000;
    await expect(beginCronRun(db, "firms", "FIRMS", new Date(now).toISOString(), now)).resolves.toBe("started");
    expect(db.rows.find((row) => row.id === 7)?.status).toBe("expired");
    expect(db.rows.filter((row) => row.status === "running")).toHaveLength(1);

    const running = db.rows.find((row) => row.status === "running");
    expect(running).toBeDefined();
    await finishCronRun(db, "firms", {
      job: "firms",
      source: "FIRMS",
      started_at: running?.started_at ?? "",
      finished_at: new Date(now + 1000).toISOString(),
      status: "ok",
      detail: null,
    });
    expect(db.rows.filter((row) => row.status === "running")).toHaveLength(0);
    expect(db.rows.some((row) => row.status === "ok")).toBe(true);
    expect(db.rows).toHaveLength(2);
  });

  it("returns without fetching when a firms run is still inside the wall cap", async () => {
    const started = "2026-10-20T09:00:00.000Z";
    const db = fakeDb([
      {
        id: 7,
        job: "firms",
        source: "FIRMS",
        started_at: started,
        finished_at: started,
        status: "running",
        detail: null,
      },
    ]);
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("should not fetch"));
    try {
      const result = await runScheduled(
        CRON_FIRMS,
        { DB: db, ASSETS: {} } as unknown as Env,
        new Date(Date.parse(started) + 60_000),
      );
      expect(result).toMatchObject({ skipped: true, reason: "overlap" });
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(db.rows.filter((row) => row.status === "running")).toHaveLength(1);
      expect(db.rows.some((row) => row.status === "skipped")).toBe(true);
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("still records a skipped overlap when the running insert is the other invocation", async () => {
    const db = fakeDb([]);
    await notePipelineRun(db, {
      job: "firms",
      source: "FIRMS",
      started_at: "2026-10-20T09:00:00.000Z",
      finished_at: "2026-10-20T09:01:00.000Z",
      status: "skipped",
      detail: "overlap",
    });
    expect(db.rows[0]).toMatchObject({ status: "skipped", detail: "overlap" });
  });
});
