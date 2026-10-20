import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import { buildFwiHistory, type HistoryDay } from "../src/backfill.ts";
import type { NoonWeather } from "../src/types.ts";
import { VIETNAM_GRID } from "../src/weather/grid.ts";
import {
  ecmwfOpenDataGribUrl,
  ecmwfOpenDataIndexUrl,
  ERA5_DATASET,
  ERA5_DATASET_URL,
  noonGridFile,
  noonSeriesFromOpenData,
  type OpenDataCell,
  type OpenDataSample,
  type WeatherSource,
} from "../src/weather/opendata.ts";

/**
 * Offline FWI inputs from ECMWF open data (IFS or AIFS, forecast) and ERA5
 * (history). GRIB is not decoded here and not decoded in the Worker.
 *
 * Input directory holds decoded JSON, one file per run:
 * { "source": "ecmwf_ifs" | "ecmwf_aifs" | "era5", "cells": [{ "lat", "lon", "samples": [OpenDataSample] }] }
 *
 * `scripts/decode_opendata.py` writes that JSON when eccodes/cfgrib and, for
 * ERA5, a CDS key are available. This script only reads the JSON.
 */

const { values } = parseArgs({
  options: {
    input: { type: "string", default: "data/ecmwf" },
    out: { type: "string", default: "out" },
    fwi: { type: "boolean", default: true },
  },
});

const example = ecmwfOpenDataIndexUrl({ model: "ifs", date: "20261017", hour: "00", stepHours: 3 });
const exampleGrib = ecmwfOpenDataGribUrl({ model: "ifs", date: "20261017", hour: "00", stepHours: 3 });
const names = (await readdir(values.input).catch(() => [] as string[])).filter((name) => name.endsWith(".json"));

if (names.length === 0) {
  console.warn(
    JSON.stringify({
      level: "warn",
      event: "fwi_open_data_no_input",
      input: values.input,
      ifs_index_example: example,
      ifs_grib_example: exampleGrib,
      aifs_model: "aifs-single",
      era5_dataset: ERA5_DATASET,
      era5_url: ERA5_DATASET_URL,
      era5_key: "CDSAPI_KEY or CDS_API_KEY. Missing key skips ERA5. ECMWF open data needs no key.",
      hint: "Decode GRIB with scripts/decode_opendata.py (needs cfgrib), then re-run. The Worker reads weather/noon/{day}.json from R2 and does not fetch GRIB.",
    }),
  );
} else {
  const byDay = new Map<string, { source: WeatherSource; cells: NoonWeather[] }>();
  for (const name of names.sort()) {
    const body = JSON.parse(await readFile(join(values.input, name), "utf8")) as {
      source?: WeatherSource;
      cells?: OpenDataCell[];
    };
    const source = body.source;
    if (source !== "ecmwf_ifs" && source !== "ecmwf_aifs" && source !== "era5") {
      throw new Error(`${name} source must be ecmwf_ifs, ecmwf_aifs, or era5`);
    }
    if (!Array.isArray(body.cells)) throw new Error(`${name} is missing cells`);
    for (const cell of body.cells) {
      for (const noon of noonSeriesFromOpenData({ lat: cell.lat, lon: cell.lon, samples: cell.samples as OpenDataSample[] })) {
        const slot = byDay.get(noon.date) ?? { source, cells: [] };
        if (slot.source !== source) {
          throw new Error(`mixed weather sources on ${noon.date}: ${slot.source} and ${source}`);
        }
        slot.cells.push(noon);
        byDay.set(noon.date, slot);
      }
    }
  }

  const history: HistoryDay[] = [];
  for (const [date, slot] of [...byDay.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const file = noonGridFile(date, slot.source, slot.cells);
    const path = join(values.out, "r2", `weather/noon/${date}.json`);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, `${JSON.stringify(file)}\n`);
    history.push({ date, cells: slot.cells });
  }

  const coverage = [...byDay.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, slot]) => ({ date, cells: slot.cells.length, source: slot.source }));
  let carriedGaps = 0;
  if (values.fwi && history.length > 0) {
    const kind = history.every((day) => byDay.get(day.date)?.source === "era5") ? "era5" : "forecast";
    const built = buildFwiHistory(history, { kind });
    carriedGaps = built.carriedGaps;
    for (const file of built.files) {
      if (file.relativePath.startsWith("r2/weather/noon/")) continue;
      const path = join(values.out, file.relativePath);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, file.contents);
    }
  }

  console.log(
    JSON.stringify({
      level: "info",
      event: "fwi_open_data_wrote",
      out: values.out,
      days: byDay.size,
      grid_cells: VIETNAM_GRID.length,
      coverage,
      carried_gaps: carriedGaps,
      ifs_index_example: example,
    }),
  );
}
