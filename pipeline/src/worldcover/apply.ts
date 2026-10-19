import { readdirSync } from "node:fs";
import { join } from "node:path";

/** `npx wrangler` arguments for each SQL file, in name order. */
export function landcoverApplyArgs(dir: string): string[][] {
  const names = readdirSync(dir)
    .filter((name) => name.endsWith(".sql"))
    .sort();
  return names.map((name) => ["d1", "execute", "vn_wildfire", "--remote", `--file=${join(dir, name)}`]);
}
