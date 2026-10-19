import { classifyDetections, type ClassifiedInput, type FilterReason, type FireLabel } from "./public.ts";

/**
 * Writes filter_reason and label when migration 0009 is present.
 * A missing column is a no-op so the public API does not depend on it.
 */
export interface ReasonSql {
  all(sql: string): Promise<Record<string, unknown>[]>;
  run(sql: string, args: unknown[]): Promise<void>;
}

export async function storeFilterReasons(
  db: ReasonSql,
  rows: readonly ClassifiedInput[],
): Promise<{ stored: boolean; updated: number }> {
  const info = await db.all("PRAGMA table_info(detections)");
  const names = new Set(info.map((column) => String(column.name ?? "")));
  if (!names.has("filter_reason") || !names.has("label")) return { stored: false, updated: 0 };
  const { dropped, publicPoints } = classifyDetections(rows);
  const reason = new Map<string, FilterReason>(dropped.map((item) => [item.id, item.reason]));
  const label = new Map<string, FireLabel>(publicPoints.map((point) => [point.id, point.label]));
  for (const row of rows) {
    await db.run("UPDATE detections SET filter_reason = ?, label = ? WHERE id = ?", [
      reason.get(row.id) ?? null,
      label.get(row.id) ?? null,
      row.id,
    ]);
  }
  return { stored: true, updated: rows.length };
}
