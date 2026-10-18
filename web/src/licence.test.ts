import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const banned = ["eo", "xcloudless"].join("");
const bannedHost = ["tiles.maps.", "eo", "x.at"].join("");

test("source, readme, and docs do not name the removed mosaic", async () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
  const files = [
    ...(await walk(path.join(root, "web/src"))),
    ...(await walk(path.join(root, "web/scripts"))),
    ...(await walk(path.join(root, "web/tests"))),
    ...(await walk(path.join(root, "web/public"))),
    ...(await walk(path.join(root, "docs"))),
    ...(await walk(path.join(root, "basemap"))),
    ...(await walk(path.join(root, ".github"))),
    path.join(root, "README.md"),
    path.join(root, "web/index.html"),
  ];
  const hits: string[] = [];
  for (const file of files) {
    if (!/\.(ts|tsx|css|html|md|yml|yaml|mjs|json|txt|py)$/.test(file)) continue;
    const text = await readFile(file, "utf8");
    const lower = text.toLowerCase();
    if (lower.includes(banned) || lower.includes(bannedHost)) hits.push(path.relative(root, file));
  }
  assert.deepEqual(hits, []);
});

async function walk(dir: string): Promise<string[]> {
  const out: string[] = [];
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name === "node_modules" || entry.name === "dist" || entry.name === "terrain") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await walk(full)));
    else out.push(full);
  }
  return out;
}
