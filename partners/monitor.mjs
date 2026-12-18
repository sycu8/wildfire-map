import { day, hour } from "./common.mjs";

export const interval = hour / 4;
export const duration = 72 * hour;
export async function monitor(db, now = Date.now()) {
  const campaign = await db.prepare("SELECT start_ms FROM campaign WHERE singleton=1").first();
  if (!campaign) return { phase: "waiting" };
  const start = campaign.start_ms, end = start + duration;
  const until = Math.min(now, end);
  const expected = Math.max(0, Math.floor((until - start) / interval) + 1);
  const { results } = await db.prepare(
    "SELECT status,COUNT(*) n FROM samples WHERE kind='live' AND slot BETWEEN ? AND ? GROUP BY status"
  ).bind(start, until).all();
  const counts = Object.fromEntries(results.map(r => [r.status, r.n]));
  const missing = expected - results.reduce((n,r) => n + r.n, 0);
  const latest = async kind => {
    const row = await db.prepare(
      "SELECT slot,sampled_ms,status,report FROM samples WHERE kind=? ORDER BY slot DESC LIMIT 1"
    ).bind(kind).first();
    return row ? { ...row, report: JSON.parse(row.report) } : null;
  };
  const live = await latest("live"), daily = await latest("daily");
  const incomplete = missing || counts.failure || counts.partial || counts.mismatch;
  return {
    start, end, expected, missing, counts, live, daily,
    phase: now < end ? "running" : incomplete ? "incomplete" : "finished",
  };
}
