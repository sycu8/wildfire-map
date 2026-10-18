import { sqlString } from "../export/sql.ts";

export interface SqlChunk {
  path: string;
  sha256: string;
}

export interface RecordedRun {
  source: string;
  detail: string | null;
  status: string;
}

export function chunkDetail(generation: string, sha256: string): string {
  return `${generation}:${sha256}`;
}

/** A chunk is done only for this generation and this file hash. A new SQL set runs again. */
export function pendingChunks(
  chunks: readonly SqlChunk[],
  generation: string,
  done: readonly RecordedRun[],
): SqlChunk[] {
  return chunks.filter((chunk) => !isChunkDone(done, chunk, generation));
}

export function isChunkDone(done: readonly RecordedRun[], chunk: SqlChunk, generation: string): boolean {
  const detail = chunkDetail(generation, chunk.sha256);
  return done.some((row) => row.status === "ok" && row.source === chunk.path && row.detail === detail);
}

export function progressSql(chunk: SqlChunk, generation: string, started: string, finished: string, status: "ok" | "failed"): string {
  return `INSERT INTO pipeline_runs (job, source, started_at, finished_at, status, detail)
VALUES ('backfill', ${sqlString(chunk.path)}, ${sqlString(started)}, ${sqlString(finished)}, ${sqlString(status)}, ${sqlString(chunkDetail(generation, chunk.sha256))});
`;
}

export function coverageSql(from: string, to: string, generation: string, started: string, finished: string): string {
  return `INSERT INTO pipeline_runs (job, source, started_at, finished_at, status, detail)
VALUES ('backfill', 'coverage', ${sqlString(started)}, ${sqlString(finished)}, 'ok', ${sqlString(`${from}..${to} ${generation}`)});
`;
}

/** Pull the JSON array out of wrangler d1 execute --json output. */
export function rowsFromWranglerJson(text: string): Record<string, string | null>[] {
  const start = text.indexOf("[");
  const end = text.lastIndexOf("]");
  if (start < 0 || end < start) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(text.slice(start, end + 1));
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const rows: Record<string, string | null>[] = [];
  for (const item of parsed) {
    if (!item || typeof item !== "object") continue;
    const results = (item as { results?: unknown }).results;
    if (!Array.isArray(results)) continue;
    for (const row of results) {
      if (!row || typeof row !== "object") continue;
      const record = row as Record<string, unknown>;
      rows.push({
        source: typeof record.source === "string" ? record.source : "",
        detail: typeof record.detail === "string" ? record.detail : null,
        status: typeof record.status === "string" ? record.status : "",
      });
    }
  }
  return rows;
}
