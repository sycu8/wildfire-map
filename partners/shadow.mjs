// Scheduled only. No partner identities, release writes, raw payloads or HTTP routes.
import { compareObservations, readObservations, reconcileWeek } from "./reconcile.mjs";
import { day, hour, localDay } from "./common.mjs";
import { interval, duration } from "./monitor.mjs";

const iso = t => new Date(t).toISOString().replace(".000Z", "Z");
export async function sample(source, kind, slot, now) {
  const run = await source.prepare(
    "SELECT finished_at,status FROM pipeline_runs WHERE job='firms' ORDER BY finished_at DESC LIMIT 1"
  ).first();
  const feed = await source.prepare(
    "SELECT checked_at,result FROM pcccr_sync_state WHERE job='latest'"
  ).first();
  const fresh = (value, age) => Date.parse(value) <= now && Date.parse(value) > now - age;
  const primary = run?.status === "ok" && fresh(run.finished_at, 4 * hour);
  const secondary = fresh(feed?.checked_at, hour) && new Map(JSON.parse(feed.result)).get("passes") === "ok";
  let report;
  if (kind === "daily") {
    report = await reconcileWeek(source, localDay(slot - day));
  } else {
    const start = iso(slot - day), end = iso(slot);
    const { firms, passes } = await readObservations(source, start, end);
    report = { start, end, ...compareObservations(firms, passes, slot) };
  }
  const rows = [report.summary, ...(report.days ?? [])];
  const mismatch = rows.some(x => x.unexplained);
  const manual = rows.some(x => x.heldRefs || x.quality || x.reassignments);
  const status = mismatch ? "mismatch" : !primary || !secondary ? "partial" : manual ? "review" : "ok";
  return { status, report: { ...report, coverage: { primary, secondary } } };
}

export async function tick(env, scheduled, now = Date.now(), read = sample) {
  const db = env.REPORTS;
  if (!db || !env.SOURCE || env.SOURCE === db) throw Error("Invalid audit bindings");
  const at = Math.floor(scheduled / 60000) * 60000;
  if (!Number.isSafeInteger(at) || at > now + 60000 || now - at >= interval) return;
  let state = await db.prepare("SELECT start_ms FROM campaign WHERE singleton=1").first();
  if (!state) {
    await db.prepare("INSERT OR IGNORE INTO campaign VALUES(1,?)").bind(at).run();
    state = await db.prepare("SELECT start_ms FROM campaign WHERE singleton=1").first();
  }
  const start = state.start_ms;
  const slot = start + Math.floor((at - start) / interval) * interval;
  // At 00:45 in Vietnam, compare the seven preceding local days. Retry on subsequent ticks.
  const midnight = Date.parse(localDay(at - 45 * 60000) + "T00:00:00+07:00");
  let failed = false;
  async function save(kind, slot) {
    const existing = await db.prepare("SELECT status FROM samples WHERE kind=? AND slot=?")
      .bind(kind, slot).first();
    if (existing && existing.status !== "failure") return;
    let result;
    try {
      result = await read(env.SOURCE, kind, slot, now);
    } catch {
      failed = true;
      result = { status: "failure", report: {} };
    }
    await db.prepare(`INSERT INTO samples(kind,slot,sampled_ms,status,report) VALUES(?,?,?,?,?)
      ON CONFLICT(kind,slot) DO UPDATE SET sampled_ms=excluded.sampled_ms,
      status=excluded.status, report=excluded.report WHERE samples.status='failure'`)
      .bind(kind, slot, now, result.status, JSON.stringify(result.report)).run();
  }
  if (slot >= start && slot <= start + duration && now - slot < interval) await save("live", slot);
  await save("daily", midnight);
  if (at % hour === 0) {
    await db.prepare("DELETE FROM samples WHERE kind='daily' AND slot<?").bind(midnight - 89 * day).run();
  }
  if (failed) throw Error("FireTrace comparison failed");
}
export default {
  async scheduled(event, env) {
    await tick(env, event.scheduledTime);
  },
};
