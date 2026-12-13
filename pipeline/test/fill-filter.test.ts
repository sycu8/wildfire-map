import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { EXPECTED_PROVINCE_COUNT, provinceCatalogError } from "../src/boundaries/bundled.ts";
import { fixturePath } from "./helpers.ts";

const root = fixturePath(".");
const tsx = join(root, "node_modules/tsx/dist/cli.mjs");
const script = join(root, "scripts/fill-filter.ts");

function run(args: readonly string[]): string {
  return execFileSync(process.execPath, [tsx,...args], {
    cwd: root,
    env: process.env,
    encoding: "utf8",
    timeout: 60_000,
    stdio: ["ignore", "pipe", "pipe"],
  });
}

function sameBytes(left: Uint8Array, right: Uint8Array): boolean {
  if (left.byteLength !== right.byteLength) return false;
  for (let index = 0; index < left.byteLength; index += 1) {
    if (left[index] !== right[index]) return false;
  }
  return true;
}

describe("fill-filter", () => {
  it("dry-run requires exactly 36 provinces", () => {
    expect(provinceCatalogError(EXPECTED_PROVINCE_COUNT)).toBeNull();
    for (const count of [0, 34, 35, 37]) {
      expect(provinceCatalogError(count)).toBe(`province catalog must list exactly 36 provinces, got ${count}`);
    }
    expect(JSON.parse(run([script, "--dry-run"]))).toEqual({ event: "fill_filter_dry_run", provinces: 36 });
  });

  it("writes a no-op export when the database has no detections", () => {
    const dir = mkdtempSync(join(tmpdir(), "fill-filter-"));
    const dbPath = join(dir, "empty.sqlite");
    const sqlOut = join(dir, "sql");
    try {
      const db = new DatabaseSync(dbPath);
      db.exec(readFileSync(fixturePath("migrations/0001_init.sql"), "utf8"));
      db.exec(readFileSync(fixturePath("migrations/0009_filter_reason.sql"), "utf8"));
      db.close();
      const before = readFileSync(dbPath);
      const stdout = run([script, "--db", dbPath, "--sql-out", sqlOut]);
      expect(stdout).toContain('"event":"fill_filter_sql_wrote"');
      expect(stdout).toContain('"updates":0');
      const order = readFileSync(join(sqlOut, "order.txt"), "utf8").trim().split("\n");
      expect(order).toHaveLength(1);
      const sql = readFileSync(order[0] ?? "", "utf8");
      expect(sql).toContain("-- no rows");
      expect(sql).not.toMatch(/\bUPDATE\s+detections\b/);
      expect(sameBytes(readFileSync(dbPath), before)).toBe(true);
      const check = new DatabaseSync(dbPath);
      expect((check.prepare("SELECT COUNT(*) AS n FROM detections").get() as { n: number }).n).toBe(0);
      check.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
