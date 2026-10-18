import { describe, expect, it, vi } from "vitest";
import { firmsAreaUrl, sourceFromFilename } from "../src/firms/catalog.ts";
import {
  CATCHUP_DAY_RANGE,
  areaWindows,
  catchupRange,
  countryArchiveYears,
  downloadAreaCatchup,
  mergeFirmsCsv,
  sourcesForWindow,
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

  it("uses standard processing, and NRT as well inside the recent overlap", () => {
    expect(sourcesForWindow("2026-01-01", "2026-04-01")).toEqual([
      "VIIRS_SNPP_SP",
      "VIIRS_NOAA20_SP",
      "VIIRS_NOAA21_SP",
      "MODIS_SP",
    ]);
    expect(sourcesForWindow("2026-09-01", "2026-10-18")).toEqual([
      "VIIRS_SNPP_SP",
      "VIIRS_NOAA20_SP",
      "VIIRS_NOAA21_SP",
      "MODIS_SP",
      "VIIRS_SNPP_NRT",
      "VIIRS_NOAA20_NRT",
      "VIIRS_NOAA21_NRT",
      "MODIS_NRT",
    ]);
    expect(sourceFromFilename("viirs-snpp-nrt_2026_Vietnam.csv")).toBe("VIIRS_SNPP_NRT");
    expect(sourceFromFilename("modis-nrt_2026_Vietnam.csv")).toBe("MODIS_NRT");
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
    expect(result).toEqual({ skipped: true, files: [] });
    expect(fetchImpl).not.toHaveBeenCalled();
    const lines = warn.mock.calls.map((call) => String(call[0]));
    expect(lines.some((line) => line.includes("firms_area_catchup_skipped"))).toBe(true);
    expect(lines.some((line) => line.includes("missing_FIRMS_MAP_KEY"))).toBe(true);
    warn.mockRestore();
  });

  it("requests dated area windows and does not log the map key", async () => {
    const key = "secret-key-do-not-log";
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const info = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const urls: string[] = [];
    const fetchImpl = vi.fn(async (url: string) => {
      urls.push(url);
      if (url.includes("/VIIRS_SNPP_SP/")) return new Response("not found", { status: 404 });
      return new Response(CSV, { status: 200, headers: { "content-type": "text/csv" } });
    });
    const written: string[] = [];
    const result = await downloadAreaCatchup({
      mapKey: key,
      now: new Date("2026-03-15T00:00:00Z"),
      fetch: fetchImpl as typeof fetch,
      cache: {
        async read() {
          return null;
        },
        async write(_source, date) {
          written.push(date);
        },
      },
      sleep: async () => undefined,
    });
    expect(urls.length).toBeGreaterThan(0);
    expect(urls.every((url) => /\/([1-5])\/\d{4}-\d{2}-\d{2}$/.test(url))).toBe(true);
    expect(urls.some((url) => url.includes("/VIIRS_SNPP_SP/") && url.endsWith("/2026-01-01"))).toBe(true);
    expect(urls.some((url) => url.includes("/VIIRS_SNPP_NRT/") && url.endsWith("/2026-01-01"))).toBe(true);
    expect(urls.every((url) => url.includes(`/${key}/`))).toBe(true);
    const logged = [...warn.mock.calls, ...info.mock.calls].map((call) => String(call[0])).join("\n");
    expect(logged).not.toContain(key);
    expect(logged).toContain("firms_area_sp_missing");
    const snpp = result.files.find((file) => file.name === "viirs-snpp-nrt_2026_Vietnam.csv");
    expect(snpp?.text.startsWith("latitude")).toBe(true);
    expect(snpp?.text).toContain("16.00000");
    expect(result.files.find((file) => file.name === "viirs-snpp_2026_Vietnam.csv")).toBeUndefined();
    expect(written.length).toBeGreaterThan(0);
    warn.mockRestore();
    info.mockRestore();
  });

  it("keeps one header when windows are merged", () => {
    expect(mergeFirmsCsv([CSV, CSV])).toBe(`${HEADER}${ROW}${ROW}`);
    expect(mergeFirmsCsv(["", "no-header\n"])).toBe("");
  });
});
