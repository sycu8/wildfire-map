import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import { buildFwiHistory, type HistoryDay } from "../src/backfill.ts";
import { openMeteoEnabled } from "../src/flags.ts";
import { parseNoonGridFile } from "../src/weather/opendata.ts";
import type { NoonWeather } from "../src/types.ts";

/**
 * Steps FWI from noon JSON already on disk. Does not call the network.
 * Default input is ERA5 (or ECMWF) noon files from `npm run fwi-open-data`.
 * A file with source "open_meteo" is skipped unless OPEN_METEO_ENABLED=true,
 * because the hosted Open-Meteo API is non-commercial.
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
  const allowOpenMeteo = openMeteoEnabled(process.env.OPEN_METEO_ENABLED);
  const days: HistoryDay[] = [];
  for (const name of names.sort()) {
    const body = JSON.parse(await readFile(join(values.weather, name), "utf8")) as {
      date?: string;
      cells?: NoonWeather[];
      source?: string;
    };
    const parsed = parseNoonGridFile(body);
    const source = parsed?.source ?? (body.source === "open_meteo" ? "open_meteo" : "era5");
    if (source === "open_meteo" && !allowOpenMeteo) {
      console.warn(
        JSON.stringify({
          level: "warn",
          event: "open_meteo_skipped",
          file: name,
          reason: "OPEN_METEO_ENABLED",
          hint: "The hosted Open-Meteo API is non-commercial. Leave this file out, or set OPEN_METEO_ENABLED=true for a deployment allowed to use it. Self-hosting is AGPL.",
        }),
      );
      continue;
    }
    if (!body.date || !Array.isArray(body.cells)) {
      throw new Error(`${name} must be { date, cells }`);
    }
    days.push({ date: body.date, cells: body.cells });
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
