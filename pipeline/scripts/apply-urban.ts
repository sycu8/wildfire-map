/**
 * Apply sql/urban-mask/*.sql with `wrangler d1 execute --remote`.
 *
 *   npm run urban:apply
 *   npm run urban:apply -- --apply
 *
 * Without `--apply` this only prints the commands. It does not open D1.
 */
import { spawn } from "node:child_process";
import { parseArgs } from "node:util";
import { withWranglerRetry, wranglerFailureText } from "../src/backfill/wrangler-retry.ts";
import { landcoverApplyArgs } from "../src/worldcover/apply.ts";

const { values } = parseArgs({
  options: {
    dir: { type: "string", default: "sql/urban-mask" },
    apply: { type: "boolean", default: false },
  },
});

const commands = landcoverApplyArgs(values.dir).filter((args) => !String(args.at(-1)).endsWith("counts.json"));
if (commands.length === 0) {
  console.error(`no SQL files in ${values.dir}`);
  process.exit(1);
}
for (const args of commands) {
  console.log(`npx wrangler ${args.join(" ")}`);
}
if (!values.apply) {
  console.log(JSON.stringify({ event: "urban_apply_dry_run", files: commands.length }));
  process.exit(0);
}

for (const args of commands) {
  await withWranglerRetry(() => runWrangler(args), {
    retry: true,
    onRetry: ({ attempt, delayMs }) => {
      console.log(JSON.stringify({ event: "urban_apply_retry", attempt, delayMs, file: args.at(-1) }));
    },
  });
  console.log(JSON.stringify({ event: "urban_apply_file", file: args.at(-1) }));
}
console.log(JSON.stringify({ event: "urban_apply_done", files: commands.length }));

function runWrangler(args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn("npx", ["wrangler", ...args], { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk: string) => {
      stderr += chunk;
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) {
        resolve();
        return;
      }
      reject(new Error(wranglerFailureText({ stdout, stderr, message: `wrangler exited ${code}` })));
    });
  });
}
