import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import { buildFwiHistory, type HistoryDay } from "../src/backfill.ts";
import { openMeteoEnabled } from "../src/flags.ts";
import type { NoonWeather } from "../src/types.ts";

if (!openMeteoEnabled(process.env.OPEN_METEO_ENABLED)) {
  console.warn(
    JSON.stringify({
      level: "warn",
      event: "open_meteo_skipped",
      reason: "OPEN_METEO_ENABLED",
      hint: "Set OPEN_METEO_ENABLED=true to compute FWI from Open-Meteo noon files. Default is off.",
    }),
  );
} else {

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
      hint: "Write one JSON file per local day: { \"date\": \"YYYY-MM-DD\", \"cells\": [NoonWeather, ...] }. Build those from the Open-Meteo archive API (see README). This script does not call the network.",
    }),
  );
  process.exitCode = 1;
} else {
  const days: HistoryDay[] = [];
  for (const name of names.sort()) {
    const body = JSON.parse(await readFile(join(values.weather, name), "utf8")) as {
      date?: string;
      cells?: NoonWeather[];
    };
    if (!body.date || !Array.isArray(body.cells)) {
      throw new Error(`${name} must be { date, cells }`);
    }
    days.push({ date: body.date, cells: body.cells });
  }
  const { files, states } = buildFwiHistory(days);
  for (const file of files) {
    const path = join(values.out, file.relativePath);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, file.contents);
  }
  console.log(
    JSON.stringify({ level: "info", event: "fwi_history_wrote", out: values.out, days: days.length, cells: states.length }),
  );
}
}
