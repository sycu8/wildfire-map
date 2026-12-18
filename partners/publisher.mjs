import { project } from "./reader.mjs";
import { NEWS_MATCH_THRESHOLD } from "../pipeline/src/config.ts";
import { CATALOG } from "../pipeline/src/incidents/catalog.ts";
import { forestPasses } from "../pipeline/src/store/forest.ts";
import { communeAt } from "../pipeline/src/admin/commune-polygons.ts";
import { PROVINCE_CATALOG } from "../pipeline/src/admin/provinces.ts";
import {
  allowedName,
  codes,
  day,
  hour,
  inVN,
  iso,
  localDay,
  riskIndex,
  rows,
  uid,
} from "./common.mjs";

const snap = (x) => Math.round(x * 100) / 100;
const level = ["III", "IV", "V"];
const grid = (x) => Math.round(x * 4) / 4;
const district = (s) =>
  s
    ?.trim()
    .replace(/^(Tỉnh|Thành phố|TP\.?)\s+/i, "")
    .toLocaleLowerCase("vi");
const codeFor = (s) =>
  codes.includes(s)
    ? s
    : PROVINCE_CATALOG.find((p) => district(p.name_vi) === district(s))?.code;
const validTime = (ms, now) => Number.isFinite(ms) && ms > 0 && ms <= now;
const inputs = ["firms", "cases", "passes", "warnings", "risk"];
export function policy(env) {
  return inputs.filter((x) => env.RIGHTS?.split(",").includes(x)).join(",");
}
export function combine(firms, pc, held) {
  const out = new Map(firms.map((f) => [f.id, { ...f, refs: ["f:" + f.id] }]));
  for (const p of pc) {
    const ref = "p:" + p.key;
    if (p.nearBuilt || p.alternatives) {
      held.push([ref, "unresolved"]);
      continue;
    }
    const prior = out.get(p.match);
    if (prior) {
      prior.refs.push(ref);
      continue;
    }
    if (
      !p.match &&
      firms.some(
        (f) =>
          f.time === p.time &&
          Math.hypot(f.lat - p.lat, f.lon - p.lon) < 0.00066,
      )
    ) {
      held.push([ref, "ambiguous"]);
      continue;
    }
    out.set(ref, {
      refs: [ref],
      lat: p.lat,
      lon: p.lon,
      time: p.time,
      province: p.province,
    });
  }
  return [...out.values()];
}
export function warnings(today, prior, now) {
  if (
    !today ||
    today.day !== localDay(now) ||
    !validTime(Date.parse(today.fetched), now)
  )
    return [];
  const collect = (doc) => {
    const areas = new Map();
    for (const [p, rings] of doc.areas) {
      const province = codeFor(p.province),
        name = allowedName(p.name);
      if (!province || !name || !level.includes(p.level)) continue;
      const ref = "d:" + province + ":" + name;
      if (areas.has(ref) && areas.get(ref)?.level !== p.level)
        areas.set(ref, null);
      else if (!areas.has(ref))
        areas.set(ref, { province, name, level: p.level, cells: new Set() });
      // Reduce the bulletin to coarse candidate cells. Keep polygon data out of the release.
      const x = areas.get(ref);
      if (!x || !rings?.length) continue;
      let lon = 0,
        lat = 0,
        w = Infinity,
        e = -Infinity,
        s = Infinity,
        n = -Infinity;
      const ring = rings[0];
      for (let i = 0; i + 1 < ring.length; i += 2) {
        lon += ring[i];
        lat += ring[i + 1];
        if (!inVN(lat / 1e5, lon / 1e5)) continue;
        const a = Math.floor(lon / 5000),
          b = Math.floor(lat / 5000);
        w = Math.min(w, a);
        s = Math.min(s, b);
        e = Math.max(e, a);
        n = Math.max(n, b);
      }
      if ((e - w + 1) * (n - s + 1) > 2500) continue;
      for (let a = w; a <= e; a++)
        for (let b = s; b <= n; b++) x.cells.add(a * 1000 + b);
    }
    return areas;
  };
  const prev = prior?.day === localDay(now - day) ? collect(prior) : new Map();
  const result = [];
  for (const [ref, x] of collect(today)) {
    if (!x) continue;
    const before = prev.get(ref);
    result.push({
      refs: [ref],
      kind: "danger",
      province: x.province,
      stamp: Date.parse(today.fetched),
      data: {
        area: x.name,
        cells: [...x.cells].sort((a, b) => a - b),
        level: x.level,
        day: today.day,
        fetched_at: iso(Date.parse(today.fetched)),
        issued_at: null,
        valid_until: null,
        change: before
          ? Math.sign(level.indexOf(x.level) - level.indexOf(before.level))
          : null,
      },
    });
  }
  return result;
}
async function pages(db, sql, ...args) {
  const items = [];
  for (let i = 0; i < 50000; i += 500) {
    const page = await rows(db, sql + " LIMIT 500 OFFSET ?", ...args, i);
    items.push(...page);
    if (page.length < 500) return items;
  }
  throw Error("Release capacity exceeded");
}
async function riskCells(db, points, now) {
  // One 0.25 degree neighbourhood per grid cell with historical observations.
  const weather = await rows(
    db,
    "SELECT lat,lon,fwi FROM fwi_daily WHERE day=? AND kind='forecast'",
    localDay(now),
  );
  const buckets = new Map();
  for (const w of weather) buckets.set(grid(w.lat) + "," + grid(w.lon), w.fwi);
  const prior = await rows(
    db,
    `SELECT province,round(lat*4)/4 lat,round(lon*4)/4 lon,
 avg(CASE WHEN landcover_class IN (10,95) THEN 1.0 ELSE 0 END) vegetation,
 sum(CASE WHEN landcover_class IN (10,95) AND coalesce(filter_reason,'')='' AND coalesce(near_built_up,0)=0 THEN 1 ELSE 0 END) history
 FROM detections WHERE acq_datetime_utc>=? AND acq_datetime_utc<? AND province IS NOT NULL AND landcover_class IS NOT NULL
 GROUP BY province,round(lat*4),round(lon*4)`,
    iso(now - 31 * day),
    iso(now - day),
  );
  const recent = new Map();
  for (const x of points)
    if (x.stamp >= now - day) {
      const key = [x.province, grid(x.data.lat), grid(x.data.lon)].join(",");
      recent.set(key, (recent.get(key) ?? 0) + 1);
    }
  return prior.flatMap((c) => {
    const key = [c.province, c.lat, c.lon].join(",");
    const score = riskIndex({
      ...c,
      fwi: buckets.get(c.lat + "," + c.lon),
      density: recent.get(key) ?? 0,
    });
    if (score === null || !codes.includes(c.province) || !inVN(c.lat, c.lon))
      return [];
    return [
      {
        refs: ["r:" + key],
        province: c.province,
        kind: "risk",
        stamp: Date.parse(localDay(now) + "T00:00:00+07:00"),
        data: {
          lat: c.lat,
          lon: c.lon,
          location_precision_m: 28000,
          day: localDay(now),
          score,
          experimental: true,
          model: "FT-RI-1",
        },
      },
    ];
  });
}
export async function gather(env, now) {
  const db = env.SOURCE,
    rights = policy(env).split(","),
    has = (x) => rights.includes(x);
  const start = iso(now - 31 * day).replace(".000Z", "Z"),
    end = iso(now).replace(".000Z", "Z");
  const held = [],
    items = [],
    coverage = {},
    credits = [
      "FireTrace · chayrung.vn",
      "© OpenStreetMap contributors · ODbL · https://www.openstreetmap.org/copyright",
    ];
  const firms = has("firms")
    ? await pages(
        db,
        `SELECT id,lat,lon,province,acq_datetime_utc time,
   CASE WHEN (label='likely_fire' OR id IN (
     SELECT ed.detection_id FROM event_detections ed JOIN news_matches m ON m.event_id=ed.event_id
     WHERE m.match_score>=${NEWS_MATCH_THRESHOLD} AND (lower(m.url) LIKE 'https://%' OR lower(m.url) LIKE 'http://%')
   )) AND NOT EXISTS(SELECT 1 FROM incident_observations o JOIN incidents i ON o.incident_id=i.id WHERE o.detection_id=d.id AND i.is_public=1)
   THEN 1 ELSE 0 END AS selected FROM detections d
 WHERE acq_datetime_utc>=? AND acq_datetime_utc<? AND province IS NOT NULL AND landcover_class IN (10,95)
 AND coalesce(filter_reason,'')='' AND coalesce(near_built_up,0)=0 AND (acq_datetime_utc>=? OR selected=1) ORDER BY id`,
        iso(now - 1830 * day),
        end,
        start,
      )
    : [];
  const pc = has("passes") ? await forestPasses(db, { start, end }) : [];
  if (has("firms")) credits.push("NASA FIRMS · ESA WorldCover");
  if (has("passes") || has("warnings")) credits.push("PCCCR");
  const feed =
    has("passes") || has("warnings")
      ? await db
          .prepare(
            "SELECT checked_at,result FROM pcccr_sync_state WHERE job='latest'",
          )
          .first()
      : null;
  const synced = (job) =>
    feed && new Map(JSON.parse(feed.result)).get(job) === "ok"
      ? Date.parse(feed.checked_at)
      : null;
  if (has("firms") || has("passes")) {
    const run = has("firms")
      ? await db
          .prepare(
            "SELECT finished_at,status FROM pipeline_runs WHERE job='firms' AND status IN ('ok','partial') ORDER BY finished_at DESC LIMIT 1",
          )
          .first()
      : null;
    coverage.hotspot = {
      checked: has("firms")
        ? Date.parse(run?.finished_at) || null
        : synced("passes"),
      partial:
        !has("firms") ||
        !has("passes") ||
        run?.status !== "ok" ||
        !(synced("passes") > now - hour),
    };
    for (const x of combine(firms, pc, held)) {
      const stamp = Math.floor(Date.parse(x.time) / hour) * hour;
      if (
        !codes.includes(x.province) ||
        !inVN(x.lat, x.lon) ||
        !validTime(stamp, now)
      ) {
        held.push([x.refs[0], "quality"]);
        continue;
      }
      const lat = snap(x.lat),
        lon = snap(x.lon);
      items.push({
        refs: x.refs,
        kind: "hotspot",
        province: x.province,
        stamp,
        data: {
          lat,
          lon,
          selected: x.selected === 1,
          location_precision_m: 1100,
          observed_hour: iso(stamp),
          verification: "unverified",
          commune: allowedName(communeAt(lat, lon)?.vi),
        },
      });
    }
    if (held.length) coverage.hotspot.partial = true;
  }
  if (
    has("risk") &&
    has("firms") &&
    coverage.hotspot.checked > now - 4 * hour
  ) {
    const cells = await riskCells(db, items, now);
    if (cells.length) {
      coverage.risk = { checked: now, partial: true };
      items.push(...cells);
      credits.push("ECMWF · Copernicus");
    }
  }
  if (has("cases")) {
    coverage.wildfire = { checked: now, partial: false };
    const cases = await pages(
      db,
      CATALOG +
        " SELECT id,province,lat,lon,day,layer FROM catalog WHERE evidence_state='confirmed' AND fire_kind='forest' AND layer IN ('verified','source') ORDER BY id",
    );
    for (const c of cases) {
      const stamp = Date.parse(c.day + "T00:00:00+07:00");
      if (
        !/^[a-zA-Z0-9_-]{1,96}$/.test(c.id) ||
        !codes.includes(c.province) ||
        !inVN(c.lat, c.lon) ||
        !validTime(stamp, now)
      ) {
        coverage.wildfire.partial = true;
        held.push(["w:" + c.id, "quality"]);
        continue;
      }
      const lat = snap(c.lat),
        lon = snap(c.lon);
      items.push({
        refs: ["w:" + c.id],
        kind: "wildfire",
        province: c.province,
        stamp,
        data: {
          lat,
          lon,
          location_precision_m: 1100,
          commune: allowedName(communeAt(lat, lon)?.vi),
          day: c.day,
          verification: c.layer === "verified" ? "field" : "document",
          condition: "unknown",
          url: "https://chayrung.vn/vu-viec/" + c.id,
        },
      });
    }
  }
  if (has("warnings")) {
    const read = async (t) =>
      (
        await env.ARCHIVE.get("pcccr/warnings-" + localDay(t) + ".json")
      )?.json();
    const today = await read(now),
      old = await read(now - day);
    if (today?.day === localDay(now)) {
      const features = warnings(today, old, now);
      coverage.danger = { checked: synced("warnings"), partial: true };
      items.push(...features);
    }
  }
  return { items, held, coverage, credits, policy: policy(env) };
}
const pack = (db, sql, list, size = 100) => {
  const result = [];
  for (let i = 0; i < list.length; i += size)
    result.push(db.prepare(sql).bind(JSON.stringify(list.slice(i, i + size))));
  return result;
};
export async function publish(env, release, now) {
  const db = env.SOURCE,
    pub = env.PUBLISHED;
  const keys = await pages(
    db,
    "SELECT ref,public_id FROM ft_identity ORDER BY ref",
  );
  const lookup = new Map(keys.map((k) => [k.ref, k.public_id])),
    aliases = [],
    merged = [],
    batch = [],
    seen = new Set();
  for (const row of release.items) {
    const ids = row.refs.map((k) => lookup.get(k)).filter(Boolean);
    const id = ids[0] ?? uid("ft_" + row.kind[0] + "_");
    if (seen.has(id)) throw Error("Ambiguous identity");
    seen.add(id);
    for (const prior of new Set(ids))
      if (prior !== id) merged.push([prior, id]);
    for (const ref of row.refs)
      if (lookup.get(ref) !== id) {
        aliases.push([ref, id, now]);
        lookup.set(ref, id);
      }
    // Reconstruct the allowlist before crossing the storage boundary as well as at read time.
    const clean = project({
      id,
      province: row.province,
      kind: row.kind,
      stamp: row.stamp,
      payload: JSON.stringify(row.data),
      revision: 1,
      published: now,
    });
    for (const key of [
      "id",
      "province_code",
      "kind",
      "published_at",
      "revision",
    ])
      delete clean[key];
    if (row.kind === "hotspot") clean.selected = row.data.selected === true;
    if (row.kind === "danger")
      clean.cells = (row.data.cells ?? []).filter(
        (k) => Number.isSafeInteger(k) && k >= 2040000 && k <= 2350470,
      );
    batch.push([
      id,
      row.province,
      row.kind,
      row.stamp,
      JSON.stringify(clean),
      now,
    ]);
  }
  const privateWrites = [
    ...pack(
      db,
      `INSERT INTO ft_identity SELECT value->>0,value->>1,value->>2 FROM json_each(?) WHERE 1
 ON CONFLICT(ref) DO UPDATE SET public_id=excluded.public_id,seen=excluded.seen`,
      aliases,
    ),
    ...pack(
      db,
      "INSERT OR REPLACE INTO ft_hold SELECT value->>0,value->>1,value->>2 FROM json_each(?)",
      release.held.map((a) => [...a, now]),
    ),
  ];
  if (privateWrites.length) await db.batch(privateWrites);
  // The serving transaction never contains source keys, text, observations or raw files.
  const latest = await pages(
    pub,
    "SELECT id FROM records WHERE active=1 ORDER BY id",
  );
  const missing = latest.filter((x) => !seen.has(x.id)).map((x) => x.id);
  const writes = [
    ...pack(
      pub,
      `INSERT INTO records(id,province,kind,stamp,payload,revision,published,active,replacement)
 SELECT value->>0,value->>1,value->>2,value->>3,value->>4,1,value->>5,1,NULL FROM json_each(?)
 WHERE NOT EXISTS(SELECT 1 FROM blocked WHERE id=value->>0)
 ON CONFLICT(id) DO UPDATE SET province=excluded.province,stamp=excluded.stamp,payload=excluded.payload,
 revision=revision+1,published=excluded.published,active=1,replacement=NULL
 WHERE active=0 OR payload<>excluded.payload OR province<>excluded.province OR stamp<>excluded.stamp`,
      batch,
    ),
    ...pack(
      pub,
      `UPDATE records SET revision=revision+1,payload='{}',published=${now},active=0,
 replacement=(SELECT value->>1 FROM json_each(?) WHERE value->>0=records.id)
 WHERE active=1 AND id IN (SELECT value->>0 FROM json_each(?1))`,
      merged,
    ),
    ...pack(
      pub,
      `UPDATE records SET revision=revision+1,published=${now},active=0,payload='{}'
 WHERE active=1 AND id IN (SELECT value FROM json_each(?))`,
      missing,
    ),
    pub
      .prepare("INSERT OR REPLACE INTO release VALUES(1,?,?,?,?,?)")
      .bind(
        uid("ft_v_"),
        now,
        JSON.stringify(release.coverage),
        JSON.stringify(release.credits),
        release.policy,
      ),
  ];
  await pub.batch(writes);
}
export default {
  async scheduled(event, env) {
    const now = event.scheduledTime,
      owner = uid("job_"),
      db = env.SOURCE;
    const lock = await db
      .prepare(
        "INSERT INTO ft_lock VALUES(1,?,?) ON CONFLICT(id) DO UPDATE SET owner=excluded.owner,until_ms=excluded.until_ms WHERE until_ms<? RETURNING owner",
      )
      .bind(owner, now + 290000, now)
      .first();
    if (!lock) return;
    try {
      if (!policy(env)) return;
      const release = await gather(env, now);
      if (Date.now() >= now + 270000) throw Error("Publication expired");
      await publish(env, release, now);
      await db
        .prepare("INSERT OR REPLACE INTO ft_run VALUES(?,?,?,?)")
        .bind(now, Date.now(), release.items.length, release.held.length)
        .run();
    } finally {
      await db.prepare("DELETE FROM ft_lock WHERE owner=?").bind(owner).run();
    }
  },
};
