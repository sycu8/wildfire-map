import { afterEach, describe, expect, it, vi } from "vitest";
import { parseFirmsCsv } from "../src/firms/parse.ts";
import { fetchFirmsAreaCsv } from "../src/firms/fetch.ts";
import { runFirmsIncremental } from "../src/jobs/firms.ts";
import { MemoryFireStore, MemoryObjectStore } from "../src/store/memory.ts";
import { pipelineRunOutcome } from "../src/store/runs.ts";

const header = "latitude,longitude,acq_date,acq_time,satellite,instrument,daynight,frp";
const valid = ["16", "108", "2024-02-29", "0", "N", "VIIRS", "D", "10"];

afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe("FIRMS input integrity", () => {
  it.each([
    [0, ""], [1, " "], [2, "2023-02-29"], [2, "2024-04-31"], [2, "2024-13-01"],
    [3, ""], [3, "2400"], [3, "1260"],
  ])("rejects malformed required field %s=%s", (index, value) => {
    const row = [...valid];
    row[Number(index)] = String(value);
    const parsed = parseFirmsCsv(`${header}\n${row.join(",")}`, "VIIRS_SNPP_NRT");
    expect(parsed.detections).toHaveLength(0);
    expect(parsed.rejected).toHaveLength(1);
  });

  it("accepts leap days, explicit zero coordinates, and zero-padded UTC times", () => {
    const row = [...valid]; row[0] = "0"; row[1] = "0";
    expect(parseFirmsCsv(`${header}\n${row.join(",")}`, "VIIRS_SNPP_NRT").detections[0])
      .toMatchObject({ lat: 0, lon: 0, acq_datetime_utc: "2024-02-29T00:00:00Z" });
  });

  it("rejects truncated and extra-column records", () => {
    for (const row of [valid.slice(0, -1), [...valid, "extra"]]) {
      expect(parseFirmsCsv(`${header}\n${row.join(",")}`, "VIIRS_SNPP_NRT").rejected).toHaveLength(1);
    }
  });
});

describe("FIRMS upstream failures", () => {
  it("accepts a valid header-only CSV as a successful zero-detection response", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(header));
    expect(await fetchFirmsAreaCsv(fetcher, "secret", "VIIRS_SNPP_NRT", 1)).toBe(header);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("retries transient HTTP failures but preserves permanent HTTP errors", async () => {
    vi.useFakeTimers();
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response("unavailable", { status: 503, headers: { "retry-after": "999999" } }))
      .mockResolvedValueOnce(new Response("rate limited", { status: 429, headers: { "retry-after": "0" } }))
      .mockResolvedValueOnce(new Response(header));
    const result = fetchFirmsAreaCsv(fetcher, "secret", "VIIRS_SNPP_NRT", 1);
    await vi.runAllTimersAsync();
    expect(await result).toBe(header);
    expect(fetcher).toHaveBeenCalledTimes(3);
    const unauthorized = vi.fn<typeof fetch>().mockResolvedValue(new Response("secret", { status: 401 }));
    await expect(fetchFirmsAreaCsv(unauthorized, "secret", "VIIRS_SNPP_NRT", 1)).rejects.toThrow("HTTP 401");
    expect(unauthorized).toHaveBeenCalledTimes(1);
  });

  it.each(["<html>secret</html>", "Invalid MAP_KEY: secret", ""])("does not mistake HTTP 200 error text for empty coverage", async (body) => {
    vi.useFakeTimers();
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => new Response(body));
    const result = fetchFirmsAreaCsv(fetcher, "secret", "VIIRS_SNPP_NRT", 1);
    const assertion = expect(result).rejects.toThrow("invalid response or network failure");
    await vi.runAllTimersAsync();
    await assertion;
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it("aborts hanging requests and redacts network errors containing the map key", async () => {
    vi.useFakeTimers();
    const fetcher = vi.fn<typeof fetch>().mockImplementation((_url, init) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new Error("request URL contains secret")));
    }));
    const result = fetchFirmsAreaCsv(fetcher, "secret", "VIIRS_SNPP_NRT", 1);
    const assertion = expect(result).rejects.toThrow("invalid response or network failure");
    await vi.runAllTimersAsync();
    await assertion;
    expect(fetcher).toHaveBeenCalledTimes(3);
    await result.catch((error: Error) => expect(error.message).not.toContain("secret"));
  });

  it("keeps a partial-source run out of successful freshness and leaves exports untouched on total failure", async () => {
    const store = new MemoryFireStore();
    const objects = new MemoryObjectStore();
    const fetcher: typeof fetch = async (url) => String(url).includes("MODIS_NRT")
      ? new Response("unauthorized", { status: 401 }) : new Response(header);
    const partial = await runFirmsIncremental({ store, objects, fetch: fetcher, mapKey: "secret", includeNoaa: false });
    expect(pipelineRunOutcome(partial)).toMatchObject({ status: "partial" });
    expect(partial.sourcesFailed).toEqual(["MODIS_NRT"]);
    const before = [...objects.objects];
    await expect(runFirmsIncremental({ store, objects, fetch: async () => new Response("bad", { status: 401 }), mapKey: "secret" }))
      .rejects.toThrow("all FIRMS sources failed");
    expect([...objects.objects]).toEqual(before);
  });

  it("reports skipped and incomplete weather runs truthfully", () => {
    expect(pipelineRunOutcome({ skipped: true, reason: "no_usable_weather" })).toEqual({ status: "skipped", detail: "no_usable_weather" });
    expect(pipelineRunOutcome({ skipped_gap: 2 })).toMatchObject({ status: "partial" });
    expect(pipelineRunOutcome({ sourcesFailed: [], skipped_gap: 0 })).toEqual({ status: "ok", detail: null });
    expect(pipelineRunOutcome({ fetched: 10, keyword: 1, matched: 0, stored: 0, clusters: 4 })).toEqual({
      status: "ok",
      detail: "fetched=10 matched=0 stored=0 keyword=1 clusters=4",
    });
    expect(pipelineRunOutcome({ sourcesFailed: ["MODIS_NRT"], fetched: 1, matched: 0, stored: 0 }).status).toBe("partial");
  });
});
