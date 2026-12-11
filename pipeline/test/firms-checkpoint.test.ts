import { expect, it, vi } from "vitest";
import { runFirmsIncremental } from "../src/jobs/firms.ts";
import { MemoryFireStore, MemoryObjectStore } from "../src/store/memory.ts";

vi.mock("../src/worldcover/ingest.ts", () => ({ labelIngestLandcover: async () => ({ labeled: 0, missed: 0 }) }));

it("persists completed chunks before a later write fails and retries without duplicates", async () => {
  const csv = "latitude,longitude,acq_date,acq_time,satellite,instrument,daynight,frp\n" +
    Array.from({ length: 81 }, (_, i) => `${16 + i * 0.002},108,2026-12-11,0100,N,VIIRS,D,10`).join("\n");
  const store = new MemoryFireStore();
  const write = store.upsertDetections.bind(store);
  let calls = 0;
  const spy = vi.spyOn(store, "upsertDetections").mockImplementation(async (...args) => {
    if (++calls === 2) throw new Error("interrupted write");
    return write(...args);
  });
  const args = { store, objects: new MemoryObjectStore(), mapKey: "test", includeNoaa: false,
    fetch: (async (input) => new Response(String(input).includes("firms.modaps") ? csv : "{}")) as typeof fetch };
  await expect(runFirmsIncremental(args)).rejects.toThrow("interrupted write");
  expect(store.detections.size).toBe(40);
  spy.mockRestore();
  const retry = await runFirmsIncremental(args);
  expect(retry.inserted).toBe(41);
  expect(store.detections.size).toBe(81);
  const again = await runFirmsIncremental(args);
  expect(again.inserted).toBe(0);
});
