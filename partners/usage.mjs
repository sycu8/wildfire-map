import { day, localDay, rows } from "./common.mjs";

// Count D1 metadata returned by the queries themselves. The ledger write is excluded.
export function measured(db, meter) {
  function count(result) {
    meter.read += result.meta?.rows_read ?? 0;
    meter.written += result.meta?.rows_written ?? 0;
    return result;
  }
  function statement(raw) {
    return {
      raw,
      bind(...args) {
        return statement(raw.bind(...args));
      },
      async all() {
        return count(await raw.all());
      },
      async first() {
        return (await this.all()).results[0] ?? null;
      },
    };
  }
  return {
    prepare(sql) {
      return statement(db.prepare(sql));
    },
    async batch(list) {
      return (await db.batch(list.map((s) => s.raw))).map(count);
    },
  };
}
export const startMeter = () => ({
  start: Date.now(),
  read: 0,
  written: 0,
  records: 0,
  tool: "other",
  failed: false,
});
export function countItems(data) {
  const items = data?.items;
  if (Array.isArray(items)) return items.length;
  if (!items || typeof items !== "object") return 0;
  return Object.values(items).reduce(
    (sum, v) => sum + (Array.isArray(v) ? v.length : 0),
    0,
  );
}
export async function record(db, meter, response) {
  const end = Date.now(),
    size = (await response.arrayBuffer()).byteLength;
  const limited = Number(response.status === 429);
  const error = Number(!limited && (!response.ok || meter.failed));
  await db
    .prepare(
      `INSERT INTO partner_usage VALUES(?,?,?,?,1,?,?,?,?,?,?,?,?)
   ON CONFLICT(day,app,channel,tool) DO UPDATE SET
   calls=calls+1,errors=errors+excluded.errors,limited=limited+excluded.limited,
   records=records+excluded.records,bytes=bytes+excluded.bytes,ms=ms+excluded.ms,
   rows_read=rows_read+excluded.rows_read,rows_written=rows_written+excluded.rows_written,
   last_ms=max(last_ms,excluded.last_ms)`,
    )
    .bind(
      localDay(meter.start),
      meter.id,
      meter.channel,
      meter.tool,
      error,
      limited,
      meter.records,
      size,
      Math.max(0, end - meter.start),
      meter.read,
      meter.written,
      end,
    )
    .run();
}
// Marginal rates in USD per million units. Do not call this a Cloudflare bill.
export const rates = { request: 0.3, read: 0.001, write: 1 };
export function estimate(x) {
  return (
    (x.calls * rates.request +
      x.rows_read * rates.read +
      x.rows_written * rates.write) /
    1e6
  );
}
const aggregate = `coalesce(sum(calls),0) calls,coalesce(sum(errors),0) errors,coalesce(sum(limited),0) limited,
 coalesce(sum(bytes),0) bytes,coalesce(sum(records),0) records,coalesce(sum(ms),0) ms,
 coalesce(sum(rows_read),0) rows_read,coalesce(sum(rows_written),0) rows_written,max(last_ms) last_ms`;
const withCost = (x) => ({
  ...x,
  estimated_usd: estimate(x),
  avg_ms: x.calls ? Math.round(x.ms / x.calls) : null,
});
export async function dashboard(db, days = 30, now = Date.now()) {
  const from = localDay(now - (days - 1) * day),
    to = localDay(now);
  const window = "FROM partner_usage WHERE day BETWEEN ? AND ?";
  const list = (sql) => rows(db, sql, from, to);
  const [statuses, totals, trend, tools, partners] = await Promise.all([
    rows(
      db,
      "SELECT intent,status,count(*) n FROM applications GROUP BY intent,status",
    ),
    list("SELECT count(DISTINCT app) active," + aggregate + " " + window),
    list(
      "SELECT day," + aggregate + " " + window + " GROUP BY day ORDER BY day",
    ),
    list(
      "SELECT tool,channel," +
        aggregate +
        " " +
        window +
        " GROUP BY tool,channel ORDER BY calls DESC",
    ),
    list(
      `SELECT u.*,a.name,a.website,a.status FROM (SELECT app,${aggregate} ${window} GROUP BY app) u LEFT JOIN applications a ON a.id=u.app ORDER BY calls DESC,app`,
    ),
  ]);
  const daily = new Map(trend.map((x) => [x.day, x]));
  return {
    from,
    to,
    rates,
    statuses,
    totals: withCost(totals[0]),
    tools: tools.map(withCost),
    partners: partners.map(withCost),
    trend: Array.from({ length: days }, (_, i) => {
      const d = localDay(now - (days - 1 - i) * day);
      return daily.has(d)
        ? withCost(daily.get(d))
        : {
            day: d,
            calls: 0,
            bytes: 0,
            records: 0,
            errors: 0,
            limited: 0,
            estimated_usd: 0,
          };
    }),
  };
}
