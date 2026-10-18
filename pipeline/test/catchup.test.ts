import { describe, expect, it, vi } from "vitest";
import { firmsAreaUrl, sourceFromFilename } from "../src/firms/catalog.ts";
import { redactFirmsKey } from "../src/log.ts";
import {
  CATCHUP_DAY_RANGE,
  areaWindows,
  catchupRange,
  countryArchiveYears,
  downloadAreaCatchup,
  isAreaSearchFallback,
  mergeFirmsCsv,
  parseAvailabilityCsv,
  productForDay,
  requestsFromAvailability,
  retryAfterMs,
} from "../src/firms/catchup.ts";

const HEADER =
  "latitude,longitude,bright_ti4,scan,track,acq_date,acq_time,satellite,instrument,confidence,version,bright_ti5,frp,daynight,type\n";
const ROW = "16.00000,108.00000,330.00,0.40,0.40,2026-01-01,0000,N,VIIRS,n,2,290.00,10.0,D,0\n";
const CSV = HEADER + ROW;

describe("2026 FIRMS area catch-up", () => {
  it("leaves 2026 country CSVs to the area API and keeps 2021–2025", () => {
    const plan = countryArchiveYears(new Date("2026-10-18T00:00:00Z"));
    expect(plan.years).toEqual([2021, 2022, 2023, 2024, 2025]);
    expect(plan.skipped).toEqual([2026]);
    expect(isAreaSearchFallback("viirs-snpp_2026_Vietnam.csv")).toBe(true);
    expect(isAreaSearchFallback("viirs-snpp-nrt_2026_Vietnam.csv")).toBe(true);
    expect(isAreaSearchFallback("viirs-snpp_2025_Vietnam.csv")).toBe(false);
    expect(isAreaSearchFallback("notes.txt")).toBe(false);
    expect(catchupRange(new Date("2025-12-31T00:00:00Z"))).toBeNull();
    expect(catchupRange(new Date("2026-10-18T12:00:00Z"))).toEqual({ from: "2026-01-01", to: "2026-10-18" });
  });

  it("splits the range into windows no longer than the area day limit", () => {
    const windows = areaWindows("2026-01-01", "2026-01-12");
    expect(windows).toEqual([
      { date: "2026-01-01", dayRange: 5 },
      { date: "2026-01-06", dayRange: 5 },
      { date: "2026-01-11", dayRange: 2 },
    ]);
    expect(windows.every((window) => window.dayRange >= 1 && window.dayRange <= CATCHUP_DAY_RANGE)).toBe(true);
    const dated = firmsAreaUrl("test-map-key", "VIIRS_SNPP_SP", windows[0].dayRange, windows[0].date);
    expect(dated).toBe(
      "https://firms.modaps.eosdis.nasa.gov/api/area/csv/test-map-key/VIIRS_SNPP_SP/102,6.5,117.5,23.5/5/2026-01-01",
    );
    expect(() => firmsAreaUrl("test-map-key", "MODIS_SP", 1, "2026/01/01")).toThrow(/YYYY-MM-DD/);
  });

  it("chooses SP or NRT from the availability CSV and never invents NOAA-21 standard processing", () => {
    const csv = [
      "Data_Source,Min_Date,Max_Date",
      "VIIRS_SNPP_SP,2012-01-20,2026-02-01",
      "VIIRS_SNPP_NRT,2026-01-20,2026-03-15",
      "VIIRS_NOAA20_SP,2018-04-01,2026-03-15",
      "VIIRS_NOAA21_NRT,2024-01-17,2026-03-15",
      "MODIS_SP,2000-11-01,2026-03-15",
    ].join("\n");
    const spans = parseAvailabilityCsv(csv);
    expect(productForDay("VIIRS_NOAA21", "2026-02-01", spans)).toBe("VIIRS_NOAA21_NRT");
    expect(spans.some((span) => span.source === "VIIRS_NOAA21_SP")).toBe(false);
    const requests = requestsFromAvailability("2026-01-30", "2026-02-03", spans);
    const snpp = requests.filter((request) => request.source.startsWith("VIIRS_SNPP"));
    expect(snpp).toEqual([
      expect.objectContaining({ source: "VIIRS_SNPP_SP", date: "2026-01-30", dayRange: 3 }),
      expect.objectContaining({ source: "VIIRS_SNPP_NRT", date: "2026-02-02", dayRange: 2 }),
    ]);
    expect(requests.some((request) => request.source === "VIIRS_NOAA21_SP")).toBe(false);
    expect(requests.some((request) => request.source === "VIIRS_NOAA21_NRT")).toBe(true);
    const withoutNoaa = requestsFromAvailability("2026-01-30", "2026-02-03", spans, false);
    expect(withoutNoaa.some((request) => request.source.includes("NOAA"))).toBe(false);
    expect(withoutNoaa.some((request) => request.source.startsWith("VIIRS_SNPP"))).toBe(true);
    expect(withoutNoaa.some((request) => request.source.startsWith("MODIS"))).toBe(true);
    expect(sourceFromFilename("viirs-snpp-nrt_2026_Vietnam.csv")).toBe("VIIRS_SNPP_NRT");
    expect(sourceFromFilename("modis-nrt_2026_Vietnam.csv")).toBe("MODIS_NRT");
    expect(retryAfterMs("12")).toBe(12_000);
    expect(retryAfterMs("9000")).toBe(600_000);
  });

  it("logs and skips when FIRMS_MAP_KEY is unset, without calling FIRMS", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const fetchImpl = vi.fn();
    const result = await downloadAreaCatchup({
      mapKey: undefined,
      now: new Date("2026-01-03T00:00:00Z"),
      fetch: fetchImpl,
      cache: { async read() { return null; }, async write() {} },
      sleep: async () => undefined,
    });
    expect(result).toEqual({ skipped: true, files: [], missing: [] });
    expect(fetchImpl).not.toHaveBeenCalled();
    const lines = warn.mock.calls.map((call) => String(call[0]));
    expect(lines.some((line) => line.includes("firms_area_catchup_skipped"))).toBe(true);
    expect(lines.some((line) => line.includes("missing_FIRMS_MAP_KEY"))).toBe(true);
    warn.mockRestore();
  });

  it("requests dated area windows from a mocked availability CSV and does not log the map key", async () => {
    const key = "secret-key-do-not-log";
    const availability = [
      "Data_Source,Min_Date,Max_Date",
      "VIIRS_SNPP_SP,2012-01-20,2026-01-02",
      "VIIRS_SNPP_NRT,2026-01-01,2026-01-03",
      "VIIRS_NOAA20_SP,2018-04-01,2026-01-03",
      "VIIRS_NOAA21_NRT,2024-01-17,2026-01-03",
      "MODIS_SP,2000-11-01,2026-01-03",
    ].join("\n");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const info = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const urls: string[] = [];
    const slept: number[] = [];
    let noaa429 = 0;
    const fetchImpl = vi.fn(async (url: string) => {
      urls.push(url);
      if (url.includes("/data_availability/")) return new Response(availability, { status: 200 });
      if (url.includes("/VIIRS_SNPP_SP/")) return new Response("missing", { status: 404 });
      if (url.includes("/VIIRS_NOAA20_SP/") && url.endsWith("/2026-01-01") && noaa429++ === 0) {
        return new Response("slow", { status: 429, headers: { "retry-after": "2" } });
      }
      return new Response(CSV, { status: 200, headers: { "content-type": "text/csv" } });
    });
    const written: string[] = [];
    const result = await downloadAreaCatchup({
      mapKey: key,
      now: new Date("2026-01-03T00:00:00Z"),
      fetch: fetchImpl as typeof fetch,
      cache: {
        async read() {
          return null;
        },
        async write(_source, date) {
          written.push(date);
        },
      },
      sleep: async (ms: number) => {
        slept.push(ms);
      },
    });
    expect(urls.some((url) => url.includes("/data_availability/csv/"))).toBe(true);
    expect(urls.some((url) => url.includes("/VIIRS_NOAA21_SP/"))).toBe(false);
    expect(urls.some((url) => url.includes("/VIIRS_NOAA21_NRT/"))).toBe(true);
    expect(urls.some((url) => url.includes("/VIIRS_SNPP_NRT/") && url.endsWith("/2026-01-01"))).toBe(true);
    expect(slept).toContain(2_000);
    expect(urls.every((url) => url.includes(`/${key}/`))).toBe(true);
    const logged = [...warn.mock.calls, ...info.mock.calls].map((call) => String(call[0])).join("\n");
    expect(logged).not.toContain(key);
    expect(redactFirmsKey(urls[0])).not.toContain(key);
    expect(logged).toContain("firms_area_fallback");
    expect(result.missing.length).toBe(0);
    const snpp = result.files.find((file) => file.name === "viirs-snpp-nrt_2026_Vietnam.csv");
    expect(snpp?.text.startsWith("latitude")).toBe(true);
    expect(snpp?.text).toContain("16.00000");
    expect(result.files.find((file) => file.name === "viirs-snpp_2026_Vietnam.csv")).toBeUndefined();
    expect(written.length).toBeGreaterThan(0);
    warn.mockRestore();
    info.mockRestore();
  });

  it("records a network error for that window and continues the rest", async () => {
    const availability = "Data_Source,Min_Date,Max_Date\nMODIS_SP,2000-01-01,2026-01-02\nVIIRS_SNPP_SP,2012-01-20,2026-01-02\n";
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const info = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const fetchImpl = vi.fn(async (url: string) => {
      if (url.includes("data_availability")) return new Response(availability);
      if (url.includes("MODIS_SP")) throw new Error("socket hang up https://firms.modaps.eosdis.nasa.gov/api/area/csv/secret-key/MODIS_SP/1");
      return new Response(CSV);
    });
    const result = await downloadAreaCatchup({
      mapKey: "secret-key",
      now: new Date("2026-01-02T00:00:00Z"),
      fetch: fetchImpl as typeof fetch,
      cache: { async read() { return null; }, async write() {} },
      sleep: async () => undefined,
    });
    expect(result.missing).toEqual([{ source: "MODIS_SP", date: "2026-01-01", day_range: 2 }]);
    expect(result.files.some((file) => file.name.startsWith("viirs-snpp_"))).toBe(true);
    const logged = [...warn.mock.calls, ...info.mock.calls].map((call) => String(call[0])).join("\n");
    expect(logged).not.toContain("secret-key");
    expect(logged).toContain("<redacted>");
    warn.mockRestore();
    info.mockRestore();
  });

  it("keeps one header when windows are merged", () => {
    expect(mergeFirmsCsv([CSV, CSV])).toBe(`${HEADER}${ROW}${ROW}`);
    expect(mergeFirmsCsv(["", "no-header\n"])).toBe("");
  });
});
