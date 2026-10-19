import { createHash } from "node:crypto";
import { sqlString } from "../export/sql.ts";

/** `core` is VIIRS S-NPP and MODIS. `noaa` also loads NOAA-20 and NOAA-21. */
export type BackfillLedgerMode = "core" | "noaa";

export function ledgerMode(includeNoaa: boolean): BackfillLedgerMode {
  return includeNoaa ? "noaa" : "core";
}

export interface SqlChunk {
  path: string;
  sha256: string;
}

export interface RecordedRun {
  source: string;
  detail: string | null;
  status: string;
}

export function chunkDetail(generation: string, sha256: string, mode: BackfillLedgerMode): string {
  return `${mode}:${generation}:${sha256}`;
}

/** Generation is scoped to the mode so a core load and a NOAA load cannot share a ledger key. */
export function ledgerGeneration(mode: BackfillLedgerMode, chunks: readonly SqlChunk[]): string {
  return createHash("sha256")
    .update(`${mode}\n${chunkList(chunks)}`)
    .digest("hex");
}

/**
 * Generation written before the mode prefix. A core push still matches those
 * `pipeline_runs` rows, so the same chunk list is not loaded again.
 */
export function legacyLedgerGeneration(chunks: readonly SqlChunk[]): string {
  return createHash("sha256").update(chunkList(chunks)).digest("hex");
}

function chunkList(chunks: readonly SqlChunk[]): string {
  return chunks.map((chunk) => `${chunk.path}:${chunk.sha256}`).join("\n");
}

/**
 * Stable stamp written into backfill SQL. A fresh `new Date()` would change
 * every chunk hash, so a second identical run would never skip a chunk.
 */
export const REMOTE_BACKFILL_INGESTED_AT = "2021-01-01T00:00:00.000Z";

/**
 * Detection files skip when this sha256 already succeeded in the same mode.
 * The generation prefix is optional for those files, so an unchanged
 * detection file stays skipped after a later file changes the generation.
 * A core row does not satisfy a NOAA row, or the other way around.
 * Rows from before the mode prefix (`<generation>:<sha256>`) count as core.
 *
 * Events, membership, daily stats, and the swap skip only inside this
 * mode and generation. Those files often keep the same bytes while a new
 * detection changes what they must publish, so a later backfill has to
 * apply them again. The same chunk list recorded without a mode prefix
 * still counts for a core run.
 */
export function pendingChunks(
  chunks: readonly SqlChunk[],
  generation: string,
  done: readonly RecordedRun[],
  mode: BackfillLedgerMode,
): SqlChunk[] {
  const legacy = legacyLedgerGeneration(chunks);
  return chunks.filter((chunk) => !isChunkDone(done, chunk, generation, mode, legacy));
}

export function isChunkDone(
  done: readonly RecordedRun[],
  chunk: SqlChunk,
  generation: string,
  mode: BackfillLedgerMode,
  legacyGeneration: string,
): boolean {
  const prefixed = chunkDetail(generation, chunk.sha256, mode);
  const legacyDetail = `${legacyGeneration}:${chunk.sha256}`;
  return done.some((row) => {
    if (row.status !== "ok" || row.source !== chunk.path || row.detail == null) return false;
    // Staging and the swap are per mode and generation. Detections stay skippable by hash inside the mode.
    if (!chunk.path.startsWith("sql/detections_")) {
      return row.detail === prefixed || (mode === "core" && row.detail === legacyDetail);
    }
    return row.detail === prefixed || sameModeHash(row.detail, mode, chunk.sha256);
  });
}

function sameModeHash(detail: string, mode: BackfillLedgerMode, sha256: string): boolean {
  if (detail.startsWith(`${mode}:`) && detail.endsWith(`:${sha256}`)) {
    const body = detail.slice(mode.length + 1);
    if (body === sha256 || body.endsWith(`:${sha256}`)) return true;
  }
  // Pre-mode ledger. Those loads were VIIRS S-NPP and MODIS, so NOAA must not reuse them.
  if (mode !== "core" || detail.startsWith("core:") || detail.startsWith("noaa:")) return false;
  return detail === sha256 || detail.endsWith(`:${sha256}`);
}

