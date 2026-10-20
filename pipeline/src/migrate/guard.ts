import type { DatabaseSync } from "node:sqlite";

const ADD_COLUMN = /^ALTER\s+TABLE\s+("?)([A-Za-z0-9_]+)\1\s+ADD\s+COLUMN\s+("?)([A-Za-z0-9_]+)\3\b/i;

/** Split a migration file into statements. Line comments are dropped first. */
export function sqlStatements(sql: string): string[] {
  const stripped = sql
    .split("\n")
    .map((line) => {
      const mark = line.indexOf("--");
      return mark >= 0 ? line.slice(0, mark) : line;
    })
    .join("\n");
  return stripped
    .split(";")
    .map((statement) => statement.trim())
    .filter((statement) => statement.length > 0);
}

/**
 * SQLite has no `ADD COLUMN IF NOT EXISTS`. Skip an ALTER whose column is
 * already present. `CREATE INDEX IF NOT EXISTS` is left as written.
 */
export function guardedStatements(sql: string, columnsOf: (table: string) => ReadonlySet<string>): string[] {
  const kept: string[] = [];
  for (const statement of sqlStatements(sql)) {
    const add = ADD_COLUMN.exec(statement);
    if (add && columnsOf(add[2]).has(add[4])) continue;
    kept.push(statement);
  }
  return kept;
}

/** Apply `sql` to a local database. A second call is a no-op when the schema is already there. */
export function applyGuardedSql(db: DatabaseSync, sql: string): void {
  const cache = new Map<string, Set<string>>();
  const columnsOf = (table: string): Set<string> => {
    const cached = cache.get(table);
    if (cached) return cached;
    const rows = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
    const names = new Set(rows.map((row) => row.name));
    cache.set(table, names);
    return names;
  };
  for (const statement of guardedStatements(sql, columnsOf)) {
    db.exec(statement);
    cache.clear();
  }
}
