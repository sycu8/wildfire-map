import { afterEach, expect, it, vi } from "vitest";
import { withDeadline } from "../src/net/deadline.ts";
import { WorldcoverClient } from "../src/worldcover/ingest.ts";
import { lookupBeforeAfter } from "../src/sentinel/stac.ts";
import { clusterDetections } from "../src/cluster/cluster.ts";
import { detection, readFixture } from "./helpers.ts";
import { runFirmsIncremental } from "../src/jobs/firms.ts";
import { parseFirmsCsv } from "../src/firms/parse.ts";
import { MemoryFireStore, MemoryObjectStore } from "../src/store/memory.ts";

afterEach(() => vi.useRealTimers());

function stalledBody(): typeof fetch {
  return async (_input, init) => new Response(new ReadableStream({
    start(controller) {
      const signal = init!.signal!;
      if (signal.aborted) controller.error(signal.reason);
      else signal.addEventListener("abort", () => controller.error(signal.reason), { once: true });
    },
  }), { status: 206 });
}

it("aborts a WorldCover response that sends headers but stalls its body", async () => {
  vi.useFakeTimers();
  const request = new WorldcoverClient("https://tile.test/a.tif", stalledBody()).request();
  const rejected = expect(request).rejects.toThrow("deadline exceeded");
  await vi.advanceTimersByTimeAsync(20_000);
  await rejected;
  expect(vi.getTimerCount()).toBe(0);
});

it("keeps caller cancellation and releases the per-request timer", async () => {
  vi.useFakeTimers();
  const parent = new AbortController();
  const request = new WorldcoverClient("https://tile.test/a.tif", stalledBody()).request({ signal: parent.signal });
  const rejected = expect(request).rejects.toThrow("cancelled");
  parent.abort(new Error("cancelled"));
  await rejected;
  expect(vi.getTimerCount()).toBe(0);
});

it("bounds STAC body reads as well as connection establishment", async () => {
  vi.useFakeTimers();
  const event = clusterDetections([detection({ id: "a", lat: 16, lon: 108, acq_datetime_utc: "2024-01-01T01:00:00Z" })]).events[0];
  const request = lookupBeforeAfter(stalledBody(), event);
  const rejected = expect(request).rejects.toThrow("deadline exceeded");
  await vi.advanceTimersByTimeAsync(20_000);
  await rejected;
  expect(vi.getTimerCount()).toBe(0);
});

it("releases the deadline after successful work and rejects an already-cancelled caller", async () => {
  vi.useFakeTimers();
  await expect(withDeadline(async () => "ok", 100)).resolves.toBe("ok");
  const action = vi.fn();
  await expect(withDeadline(action, 100, AbortSignal.abort(new Error("cancelled")))).rejects.toThrow("cancelled");
  expect(action).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
});

it("rejects a server that ignores Range without downloading the full WorldCover tile", async () => {
  const cancel = vi.fn();
  const fetcher: typeof fetch = async () => new Response(new ReadableStream({ cancel }), { status: 200 });
  await expect(new WorldcoverClient("https://tile.test/a.tif", fetcher)
    .request({ headers: { range: "bytes=0-100" } })).rejects.toThrow("HTTP 200");
  expect(cancel).toHaveBeenCalledOnce();
});

it("the remaining job budget aborts imagery before its longer request timeout", async () => {
  vi.useFakeTimers();
  const csv = readFixture("fixtures/firms/viirs-snpp_2024_Vietnam.csv");
  const store = new MemoryFireStore();
  await store.upsertDetections(parseFirmsCsv(csv, "VIIRS_SNPP_NRT", { vegetationOnly: true }).detections, new Date().toISOString());
  let started!: () => void;
  const imageryStarted = new Promise<void>((resolve) => { started = resolve; });
  const bodyFetch = stalledBody();
  const fetcher: typeof fetch = async (input, init) => {
    if (String(input).includes("firms.modaps")) return new Response(csv);
    started();
    return bodyFetch(input, init);
  };
  const job = runFirmsIncremental({ store, objects: new MemoryObjectStore(), fetch: fetcher,
    mapKey: "test", includeNoaa: false, budgetMs: 100 });
  await imageryStarted;
  await vi.advanceTimersByTimeAsync(100);
  await expect(job).resolves.toMatchObject({ budgetHit: true, stage: "imagery", imageryLookups: 0 });
  expect(vi.getTimerCount()).toBe(0);
});
