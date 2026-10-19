import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const cache = new Map<string, string>();

/**
 * Worker startup passes the text wrangler inlined. CLI and tests read the
 * file. A static `import "*.geojson"` crashes plain tsx.
 */
export function installBoundaryText(files: Readonly<Record<string, string>>): void {
  for (const [name, text] of Object.entries(files)) cache.set(name, text);
}

export function readBoundaryText(filename: string): string {
  const cached = cache.get(filename);
  if (cached != null) return cached;
  const path = fileURLToPath(new URL(`../../boundaries/${filename}`, import.meta.url));
  const text = readFileSync(path, "utf8");
  cache.set(filename, text);
  return text;
}
