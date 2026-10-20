import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import { buildFwiHistory, type HistoryDay } from "../src/backfill.ts";
import { parseNoonGridFile } from "../src/weather/opendata.ts";

/**
 * Steps FWI from noon JSON already on disk. Does not call the network.
 * Input is ERA5 or ECMWF noon files from `npm run fwi-open-data`.
 * A file whose source is not ECMWF IFS, ECMWF AIFS, or ERA5 is skipped.
 */

const { values } = parseArgs({
  options: {
    weather: { type: "string", default: "data/weather" },
    out: { type: "string", default: "out" },
  },
});

const names = (await readdir(values.weather).catch(() => [] as string[])).filter((name) => name.endsWith(".json"));
if (names.length === 0) {
  console.error(
    JSON.stringify({
      level: "error",
      event: "fwi_history_no_input",
      weather: values.weather,
      hint: "Write one JSON file per local day from ERA5 via npm run fwi-open-data. Shape: { date, source, attribution, cells: [NoonWeather, ...] }.",
    }),
  );
  process.exitCode = 1;
} else {
  const days: HistoryDay[] = [];
  for (const name of names.sort()) {
    const body = JSON.parse(await readFile(join(values.weather, name), "utf8"));
    const parsed = parseNoonGridFile(body);
    if (!parsed) {
      console.warn(JSON.stringify({ level: "warn", event: "fwi_history_skipped", file: name, reason: "unsupported_source" }));
      continue;
    }
    days.push({ date: parsed.date, cells: parsed.cells, source: parsed.source });
  }
  if (days.length === 0) {
    console.warn(JSON.stringify({ level: "warn", event: "fwi_history_no_days" }));
  } else {
    const { files, states } = buildFwiHistory(days);
    for (const file of files) {
      const path = join(values.out, file.relativePath);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, file.contents);
    }
    console.log(
      JSON.stringify({
        level: "info",
        event: "fwi_history_wrote",
        out: values.out,
        days: days.length,
        cells: states.length,
      }),
    );
  }
}
