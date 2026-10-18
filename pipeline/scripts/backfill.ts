import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import { buildBackfill } from "../src/backfill.ts";
import { ARCHIVE_DATASETS } from "../src/firms/catalog.ts";
import { BACKFILL_START_YEAR, USER_AGENT } from "../src/config.ts";

const { values } = parseArgs({
  options: {
    input: { type: "string", default: "data/firms" },
    out: { type: "string", default: "out" },
    download: { type: "boolean", default: false },
    "keep-non-vegetation": { type: "boolean", default: false },
  },
});

const inputDir = values.input;
const outDir = values.out;

if (values.download) {
  await mkdir(inputDir, { recursive: true });
  const yearNow = new Date().getUTCFullYear();
  for (let year = BACKFILL_START_YEAR; year <= yearNow; year++) {
    for (const dataset of ARCHIVE_DATASETS) {
      if (!dataset.countryUrl) {
        console.log(
          JSON.stringify({
            level: "warn",
            event: "archive_not_public",
            source: dataset.id,
            year,
            note: dataset.note,
          }),
        );
        continue;
      }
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
  const inputs = await Promise.all(
    csvNames.map(async (name) => ({ name, text: await readFile(join(inputDir, name), "utf8") })),
  );
  const { files, summary } = buildBackfill(inputs, { vegetationOnly: !values["keep-non-vegetation"] });
  for (const file of files) {
    const path = join(outDir, file.relativePath);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, file.contents);
  }
  console.log(JSON.stringify({ level: "info", event: "backfill_wrote", out: outDir, ...summary }));
}
