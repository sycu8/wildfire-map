import { tmpdir } from "node:os";
import { existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { fixturePath } from "./helpers.ts";

function fencedBlocks(markdown: string, lang: "bash" | "sh" | "shell"): string[] {
  const blocks: string[] = [];
  const pattern = new RegExp("```" + lang + "\\n([\\s\\S]*?)```", "g");
  let match: RegExpExecArray | null = pattern.exec(markdown);
  while (match) {
    blocks.push(match[1] ?? "");
    match = pattern.exec(markdown);
  }
  return blocks;
}

describe("docs/deploy.md bash blocks", () => {
  const deploy = readFileSync(fixturePath("../docs/deploy.md"), "utf8").replaceAll("\r\n","\n");
  const blocks = [...fencedBlocks(deploy, "bash"), ...fencedBlocks(deploy, "sh"), ...fencedBlocks(deploy, "shell")];

  it("parses every fenced bash block with bash -n", () => {
    expect(blocks.length).toBeGreaterThan(0);
    for (const block of blocks) {
      try {
        execFileSync(process.platform==="win32"&&existsSync("C:/Program Files/Git/bin/bash.exe")?"C:/Program Files/Git/bin/bash.exe":"bash", ["-n", "-c", block], {
          cwd: tmpdir(),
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
    const archive = text.indexOf('grep -q archive_download_failed out/regen.log && { echo "regenerate stopped: archive_download_failed" >&2; exit 1; }');
    const notCsv = text.indexOf(`grep '"event":"firms_area_not_csv"' out/regen.log | grep -v -q '"fallback"' && { echo "regenerate stopped: firms_area_not_csv" >&2; exit 1; }`);
    const catchAll = text.indexOf(`grep -Eq '"event":"[a-z_]*_(failed|skipped)"' out/regen.log && { echo "regenerate stopped: failure event in out/regen.log" >&2; exit 1; }`);
    const put = text.indexOf("wrangler r2 object put");
    expect(guard).toBeGreaterThanOrEqual(0);
    expect(text).toContain("set -euo pipefail");
    expect(text).not.toMatch(/^\s*set -o pipefail\s*$/m);
    const exclude = `grep -v -e '"event":"country_csv_skipped"' -e '"event":"backfill_remote_skipped"' out/regen.full.log > out/regen.log`;
    expect(text).toContain(exclude);
    expect(text.indexOf(exclude)).toBeGreaterThan(notCsv);
    expect(text.indexOf(exclude)).toBeLessThan(catchAll);
    expect(text).toContain("2>&1 | tee out/regen.log");
    expect(skipped).toBeGreaterThan(guard);
    expect(failed).toBeGreaterThan(guard);
    expect(archive).toBeGreaterThan(failed);
    expect(notCsv).toBeGreaterThan(archive);
    expect(catchAll).toBeGreaterThan(notCsv);
    expect(put).toBeGreaterThan(catchAll);
    expect(text).not.toContain('echo "$FIRMS_MAP_KEY"');
    expect(text).not.toContain("echo '$FIRMS_MAP_KEY'");
  });

  it("keeps the quiet-window paragraph and the pipeline_runs check", () => {
    expect(deploy).toContain(
      "The first export, and the first run of each d1 execute --file loop, has no measurement yet. Start it between HH:15 and HH:30 UTC (at least 2 h 15 min before the next cron). Time it. Use the first export's time for the re-check export, and each loop's own time for its second run. If a step is still running at HH+2:45 UTC, do not start the next step in this window.",
    );
    expect(deploy).toContain("the window is HH:15 to HH+2:35 UTC");
    expect(deploy).toContain(
      "SELECT job, status, finished_at FROM pipeline_runs WHERE job IN ('firms', 'fwi') AND id IN (SELECT MAX(id) FROM pipeline_runs WHERE job IN ('firms', 'fwi') GROUP BY job);",
    );
    const keyLine = 'read -rsp "FIRMS_MAP_KEY: " FIRMS_MAP_KEY && echo && export FIRMS_MAP_KEY';
    expect(deploy).toContain(keyLine);
    const keyAt = deploy.indexOf(keyLine);
    const opener = deploy.lastIndexOf("```", keyAt - 1);
    const closer = deploy.indexOf("```", keyAt);
    const keyBody = deploy.slice(deploy.indexOf("\n", opener) + 1, closer);
    expect(keyBody.trim()).toBe(keyLine);
    expect(keyBody).not.toContain("(");
    expect(deploy).toContain(
      "Run it in the same terminal, not inside ( ). It does not echo the key or write it to shell history.",
    );
    expect(deploy).not.toContain("echo \"$FIRMS_MAP_KEY\"");
  });
});
