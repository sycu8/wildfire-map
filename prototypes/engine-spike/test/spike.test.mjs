import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { test } from "node:test";
import { pointInMask } from "../src/mask.js";
import { generateSynthetic } from "../src/synth.js";
import data from "../public/data/firms-vietnam.json" with { type: "json" };

test("real VIIRS sample sits inside the Vietnam mask", () => {
  assert.ok(data.count > 50, "expected a real FIRMS sample");
  assert.equal(data.points.length, data.count);
  for (const point of data.points) {
    assert.equal(point.source, "viirs");
    assert.equal(pointInMask(point.lon, point.lat, data.mask), true);
    assert.ok(point.frp >= 0);
    assert.ok(point.t >= data.window.startMs && point.t <= data.window.endMs);
  }
  assert.ok(data.incident.polygon.length >= 3);
  assert.ok(data.incident.path.length >= 2);
  assert.match(data.incident.noteEn, /not a dNBR/i);
  assert.match(data.boundary, /Hoàng Sa/);
});

test("synthetic points are deterministic and labelled", () => {
  const a = generateSynthetic(data.mask, 40, 7, data.window.startMs, data.window.endMs);
  const b = generateSynthetic(data.mask, 40, 7, data.window.startMs, data.window.endMs);
  assert.deepEqual(a, b);
  for (const point of a) {
    assert.equal(point.source, "synthetic");
    assert.equal(pointInMask(point.lon, point.lat, data.mask), true);
  }
});

test("source does not call Cesium ion or Esri imagery", async () => {
  const files = [];
  async function walk(dir) {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      if (entry.name === "node_modules" || entry.name === "dist" || entry.name === "terrain" || entry.name === ".git" || entry.name === "test") continue;
      const path = `${dir}/${entry.name}`;
      if (entry.isDirectory()) await walk(path);
      else if (/\.(js|mjs|html|css|jsonc|yml|md)$/.test(entry.name)) files.push(path);
    }
  }
  await walk(".");
  const banned = [
    /IonImagery/i,
    /createWorldTerrain/,
    /createWorldImagery/,
    /api\.cesium\.com/,
    /arcgisonline\.com/,
    /eyJhbGciOi/,
  ];
  for (const file of files) {
    const text = await readFile(file, "utf8");
    for (const pattern of banned) {
      assert.equal(pattern.test(text), false, `${file} matched ${pattern}`);
    }
  }
});

test("wrangler is static assets only and this prototype is not the production deploy", async () => {
  await assert.rejects(readFile("wrangler.jsonc", "utf8"));
  const wrangler = await readFile("wrangler.jsonc.not-deployed", "utf8");
  assert.match(wrangler, /"directory": "\.\/dist"/);
  assert.doesNotMatch(wrangler, /"d1_databases"|"r2_buckets"|"kv_namespaces"|"routes"|"secrets"/);
  assert.doesNotMatch(wrangler, /firetrace\.orangecloud\.vn/);
  const deploy = await readFile("../../.github/workflows/deploy.yml", "utf8");
  assert.match(deploy, /working-directory: pipeline/);
  assert.doesNotMatch(deploy, /firetrace-engine-spike/);
});
