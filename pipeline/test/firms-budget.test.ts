import { describe, expect, it, vi } from "vitest";
import { parseFirmsCsv } from "../src/firms/parse.ts";
import { pendingDetections, runFirmsIncremental } from "../src/jobs/firms.ts";
import { pipelineRunOutcome } from "../src/store/runs.ts";
import { MemoryFireStore, MemoryObjectStore } from "../src/store/memory.ts";
import { detection, readFixture } from "./helpers.ts";
import { r2Keys } from "../src/export/keys.ts";

const csv = readFixture("fixtures/firms/viirs-snpp_2024_Vietnam.csv");

function firmsFetch(): typeof fetch {
  return async (input) => {
    const url = String(input);
    if (url.includes("firms.modaps.eosdis.nasa.gov")) return new Response(csv, { status: 200 });
    if (url.includes("earth-search.aws.element84.com")) return new Response("{}", { status: 200 });
    throw new Error(`unexpected url ${url}`);
  };
}

describe("FIRMS wall-time budget", () => {
  it("keeps inserted detections when filtering spends the remaining budget, and the next run completes", async () => {
    let elapsed = 0;
    const store = Object.assign(new MemoryFireStore(), {
      recomputeIngestedFilter: vi.fn(async () => { elapsed = 100; return 1; }),
    });
    const objects = new MemoryObjectStore();
    const cluster = vi.spyOn(store, "loadClusterInputs");
    const args = { store, objects, fetch: firmsFetch(), mapKey: "test", includeNoaa: false,
      now: new Date("2024-01-02T00:00:00Z"), clock: () => elapsed, budgetMs: 100 };
    const first = await runFirmsIncremental(args);
    expect(first.inserted).toBeGreaterThan(0);
    expect(first).toMatchObject({ budgetHit: true, stage: "filter" });
    expect(cluster).not.toHaveBeenCalled();
    expect(objects.objects.has(r2Keys.manifest())).toBe(false);
    const count = store.detections.size;
    store.recomputeIngestedFilter.mockResolvedValue(0);
    const second = await runFirmsIncremental(args);
    expect(second.budgetHit).toBe(false);
    expect(second.inserted).toBe(0);
    expect(second.events).toBeGreaterThan(0);
    expect(store.detections.size).toBe(count);
    expect(objects.objects.has(r2Keys.manifest())).toBe(true);
  });

  it("stops a partially written export without publishing its manifest or starting imagery", async () => {
    let elapsed = 0;
    const store = new MemoryFireStore();
    const objects = new MemoryObjectStore();
    const put = objects.putJson.bind(objects);
    vi.spyOn(objects, "putJson").mockImplementation(async (key, value) => {
      await put(key, value);
      elapsed = 100;
    });
    const imagery = vi.spyOn(store, "listEventsMissingImagery");
    const result = await runFirmsIncremental({ store, objects, fetch: firmsFetch(), mapKey: "test",
      includeNoaa: false, clock: () => elapsed, budgetMs: 100 });
    expect(result).toMatchObject({ budgetHit: true, stage: "exports" });
    expect(objects.objects.size).toBe(1);
    expect(objects.objects.has(r2Keys.manifest())).toBe(false);
    expect(imagery).not.toHaveBeenCalled();
  });

  it("labels the oldest new rows and leaves the rest for the next cron", () => {
    const rows = [
      detection({ id: "new-late", acq_datetime_utc: "2026-10-20T06:00:00Z", lat: 16, lon: 108 }),
      detection({ id: "kept", acq_datetime_utc: "2026-10-20T01:00:00Z", lat: 16, lon: 108 }),
      detection({ id: "new-early", acq_datetime_utc: "2026-10-20T00:00:00Z", lat: 16.1, lon: 108 }),
      detection({ id: "new-early", acq_datetime_utc: "2026-10-20T00:00:00Z", lat: 16.1, lon: 108 }),
    ];
    const selected = pendingDetections(rows, new Set(["kept"]), 1);
    expect(selected.pending.map((row) => row.id)).toEqual(["new-early"]);
    expect(selected.deferred).toBe(1);
  });

  it("does not label rows that are already stored", async () => {
    const parsed = parseFirmsCsv(csv, "VIIRS_SNPP_NRT", { vegetationOnly: true });
    const store = new MemoryFireStore();
    await store.upsertDetections(parsed.detections, "2026-10-18T00:00:00.000Z");
    const seen: string[] = [];
    const fetchImpl: typeof fetch = async (input) => {
      const url = String(input);
      seen.push(url);
      if (url.includes("firms.modaps.eosdis.nasa.gov")) return new Response(csv, { status: 200 });
      throw new Error(`unexpected url ${url}`);
    };
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const result = await runFirmsIncremental({
        store,
        objects: new MemoryObjectStore(),
        fetch: fetchImpl,
        mapKey: "test-map-key",
        includeNoaa: false,
        now: new Date("2026-10-18T03:00:00.000Z"),
      });
      expect(result.inserted).toBe(0);
      expect(result.deferred).toBe(0);
      expect(result.budgetHit).toBe(false);
      expect(seen.some((url) => url.includes("worldcover") || url.includes("esa-worldcover"))).toBe(false);
      expect(store.detections.size).toBe(parsed.detections.length);
    } finally {
      warn.mockRestore();
      error.mockRestore();
    }
  });

  it("returns before the budget and lets the next call run", async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    const store = new MemoryFireStore();
    const objects = new MemoryObjectStore();
    const stopped = await runFirmsIncremental({
      store,
      objects,
      fetch: fetchImpl,
      mapKey: "test-map-key",
      budgetMs: 0,
      clock: () => 5_000,
      now: new Date("2026-10-20T09:00:00.000Z"),
    });
    expect(stopped.budgetHit).toBe(true);
    expect(stopped.inserted).toBe(0);
    expect(stopped.skipped).toBe(false);
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(pipelineRunOutcome(stopped)).toEqual({
      status: "partial",
      detail: "stopped before the cron budget",
    });

    const again = await runFirmsIncremental({
      store,
      objects,
      fetch: firmsFetch(),
      mapKey: "test-map-key",
      includeNoaa: false,
      maxNewRows: 1,
      now: new Date("2026-10-20T12:00:00.000Z"),
    });
    expect(again.inserted).toBe(1);
    expect(again.deferred).toBeGreaterThan(0);
    expect(again.budgetHit).toBe(false);
    expect(store.detections.size).toBe(1);
    expect(pipelineRunOutcome(again).status).toBe("partial");
  });
});
