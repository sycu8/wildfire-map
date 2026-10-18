import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import { provinceIndexFromGeoJson } from "../src/admin/provinces.ts";
import { buildBackfill } from "../src/backfill.ts";
import { downloadNoaaArchive } from "../src/firms/archive.ts";
import { ARCHIVE_DATASETS } from "../src/firms/catalog.ts";
import { BACKFILL_START_YEAR, USER_AGENT } from "../src/config.ts";

const { values } = parseArgs({
  options: {
    input: { type: "string", default: "data/firms" },
    out: { type: "string", default: "out" },
    download: { type: "boolean", default: false },
    "keep-non-vegetation": { type: "boolean", default: false },
    "include-noaa": { type: "boolean", default: true },
    "reset-events": { type: "boolean", default: false },
    provinces: { type: "string", default: "boundaries/vietnam_provinces_34.geojson" },
  },
});

const inputDir = values.input;
const outDir = values.out;

if (values.download) {
  await mkdir(inputDir, { recursive: true });
  const yearNow = new Date().getUTCFullYear();
  const publicDatasets = ARCHIVE_DATASETS.filter((dataset) => values["include-noaa"] || !dataset.id.includes("NOAA"));
  for (let year = BACKFILL_START_YEAR; year <= yearNow; year++) {
    for (const dataset of publicDatasets) {
      if (!dataset.countryUrl) continue;
      const url = dataset.countryUrl(year);
      const destination = join(inputDir, dataset.filename(year));
      const response = await fetch(url, { headers: { "user-agent": USER_AGENT } });
      if (!response.ok) {
        console.log(
          JSON.stringify({
            level: "warn",
            event: "archive_download_failed",
            source: dataset.id,
            year,
            status: response.status,
          }),
        );
        continue;
      }
      await writeFile(destination, Buffer.from(await response.arrayBuffer()));
      console.log(JSON.stringify({ level: "info", event: "archive_downloaded", source: dataset.id, year }));
    }
  }
  if (values["include-noaa"]) {
    const archive = await downloadNoaaArchive({
      token: process.env.EARTHDATA_TOKEN,
      yearFrom: BACKFILL_START_YEAR,
      yearTo: yearNow,
      fetch,
    });
    for (const file of archive.saved) {
      await writeFile(join(inputDir, file.filename), file.body);
    }
  } else {
    console.log(JSON.stringify({ level: "info", event: "noaa_backfill_disabled", reason: "include-noaa is false" }));
  }
}

const names = await readdir(inputDir).catch(() => [] as string[]);
const csvNames = names.filter((name) => name.toLowerCase().endsWith(".csv"));
if (csvNames.length === 0) {
  console.error(
    JSON.stringify({
      level: "error",
      event: "backfill_no_input",
      input: inputDir,
      hint: "Pass --download to fetch public VIIRS S-NPP and MODIS country CSVs, or copy Archive Download files into the input directory.",
    }),
  );
  process.exitCode = 1;
} else {
  const provincePath = values.provinces;
  const provinceText = await readFile(provincePath, "utf8").catch(() => "");
  if (!provinceText) {
    console.error(
      JSON.stringify({
        level: "error",
        event: "backfill_no_provinces",
        provinces: provincePath,
        hint: "Run npm run build-provinces to write the simplified 34-province GeoJSON.",
      }),
    );
    process.exitCode = 1;
  } else {
    const inputs = await Promise.all(
      csvNames.map(async (name) => ({ name, text: await readFile(join(inputDir, name), "utf8") })),
    );
    const provinces = provinceIndexFromGeoJson(JSON.parse(provinceText));
    const { files, summary } = buildBackfill(inputs, {
      vegetationOnly: !values["keep-non-vegetation"],
      includeNoaa: values["include-noaa"],
      provinces,
      resetEvents: values["reset-events"],
    });
    for (const file of files) {
      const path = join(outDir, file.relativePath);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, file.contents);
    }
    console.log(JSON.stringify({ level: "info", event: "backfill_wrote", out: outDir, ...summary }));
  }
}
