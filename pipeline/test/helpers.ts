import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Detection } from "../src/types.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

export function readFixture(path: string): string {
  return readFileSync(join(root, path), "utf8");
}

export function fixturePath(path: string): string {
  return join(root, path);
}

export function detection(overrides: Partial<Detection> & Pick<Detection, "id" | "acq_datetime_utc" | "lat" | "lon">): Detection {
  return {
    satellite: "N",
    instrument: "VIIRS",
    frp: 1,
    confidence: "n",
    brightness: 300,
    daynight: "D",
    source: "VIIRS_SNPP_SP",
    type: 0,
    scan: 0.4,
    track: 0.4,
    version: "2",
    brightness_2: 290,
    ...overrides,
  };
}
