import { createRequire } from "node:module";
import { join } from "node:path";
import { fixturePath } from "./helpers.ts";

const require = createRequire(import.meta.url);

interface ExecError {
  stdout?: string | Uint8Array;
  stderr?: string | Uint8Array;
}

interface ChildProcess {
  execFileSync: (
    file: string,
    args: readonly string[],
    options: { cwd: string; maxBuffer: number; encoding: "utf8"; env: Record<string, string> },
  ) => string;
}

interface FsSync {
  mkdtempSync(prefix: string): string;
  writeFileSync(path: string, data: string): void;
  rmSync(path: string, options: { recursive: boolean; force: boolean }): void;
}

interface Os {
  tmpdir(): string;
}

const child = require("node:child_process") as ChildProcess;
const fs = require("node:fs") as FsSync;
const os = require("node:os") as Os;

const pipelineRoot = fixturePath(".");
const wranglerBin = join(pipelineRoot, "node_modules", "wrangler", "bin", "wrangler.js");

function nodeProcess(): { execPath: string; env: Record<string, string | undefined> } {
  return (globalThis as unknown as { process: { execPath: string; env: Record<string, string | undefined> } }).process;
}

function childEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(nodeProcess().env)) {
    if (value == null) continue;
    if (key === "FIRMS_MAP_KEY" || key === "CLOUDFLARE_API_TOKEN" || key === "CLOUDFLARE_API_KEY" || key === "CF_API_TOKEN") {
      continue;
    }
    env[key] = value;
  }
  env.WRANGLER_SEND_METRICS = "false";
  env.CI = "true";
  return env;
}

export function localD1Dir(): string {
  return fs.mkdtempSync(join(os.tmpdir(), "wm5-d1-"));
}

export function removeLocalD1(persist: string): void {
  fs.rmSync(persist, { recursive: true, force: true });
}

function runWrangler(persist: string, args: readonly string[]): string {
  try {
    return child.execFileSync(nodeProcess().execPath, [wranglerBin, "d1", "execute", "vn_wildfire", "--local", `--persist-to=${persist}`, ...args], {
      cwd: pipelineRoot,
      maxBuffer: 64 * 1024 * 1024,
      encoding: "utf8",
      env: childEnv(),
    });
  } catch (error) {
    const failed = error as ExecError;
    const stderr = String(failed.stderr ?? "");
    const stdout = String(failed.stdout ?? "");
    throw new Error(`local D1 execute failed\n${stderr}\n${stdout}`);
  }
}

export function applyLocalSql(persist: string, name: string, sql: string): void {
  const path = join(persist, name);
  fs.writeFileSync(path, sql);
  runWrangler(persist, [`--file=${path}`]);
}

export function queryLocalD1(persist: string, sql: string): Record<string, unknown>[] {
  const text = runWrangler(persist, ["--json", `--command=${sql}`]);
  const start = text.indexOf("[");
  const end = text.lastIndexOf("]");
  if (start < 0 || end < start) throw new Error("local D1 did not return JSON");
  const parsed = JSON.parse(text.slice(start, end + 1)) as { results?: Record<string, unknown>[] }[];
  return parsed.flatMap((item) => item.results ?? []);
}
