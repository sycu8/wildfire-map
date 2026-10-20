import { SQL_MAX_STATEMENT_BYTES } from "../config.ts";
import { sqlValue, utf8Size } from "../export/sql.ts";

/**
 * Idempotent. Sets the urban flag and fills an empty filter_reason.
 * A row that already has duplicate, outside_vn, or another reason keeps it.
 * Applying the file twice writes the same values.
 */
export type MaskSqlReason = "urban" | "industrial" | "static";

export function urbanMaskStatements(ids: readonly string[]): string[] {
  return maskStatements(ids, "urban");
}

/**
 * Idempotent. Fills an empty filter_reason and leaves any other reason in place.
 * Urban and industrial also set near_built_up. Static does not: it is a repeat
 * pixel, not a built-up buffer. Applying a file twice writes the same values.
 */
export function maskStatements(ids: readonly string[], reason: MaskSqlReason): string[] {
  const sorted = [...new Set(ids)].sort();
  const statements: string[] = [];
  let index = 0;
  while (index < sorted.length) {
    let count = Math.min(1_500, sorted.length - index);
    let sql = renderMask(sorted.slice(index, index + count), reason);
    while (count > 1 && utf8Size(sql) > SQL_MAX_STATEMENT_BYTES) {
      count = Math.max(1, Math.floor(count * 0.8));
      sql = renderMask(sorted.slice(index, index + count), reason);
    }
    if (utf8Size(sql) > SQL_MAX_STATEMENT_BYTES) {
      throw new Error(`${reason} SQL statement exceeds ${SQL_MAX_STATEMENT_BYTES} bytes`);
    }
    statements.push(sql);
    index += count;
  }
  return statements;
}

function renderMask(ids: readonly string[], reason: MaskSqlReason): string {
  const flag = reason === "static" ? "" : "near_built_up = 1, ";
  return (
    `UPDATE detections SET ${flag}` +
    `filter_reason = CASE WHEN filter_reason IS NULL OR filter_reason = '' THEN '${reason}' ELSE filter_reason END ` +
    `WHERE id IN (${ids.map((id) => sqlValue(id)).join(", ")});`
  );
}
