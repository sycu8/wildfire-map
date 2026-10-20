import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { gzipSync } from "node:zlib";

const dist = path.resolve("dist");
const html = await readFile(path.join(dist, "index.html"), "utf8");
const refs = [...html.matchAll(/(?:src|href)="([^"]+\.js)"/g)].map((match) => match[1]);
if (html.includes("modulepreload")) {
  console.error("modulepreload would pull map code into first paint");
  process.exit(1);
}

async function staticClosure(file, seen = new Set()) {
  const key = path.resolve(file);
  if (seen.has(key)) return seen;
  seen.add(key);
  const text = (await readFile(key, "utf8")).replace(/import\s*\(/g, "");
  const specs = [
    ...text.matchAll(/from\s*"(\.\/[^"]+\.js)"/g),
    ...text.matchAll(/import\s*"(\.\/[^"]+\.js)"/g),
  ];
  for (const match of specs) {
    await staticClosure(path.join(path.dirname(key), match[1]), seen);
  }
  return seen;
}

let total = 0;
const seen = new Set();
for (const ref of refs) {
  await staticClosure(path.join(dist, ref.replace(/^\//, "")), seen);
}
for (const file of seen) {
  const size = gzipSync(await readFile(file)).length;
  total += size;
  console.log(`${path.relative(dist, file)} ${size} gzip`);
}
console.log(`initial ${total} gzip`);
const names = [...seen].join(" ");
if (/maplibre|deck|three/.test(names)) {
  console.error("map libraries are in the first-paint import graph");
  process.exit(1);
}
for (const file of seen) {
  const source = await readFile(file, "utf8");
  if (source.includes('from"three"') || source.includes("from'three'")) {
    console.error("three is in the first-paint import graph");
    process.exit(1);
  }
}
if (total > 250 * 1024) {
  console.error(`initial JS ${total} exceeds 250KB gzip`);
  process.exit(1);
}

const assets = await readdir(path.join(dist, "assets"));
for (const name of assets.filter((item) => item.endsWith(".js"))) {
  const size = gzipSync(await readFile(path.join(dist, "assets", name))).length;
  console.log(`asset ${name} ${size} gzip`);
}
