import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ARCHIVE_DATASETS, firmsAreaUrl, sourceFromFilename, yearFromFilename } from "../src/firms/catalog.ts";
import { parseFirmsCsv } from "../src/firms/parse.ts";
import { buildBackfill } from "../src/backfill.ts";
import { fixturePath, readFixture } from "./helpers.ts";

describe("FIRMS archive catalog", () => {
  it("points S-NPP and MODIS at the public country CSVs and leaves NOAA to the archive tool", () => {
    const snpp = ARCHIVE_DATASETS.find((dataset) => dataset.id === "VIIRS_SNPP_SP");
    const modis = ARCHIVE_DATASETS.find((dataset) => dataset.id === "MODIS_SP");
    const noaa20 = ARCHIVE_DATASETS.find((dataset) => dataset.id === "VIIRS_NOAA20_SP");
    const noaa21 = ARCHIVE_DATASETS.find((dataset) => dataset.id === "VIIRS_NOAA21_SP");
    expect(snpp?.countryUrl?.(2023)).toBe(
      "https://firms.modaps.eosdis.nasa.gov/data/country/viirs-snpp/2023/viirs-snpp_2023_Vietnam.csv",
    );
    expect(modis?.countryUrl?.(2023)).toBe(
      "https://firms.modaps.eosdis.nasa.gov/data/country/modis/2023/modis_2023_Vietnam.csv",
    );
    expect(noaa20?.countryUrl).toBeNull();
    expect(noaa21?.countryUrl).toBeNull();
  });

  it("recognises the four archive filenames", () => {
    expect(sourceFromFilename("viirs-snpp_2024_Vietnam.csv")).toBe("VIIRS_SNPP_SP");
    expect(sourceFromFilename("modis_2021_Vietnam.csv")).toBe("MODIS_SP");
    expect(sourceFromFilename("viirs-noaa20_2024_Vietnam.csv")).toBe("VIIRS_NOAA20_SP");
    expect(sourceFromFilename("viirs-noaa21_2024_Vietnam.csv")).toBe("VIIRS_NOAA21_SP");
    expect(sourceFromFilename("notes.txt")).toBeNull();
    expect(yearFromFilename("modis_2025_Vietnam.csv")).toBe(2025);
  });

  it("builds an area URL for the Vietnam bbox without logging the key", () => {
    const url = firmsAreaUrl("test-map-key", "VIIRS_SNPP_NRT");
    expect(url).toContain("/test-map-key/VIIRS_SNPP_NRT/102,6.5,117.5,23.5/2");
    expect(firmsAreaUrl("test-map-key", "VIIRS_SNPP_NRT", 1)).toContain("/102,6.5,117.5,23.5/1");
    expect(() => firmsAreaUrl("", "MODIS_NRT")).toThrow(/FIRMS_MAP_KEY/);
    expect(firmsAreaUrl("test-map-key", "MODIS_NRT", 9)).toContain("/5");
  });
});

describe("FIRMS CSV parser", () => {
  it("parses the sample VIIRS and MODIS files and applies the vegetation filter", () => {
    const viirs = parseFirmsCsv(readFixture("fixtures/firms/viirs-snpp_2024_Vietnam.csv"), "VIIRS_SNPP_SP");
    expect(viirs.droppedNonVegetation).toBe(2);
    expect(viirs.rejected).toHaveLength(1);
    expect(viirs.duplicates).toBe(1);
    expect(viirs.detections).toHaveLength(3);
    const kept = viirs.detections[0];
    expect(kept.satellite).toBe("N");
    expect(kept.instrument).toBe("VIIRS");
    expect(kept.acq_datetime_utc).toBe("2024-03-01T00:00:00Z");
    expect(kept.confidence).toBe("n");
    expect(kept.brightness).toBe(330);
    expect(kept.daynight).toBe("D");
    expect(kept.frp).toBe(10);
    expect(kept.type).toBe(0);
    expect(kept.source).toBe("VIIRS_SNPP_SP");

    const modis = parseFirmsCsv(readFixture("fixtures/firms/modis_2024_Vietnam.csv"), "MODIS_SP");
    expect(modis.detections.map((row) => row.satellite).sort()).toEqual(["Aqua", "Terra"]);
    expect(modis.detections[0].confidence).toBe("80");
    expect(modis.detections[0].brightness).toBe(325);
  });

  it("keeps non-vegetation rows when the filter is off", () => {
    const parsed = parseFirmsCsv(readFixture("fixtures/firms/viirs-snpp_2024_Vietnam.csv"), "VIIRS_SNPP_SP", {
      vegetationOnly: false,
    });
    expect(parsed.droppedNonVegetation).toBe(0);
    expect(parsed.detections.some((row) => row.type === 2)).toBe(true);
  });
});

describe("offline backfill", () => {
  it("clusters the committed samples into stable events and SQL", () => {
    const names = [
      "fixtures/firms/viirs-snpp_2024_Vietnam.csv",
      "fixtures/firms/modis_2024_Vietnam.csv",
      "fixtures/firms/viirs-noaa20_2024_Vietnam.csv",
      "fixtures/firms/viirs-noaa21_2024_Vietnam.csv",
    ];
    const inputs = names.map((name) => ({ name, text: readFileSync(fixturePath(name), "utf8") }));
    const { summary, files } = buildBackfill(inputs, { ingestedAt: "2026-10-18T00:00:00.000Z" });
    expect(summary.detections).toBe(7);
    expect(summary.events).toBe(4);
    expect(summary.skippedFiles).toEqual([]);
    const main = summary.files.find((file) => file.source === "VIIRS_SNPP_SP");
    expect(main?.droppedNonVegetation).toBe(2);
    expect(files.some((file) => file.relativePath.startsWith("sql/detections_"))).toBe(true);
    expect(files.some((file) => file.relativePath === "r2/fires/geojson/years/2024.geojson")).toBe(true);
    expect(files.some((file) => file.relativePath.startsWith("r2/fires/geojson/events/evt_"))).toBe(true);
    expect(files.some((file) => file.relativePath.includes("/tiles/2024/"))).toBe(true);
    const again = buildBackfill(inputs, { ingestedAt: "2026-10-18T00:00:00.000Z" });
    const ids = (result: typeof summary) => result.files.map((file) => file.kept);
    expect(ids(again.summary)).toEqual(ids(summary));
    const eventKeys = files.filter((file) => file.relativePath.includes("/events/")).map((file) => file.relativePath).sort();
    const eventKeysAgain = again.files
      .filter((file) => file.relativePath.includes("/events/"))
      .map((file) => file.relativePath)
      .sort();
    expect(eventKeysAgain).toEqual(eventKeys);
  });

  it("leaves NOAA files out when includeNoaa is false", () => {
    const names = [
      "fixtures/firms/viirs-snpp_2024_Vietnam.csv",
      "fixtures/firms/modis_2024_Vietnam.csv",
      "fixtures/firms/viirs-noaa20_2024_Vietnam.csv",
      "fixtures/firms/viirs-noaa21_2024_Vietnam.csv",
    ];
    const inputs = names.map((name) => ({ name, text: readFileSync(fixturePath(name), "utf8") }));
    const { summary } = buildBackfill(inputs, { includeNoaa: false, ingestedAt: "2026-10-18T00:00:00.000Z" });
    expect(summary.skippedFiles.sort()).toEqual([
      "fixtures/firms/viirs-noaa20_2024_Vietnam.csv",
      "fixtures/firms/viirs-noaa21_2024_Vietnam.csv",
    ]);
    expect(summary.detections).toBe(5);
  });
});
