import { SQL_MAX_STATEMENT_BYTES } from "../config.ts";
import { sqlValue, utf8Size } from "../export/sql.ts";

/**
 * Idempotent. Sets the urban flag and fills an empty filter_reason.
 * A row that already has duplicate, outside_vn, or another reason keeps it.
 * Applying the file twice writes the same values.
 */
export function urbanMaskStatements(ids: readonly string[]): string[] {
  const sorted = [...new Set(ids)].sort();
  const statements: string[] = [];
  let index = 0;
  while (index < sorted.length) {
    let count = Math.min(1_500, sorted.length - index);
    let sql = renderUrban(sorted.slice(index, index + count));
    while (count > 1 && utf8Size(sql) > SQL_MAX_STATEMENT_BYTES) {
      count = Math.max(1, Math.floor(count * 0.8));
      sql = renderUrban(sorted.slice(index, index + count));
    }
    if (utf8Size(sql) > SQL_MAX_STATEMENT_BYTES) {
      throw new Error(`urban SQL statement exceeds ${SQL_MAX_STATEMENT_BYTES} bytes`);
    }
    statements.push(sql);
    index += count;
  }
  return statements;
}

function renderUrban(ids: readonly string[]): string {
  return (
    "UPDATE detections SET near_built_up = 1, " +
    "filter_reason = CASE WHEN filter_reason IS NULL OR filter_reason = '' THEN 'urban' ELSE filter_reason END " +
    `WHERE id IN (${ids.map((id) => sqlValue(id)).join(", ")});`
  );
}
