import type { DatabaseSync } from "node:sqlite";

/** node:sqlite as the D1 surface the filter fill uses. Placeholders may be `?` or `?1`. */
export function sqliteD1(db: DatabaseSync): D1Database {
  const rewrite = (sql: string, args: unknown[]) => {
    const values: unknown[] = [];
    const rewritten = sql.replace(/\?(\d+)/g, (_match, index: string) => {
      values.push(args[Number(index) - 1]);
      return "?";
    });
    return { sql: rewritten, values: values.length > 0 ? values : args };
  };
  const prepare = (sql: string) => {
    const make = (args: unknown[]) => ({
      bind(...next: unknown[]) {
        return make(next);
      },
      async all() {
        const query = rewrite(sql, args);
        return { results: db.prepare(query.sql).all(...(query.values as never[])) };
      },
      async run() {
        const query = rewrite(sql, args);
        db.prepare(query.sql).run(...(query.values as never[]));
        return { meta: { changes: 0 } };
      },
    });
    return make([]);
  };
  return {
    prepare,
    async batch(statements: { run: () => Promise<unknown> }[]) {
      const out = [];
      for (const statement of statements) out.push(await statement.run());
      return out;
    },
  } as unknown as D1Database;
}
