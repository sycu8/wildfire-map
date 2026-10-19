/** One indexed read. The spread cron does not scan the detections table. */
const LOOKBACK_SQL = `SELECT lat, lon FROM detections
WHERE acq_datetime_utc >= ? AND province IS NOT NULL
ORDER BY acq_datetime_utc DESC
LIMIT ?`;

interface PointStatement {
  bind(...values: unknown[]): { all<T>(): Promise<{ results?: T[] }> };
}

interface PointDb {
  prepare(sql: string): PointStatement;
}

function isPointDb(value: unknown): value is PointDb {
  return typeof (value as PointDb | null)?.prepare === "function";
}

export async function recentFirePoints(
  db: unknown,
  sinceIso: string,
  limit = 400,
): Promise<{ lat: number; lon: number }[]> {
  if (!isPointDb(db)) return [];
  const result = await db.prepare(LOOKBACK_SQL).bind(sinceIso, limit).all<{ lat: number; lon: number }>();
  return (result.results ?? []).filter((row) => Number.isFinite(row.lat) && Number.isFinite(row.lon));
}
