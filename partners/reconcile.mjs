// Internal only. Never bind SOURCE to the partner gateway or return raw observations.
import { forestPasses, combinedCounts } from "../pipeline/src/store/forest.ts";
import { codes, day, inVN, localDay } from "./common.mjs";
import { combine } from "./combine.mjs";

export function compareObservations(firms, passes, end) {
  const held = [];
  const candidates = combine(firms, passes, held);
  const reasons = new Map(held);
  const byId = new Map(firms.map(f => [f.id, f]));
  const provinces = new Map(codes.map(code => [code, {
    code, legacy: 0, candidate: 0, nearBuilt: 0, ambiguous: 0,
    quality: 0, movedIn: 0, movedOut: 0,
  }]));
  function area(code) {
    if (!provinces.has(code)) throw Error("Unknown province in audit window");
    return provinces.get(code);
  }
  const counts = codes.map(province_code => ({ province_code, count: 0 }));
  const initial = new Map(counts.map(row => [row.province_code, row]));
  for (const f of firms) initial.get(area(f.province).code).count++;
  for (const r of combinedCounts(counts, passes)) area(r.province_code).legacy = r.count;
  let overlaps = 0;
  const transfers = new Map();
  for (const p of passes) {
    const row = area(p.province);
    const prior = byId.get(p.match);
    if (prior) {
      overlaps++;
      // The map uses the pass province. The publisher keeps the original match.
      if (p.province !== prior.province) {
        row.movedOut++;
        area(prior.province).movedIn++;
        const key = p.province + "/" + prior.province;
        transfers.set(key, (transfers.get(key) ?? 0) + 1);
      }
    } else if (reasons.has("p:" + p.key)) {
      // A held duplicate still has its primary observation. Only count net removals.
      if (p.nearBuilt) row.nearBuilt++;
      else row.ambiguous++;
    }
  }
  for (const x of candidates) {
    const row = area(x.province), stamp = Date.parse(x.time);
    if (inVN(x.lat, x.lon) && stamp > 0 && stamp < end) row.candidate++;
    else row.quality++;
  }
  const rows = [...provinces.values()];
  for (const r of rows) {
    r.unexplained = r.candidate - (r.legacy - r.nearBuilt - r.ambiguous -
      r.quality + r.movedIn - r.movedOut);
  }
  const sum = key => rows.reduce((n, r) => n + r[key], 0);
  const summary = {
    primary: firms.length, passes: passes.length, overlaps, legacy: sum("legacy"),
    candidate: sum("candidate"), heldRefs: held.length,
    nearBuilt: sum("nearBuilt"), ambiguous: sum("ambiguous"), quality: sum("quality"),
    reassignments: sum("movedIn"),
    unexplained: rows.reduce((n, r) => n + Math.abs(r.unexplained), 0),
  };
  return { summary, provinces: rows, transfers: Object.fromEntries(transfers) };
}

export async function readObservations(db, start, end) {
  // Keep both filter values indexable so each branch seeks directly into the time window.
  const branch = reason => `SELECT id,lat,lon,province,acq_datetime_utc time
    FROM detections WHERE acq_datetime_utc>=?1 AND acq_datetime_utc<?2
    AND province IS NOT NULL AND landcover_class IN (10,95)
    AND filter_reason ${reason} AND (near_built_up IS NULL OR near_built_up=0)`;
  const { results: firms } = await db.prepare(`
    ${branch("IS NULL")} UNION ALL ${branch("= ''")}
    ORDER BY id LIMIT 50001`).bind(start,end).all();
  if (firms.length > 50000) throw Error("Audit window too large");
  const passes = await forestPasses(db, { start, end });
  return { firms, passes };
}

// Seven complete Vietnam calendar days. Empty inputs are not evidence of coverage.
export async function reconcileWeek(db, lastDay) {
  const last = Date.parse(lastDay + "T00:00:00+07:00");
  if (!Number.isFinite(last) || localDay(last) !== lastDay || last + day > Date.now())
    throw Error("Expected a completed Vietnam date YYYY-MM-DD");
  const iso = ms => new Date(ms).toISOString().replace(".000Z", "Z");
  const end = iso(last + day), start = iso(last - 6 * day);
  const { firms, passes } = await readObservations(db, start, end);
  const week = compareObservations(firms, passes, last + day);
  const days = Array.from({length:7}, (_, i) => {
    const at = last - (6-i)*day;
    const date = localDay(at);
    const sameDay = x => localDay(Date.parse(x.time)) === date;
    const report = compareObservations(firms.filter(sameDay), passes.filter(sameDay), at + day);
    return { date, ...report.summary, transfers: report.transfers,
      differences: report.provinces.filter(r => r.candidate !== r.legacy || r.unexplained || r.movedIn || r.movedOut) };
  });
  return { start, end, ...week, days };
}
