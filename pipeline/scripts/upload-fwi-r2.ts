import { spawn } from "node:child_process";
import { readdir } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { r2Keys } from "../src/export/keys.ts";

/**
 * Copy noon weather and FWI grid JSON into the live R2 bucket.
 *
 * Dry run unless UPLOAD_FWI_R2=1. The GitHub Action sets that only when
 * the workflow input upload_r2 is true. Writing the bucket needs Cuong's OK.
 * This script does not create a bucket and does not print secrets.
 *
 *   npx tsx scripts/upload-fwi-r2.ts out/r2
 */

const root = process.argv[2] ?? "out/r2";
const bucket = process.env.FWI_R2_BUCKET ?? "vn-wildfire-assets";
const armed = process.env.UPLOAD_FWI_R2 === "1";
const files = await walk(root);
const selected: { file: string; key: string }[] = [];

for (const file of files) {
  const key = relative(root, file).split(sep).join("/");
  if (!r2Keys.isFwiUploadKey(key)) {
    console.log(JSON.stringify({ level: "info", event: "fwi_upload_skip", key }));
    continue;
  }
  selected.push({ file, key });
}

if (selected.length === 0) {
  console.error(JSON.stringify({ level: "error", event: "fwi_upload_empty", root }));
  process.exit(1);
}

if (!armed) {
  console.log(
    JSON.stringify({
      level: "info",
      event: "fwi_upload_dry_run",
      count: selected.length,
      keys: selected.map((item) => item.key),
      hint: "Set UPLOAD_FWI_R2=1 to write the live bucket. That write needs Cuong's OK.",
    }),
  );
  process.exit(0);
}

if (!process.env.CLOUDFLARE_API_TOKEN && process.env.FWI_WRANGLER_OAUTH !== "1") {
  console.error(JSON.stringify({ level: "error", event: "fwi_upload_refused", reason: "Use CLOUDFLARE_API_TOKEN or set FWI_WRANGLER_OAUTH=1 for an existing Wrangler login" }));
  process.exit(1);
}

// Publish weather inputs before the derived forecast objects.
selected.sort((a, b) => Number(!a.key.startsWith("weather/")) - Number(!b.key.startsWith("weather/")) || a.key.localeCompare(b.key));
for (const item of selected) {
  const destination = `${bucket}/${item.key}`;
  console.log(JSON.stringify({ level: "info", event: "fwi_upload_put", key: item.key }));
  await run(process.execPath, [
    fileURLToPath(new URL("../node_modules/wrangler/bin/wrangler.js", import.meta.url)),
    "r2",
    "object",
    "put",
    destination,
    `--file=${item.file}`,
    "--remote",
    "--content-type=application/json",
  ]);
}

console.log(JSON.stringify({ level: "info", event: "fwi_upload_done", count: selected.length }));

async function walk(dir: string): Promise<string[]> {
  const found: string[] = [];
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return found;
  }
  for (const entry of entries) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) found.push(...(await walk(path)));
    else if (entry.isFile()) found.push(path);
  }
  return found;
}

function run(command: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: "inherit", shell: false });
    child.on("error", reject);
    child.on("exit", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${command} exited ${code ?? "unknown"}`));
    });
  });
}
