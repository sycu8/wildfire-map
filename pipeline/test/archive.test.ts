import { describe, expect, it, vi } from "vitest";
import { downloadNoaaArchive, earthdataHeaders, looksLikeFirmsCsv, noaaArchiveTargets } from "../src/firms/archive.ts";

describe("FIRMS Earthdata archive", () => {
  it("asks for NOAA-20 from 2021 and NOAA-21 from 2024", () => {
    const targets = noaaArchiveTargets(2021, 2024);
    const names = targets.map((item) => item.filename);
    expect(names).toContain("viirs-noaa20_2021_Vietnam.csv");
    expect(names).toContain("viirs-noaa20_2024_Vietnam.csv");
    expect(names).toContain("viirs-noaa21_2024_Vietnam.csv");
    expect(names).not.toContain("viirs-noaa21_2021_Vietnam.csv");
    expect(targets[0]?.url).not.toContain("token");
  });

  it("skips without calling the network when EARTHDATA_TOKEN is missing", async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const result = await downloadNoaaArchive({ token: "  ", yearFrom: 2024, yearTo: 2024, fetch: fetchImpl });
      expect(result.skipped).toBe(true);
      expect(result.reason).toBe("missing_EARTHDATA_TOKEN");
      expect(fetchImpl).not.toHaveBeenCalled();
      expect(warn.mock.calls.map((call) => String(call[0])).join("\n")).toContain("missing_EARTHDATA_TOKEN");
    } finally {
      warn.mockRestore();
    }
  });

  it("sends the token as a bearer header and keeps a CSV", async () => {
    const csv = "latitude,longitude\n16,108\n";
    const seen: { url: string; authorization: string | null }[] = [];
    const fetchImpl: typeof fetch = async (input, init) => {
      const headers = new Headers(init?.headers);
      seen.push({ url: String(input), authorization: headers.get("authorization") });
      return new Response(csv, { status: 200 });
    };
    const info = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      const result = await downloadNoaaArchive({
        token: "earthdata-test-token",
        yearFrom: 2024,
        yearTo: 2024,
        fetch: fetchImpl,
      });
      expect(result.skipped).toBe(false);
      expect(result.saved.map((file) => file.filename).sort()).toEqual([
        "viirs-noaa20_2024_Vietnam.csv",
        "viirs-noaa21_2024_Vietnam.csv",
      ]);
      expect(seen).toHaveLength(2);
      expect(seen.every((call) => call.authorization === "Bearer earthdata-test-token")).toBe(true);
      expect(seen.every((call) => !call.url.includes("earthdata-test-token"))).toBe(true);
      expect(info.mock.calls.map((call) => String(call[0])).join("\n")).not.toContain("earthdata-test-token");
      expect(earthdataHeaders("earthdata-test-token").Authorization).toBe("Bearer earthdata-test-token");
      expect(looksLikeFirmsCsv(csv)).toBe(true);
      expect(looksLikeFirmsCsv("<html>login</html>")).toBe(false);
    } finally {
      info.mockRestore();
    }
  });
});