export function progressSql(
  chunk: SqlChunk,
  generation: string,
  started: string,
  finished: string,
  status: "ok" | "failed",
  mode: BackfillLedgerMode,
): string {
  return `INSERT INTO pipeline_runs (job, source, started_at, finished_at, status, detail)
VALUES ('backfill', ${sqlString(chunk.path)}, ${sqlString(started)}, ${sqlString(finished)}, ${sqlString(status)}, ${sqlString(chunkDetail(generation, chunk.sha256, mode))});
`;
}

export interface CoverageGap {
  source: string;
  date: string;
  day_range: number;
}

export function coverageSql(
  from: string,
  to: string,
  generation: string,
  started: string,
  finished: string,
  missing: readonly CoverageGap[] = [],
  mode: BackfillLedgerMode = "core",
): string {
  const partial = missing.length > 0;
  const detail = JSON.stringify({ from, to, partial, missing, generation, mode });
  return `INSERT INTO pipeline_runs (job, source, started_at, finished_at, status, detail)
VALUES ('backfill', 'coverage', ${sqlString(started)}, ${sqlString(finished)}, ${sqlString(partial ? "partial" : "ok")}, ${sqlString(detail)});
`;
}

/**
 * Pull the JSON array out of wrangler d1 execute --json output.
 * Wrangler pretty-prints that array (`[\n  {`), so a search for `[{` misses it.
 */
/**
 * Rows from `wrangler d1 execute --json`. Null when the output has no results
 * array, so a catalog read can fail closed instead of looking like zero tables.
 */
export function wranglerResultRows(text: string): Record<string, unknown>[] | null {
  const parsed = parseWranglerJsonArray(text);
  if (!Array.isArray(parsed)) return null;
  const rows: Record<string, unknown>[] = [];
  let sawResults = false;
  for (const item of parsed) {
    if (!item || typeof item !== "object") continue;
    const results = (item as { results?: unknown }).results;
    if (!Array.isArray(results)) continue;
    sawResults = true;
    for (const row of results) {
      if (row && typeof row === "object") rows.push(row as Record<string, unknown>);
    }
  }
  return sawResults ? rows : null;
}

export function rowsFromWranglerJson(text: string): RecordedRun[] {
  const parsed = wranglerResultRows(text);
  if (parsed == null) return [];
  const rows: RecordedRun[] = [];
  for (const row of parsed) {
    rows.push({
      source: typeof row.source === "string" ? row.source : "",
      detail: typeof row.detail === "string" ? row.detail : null,
      status: typeof row.status === "string" ? row.status : "",
    });
  }
  return rows;
}

/** First `[` whose next non-whitespace character is `{`, through the matching `]`. */
export function parseWranglerJsonArray(text: string): unknown {
  let start = -1;
  for (let index = 0; index < text.length; index++) {
    if (text[index] !== "[") continue;
    let next = index + 1;
    while (next < text.length && /\s/.test(text[next])) next++;
    if (text[next] === "{") {
      start = index;
      break;
    }
  }
  if (start < 0) return undefined;
  const end = balancedJsonEnd(text, start);
  if (end < 0) return undefined;
  try {
    return JSON.parse(text.slice(start, end));
  } catch {
    return undefined;
  }
}

function balancedJsonEnd(text: string, start: number): number {
  let depth = 0;
  let quote = false;
  let escape = false;
  for (let index = start; index < text.length; index++) {
    const char = text[index];
    if (quote) {
      if (escape) escape = false;
      else if (char === "\\") escape = true;
      else if (char === '"') quote = false;
      continue;
    }
    if (char === '"') {
      quote = true;
      continue;
    }
    if (char === "[" || char === "{") depth++;
    else if (char === "]" || char === "}") {
      depth--;
      if (depth === 0) return index + 1;
    }
  }
  return -1;
}
