import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { fixturePath } from "./helpers.ts";

function bashBlocks(markdown: string): string[] {
  const blocks: string[] = [];
  const pattern = /```bash\n([\s\S]*?)```/g;
  let match: RegExpExecArray | null = pattern.exec(markdown);
  while (match) {
    blocks.push(match[1] ?? "");
    match = pattern.exec(markdown);
  }
  return blocks;
}

describe("docs/deploy.md bash blocks", () => {
  const blocks = bashBlocks(readFileSync(fixturePath("../docs/deploy.md"), "utf8"));

  it("parses every fenced bash block with bash -n", () => {
    expect(blocks.length).toBeGreaterThan(0);
    for (const block of blocks) {
      try {
        execFileSync("bash", ["-n", "-c", block], {
          cwd: "/tmp",
          env: process.env,
          encoding: "utf8",
          timeout: 5000,
          stdio: ["ignore", "pipe", "pipe"],
        });
      } catch (error) {
        const detail = error instanceof Error ? error.message : "bash -n failed";
        throw new Error(`${detail}\n--- block ---\n${block}`);
      }
    }
  });

  it("refuses a partial tile tree before any r2 put", () => {
    const regen = blocks.find((block) => block.includes("npm run backfill:remote"));
    expect(regen).toBeTruthy();
    const text = regen ?? "";
    const guard = text.indexOf('"${FIRMS_MAP_KEY:?set FIRMS_MAP_KEY first}"');
    const skipped = text.indexOf("firms_area_catchup_skipped");
    const failed = text.indexOf("firms_area_failed");
    const put = text.indexOf("wrangler r2 object put");
    expect(guard).toBeGreaterThanOrEqual(0);
    expect(text).toContain("set -o pipefail");
    expect(text).toContain("2>&1 | tee out/regen.log");
    expect(skipped).toBeGreaterThan(guard);
    expect(failed).toBeGreaterThan(guard);
    expect(put).toBeGreaterThan(skipped);
    expect(put).toBeGreaterThan(failed);
    expect(text).not.toContain('echo "$FIRMS_MAP_KEY"');
    expect(text).not.toContain("echo '$FIRMS_MAP_KEY'");
  });
});
