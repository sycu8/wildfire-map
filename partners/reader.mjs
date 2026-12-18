import { measured, startMeter } from "./usage.mjs";
import {
  codes,
  day,
  hour,
  iso,
  localDay,
  layers,
  rows,
  json,
  distance,
  urn,
  allowedName,
  inVN,
} from "./common.mjs";
import { valid } from "./tools.mjs";

function ensure(ok) {
  if (!ok) throw Error("Invalid release");
}
const date = (s) => typeof s === "string" && /^20\d\d-\d\d-\d\d$/.test(s);
const baseSQL =
  "SELECT id,province,kind,stamp,payload,revision,published FROM records WHERE active=1 AND NOT EXISTS(SELECT 1 FROM blocked b WHERE b.id=records.id)";
export function project(r) {
  const v = JSON.parse(r.payload);
  ensure(
    urn.test(r.id) &&
      codes.includes(r.province) &&
      layers.includes(r.kind) &&
      Number.isSafeInteger(r.revision),
  );
  const base = {
    id: r.id,
    province_code: r.province,
    kind: r.kind,
    revision: r.revision,
    published_at: iso(r.published),
  };
  if (r.kind === "danger") {
    ensure(
      allowedName(v.area) &&
        ["III", "IV", "V"].includes(v.level) &&
        date(v.day) &&
        [null, -1, 0, 1].includes(v.change),
    );
    return {
      ...base,
      area: v.area,
      level: v.level,
      day: v.day,
      change: v.change,
      fetched_at: iso(r.stamp),
      issued_at: null,
      valid_until: null,
    };
  }
  ensure(inVN(v.lat, v.lon));
  const geo = {
    ...base,
    lat: Math.round(v.lat * 100) / 100,
    lon: Math.round(v.lon * 100) / 100,
    location_precision_m: 1100,
  };
  if (r.kind === "risk") {
    ensure(
      Number.isInteger(v.score) &&
        v.score >= 0 &&
        v.score <= 100 &&
        date(v.day),
    );
    return {
      ...geo,
      day: v.day,
      score: v.score,
      model: "FT-RI-1",
      experimental: true,
      location_precision_m: 28000,
    };
  }
  geo.commune = allowedName(v.commune);
  if (r.kind === "hotspot")
    return {
      ...geo,
      observed_hour: iso(Math.floor(r.stamp / hour) * hour),
      verification: "unverified",
    };
  ensure(
    date(v.day) &&
      ["field", "document"].includes(v.verification) &&
      /^https:\/\/chayrung\.vn\/vu-viec\/[a-zA-Z0-9_-]{1,96}$/.test(v.url),
  );
  return {
    ...geo,
    verification: v.verification,
    condition: "unknown",
    url: v.url,
    day: v.day,
  };
}
export function freshness(release, now) {
  const info = JSON.parse(release.coverage);
  return Object.fromEntries(
    layers.map((k) => {
      const x = info[k],
        checked = x?.checked;
      const stale =
        now - release.stamp > 15 * 60000 ||
        now - checked >
          {
            hotspot: 4 * hour,
            wildfire: 15 * 60000,
            danger: hour,
            risk: 15 * 60000,
          }[k] ||
        (["danger", "risk"].includes(k) &&
          localDay(release.stamp) !== localDay(now));
      return [
        k,
        {
          status: !checked
            ? "unavailable"
            : stale
              ? "stale"
              : x.partial
                ? "partial"
                : "available",
          checked_at: checked ? iso(checked) : null,
        },
      ];
    }),
  );
}
function mapResponse(path, q, info, items) {
  if (path === "/api/meta")
    return {
      ...info,
      sources: info.attribution.map((name) => ({ name, attribution: name })),
      freshness: { latest_detection_utc: items.at(-1)?.observed_hour ?? null },
    };
  if (["stale", "unavailable"].includes(info.coverage.hotspot.status))
    return { error: "data_unavailable" };
  const limit = Math.min(10000, Number(q.limit) || 5000);
  if (q.bbox) {
    const [w, s, e, n] = q.bbox.split(",").map(Number);
    items = items.filter(
      (p) => p.lon >= w && p.lon <= e && p.lat >= s && p.lat <= n,
    );
  }
  if (path === "/api/stats") {
    const provinces = codes.map((province_code) => ({
      province_code,
      count: items.filter((x) => x.province_code === province_code).length,
    }));
    return {
      ...info,
      last_updated: info.as_of,
      provinces,
      total_count: items.length,
    };
  }
  if (path === "/api/detections" || path === "/api/fires") {
    const detections = items
      .reverse()
      .slice(0, limit)
      .map((x) => ({
        id: x.id,
        lat: x.lat,
        lon: x.lon,
        acq_datetime_utc: x.observed_hour,
        province_code: x.province_code,
        satellite: "FireTrace",
        frp: null,
        confidence: "",
      }));
    return {
      ...info,
      detections,
      landcoverPending: info.coverage.hotspot.status === "partial",
      pcccr: [],
      combined_total: items.length,
      total: items.length,
      truncated: items.length > limit,
    };
  }
  if (path === "/api/heat") {
    if (q.format === "points")
      return {
        ...info,
        points: items.map((x) => [x.lon, x.lat, null, x.id, x.province_code]),
      };
    const bins = new Map();
    for (const x of items) {
      const scale = 1 / (Number(q.cell) || 0.25),
        lon = Math.round(x.lon * scale) / scale,
        lat = Math.round(x.lat * scale) / scale,
        key = [lon, lat].join(",");
      bins.set(key, { lon, lat, count: (bins.get(key)?.count ?? 0) + 1 });
    }
    return { ...info, bins: [...bins.values()] };
  }
  return { error: "not_found" };
}
export async function read(
  env,
  { name, args: a = {}, scope, map },
  now = Date.now(),
) {
  const db = env.PUBLISHED;
  if (
    !map &&
    (!valid(name, a) ||
      !Array.isArray(scope) ||
      !scope.length ||
      scope.some((x) => !codes.includes(x)))
  )
    return { error: "invalid_arguments" };
  if (!map && a.province && !scope.includes(a.province))
    return { error: "outside_scope" };
  const release = await db.prepare("SELECT * FROM release WHERE id=1").first();
  if (!release || release.policy !== env.RIGHTS)
    return { error: "not_published" };
  const coverage = freshness(release, now),
    stamp = release.stamp;
  const info = {
    schema_version: "1.0",
    release_id: release.version,
    as_of: iso(stamp),
    coverage,
    attribution: JSON.parse(release.credits),
  };
  const limit = a.limit ?? 25,
    geo = map ? codes : a.province ? [a.province] : scope;
  if (name === "get_changes" && !map) {
    if (a.cursor && !/^\d{1,15}$/.test(a.cursor))
      return { error: "invalid_cursor" };
    const events = await rows(
      db,
      `SELECT c.seq,c.id,c.revision,c.action,c.published,c.replacement,c.province,r.kind,r.stamp,r.payload
  FROM changes c LEFT JOIN records r ON r.id=c.id AND r.active=1 AND r.province=c.province AND r.revision=c.revision
  WHERE c.seq>? AND c.province IN (SELECT value FROM json_each(?)) ORDER BY c.seq LIMIT ?`,
      Number(a.cursor ?? 0),
      JSON.stringify(geo),
      limit,
    );
    return {
      ...info,
      items: events.map((e) => {
        ensure(
          urn.test(e.id) &&
            ["withdraw", "merge", "add", "correct"].includes(e.action),
        );
        const visible =
          e.payload &&
          coverage[e.kind]?.status !== "unavailable" &&
          (e.kind !== "hotspot" || e.stamp >= stamp - 7 * day) &&
          (!["danger", "risk"].includes(e.kind) ||
            coverage[e.kind].status !== "stale");
        return {
          ...(visible ? { item: project(e) } : {}),
          event_id: String(e.seq),
          id: e.id,
          revision: e.revision,
          action: e.action,
          published_at: iso(e.published),
          ...(urn.test(e.replacement) ? { replacement: e.replacement } : {}),
        };
      }),
      next_cursor: String(events.at(-1)?.seq ?? a.cursor ?? 0),
    };
  }
  let offset = 0;
  if (!map && a.cursor) {
    const [version, page, ...extra] = a.cursor.split(".");
    if (version !== release.version || extra.length || !/^\d{1,7}$/.test(page))
      return { error: "cursor_expired" };
    offset = Number(page);
  }
  const permitted = layers.filter(
    (k) =>
      coverage[k].status !== "unavailable" &&
      (!["danger", "risk"].includes(k) || coverage[k].status !== "stale"),
  );
  const kinds = map
    ? ["hotspot"]
    : ({
        list_hotspots: ["hotspot"],
        list_wildfires: ["wildfire"],
        get_fire_danger: ["danger", "risk"],
      }[name] ?? layers);
  let from = stamp - (a.period === "7d" ? 7 * day : day),
    to = stamp + 1;
  if (map) {
    from =
      stamp -
      ({ "24h": day, "7d": 7 * day, "30d": 30 * day }[a.period] ?? 7 * day);
    if (!a.period && a.from && a.to) {
      from = Date.parse(a.from);
      to = Date.parse(a.to) + day;
    }
    if (
      !Number.isFinite(from + to) ||
      from < stamp - (a.filter === "selected" ? 1830 : 31) * day
    )
      return { error: "outside_window" };
  } else if (a.date) {
    from = Date.parse(a.date + "T00:00:00+07:00");
    to = from + day;
  } else if (a.id) {
    from = 0;
  }
  const matches = await rows(
    db,
    baseSQL +
      ` AND province IN (SELECT value FROM json_each(?))
 AND kind IN (SELECT value FROM json_each(?)) AND (kind IN ('danger','risk') OR (stamp>=? AND stamp<?) OR (kind='wildfire' AND stamp>=? AND stamp<?))
 AND (? IS NULL OR id=?) AND (?=0 OR json_extract(payload,'$.selected')=1)
 ORDER BY stamp,id LIMIT 10001`,
    JSON.stringify(geo),
    JSON.stringify(kinds.filter((k) => permitted.includes(k))),
    Math.floor(from / hour) * hour,
    to,
    Date.parse(localDay(from) + "T00:00:00+07:00"),
    to,
    a.id ?? null,
    a.id ?? null,
    map && a.filter === "selected" ? 1 : 0,
  );
  if (matches.length > 10000) return { error: "narrow_query" };
  const current = await db
    .prepare("SELECT version FROM release WHERE id=1")
    .first();
  if (current?.version !== release.version) return { error: "retry_release" };
  let items = matches.map(project);
  if (map)
    return mapResponse(
      map,
      a,
      info,
      a.province ? items.filter((x) => x.province_code === a.province) : items,
    );
  if (a.verification)
    items = items.filter((x) => x.verification === a.verification);
  if (a.commune) {
    const normalize = (x) =>
      x
        ?.toLocaleLowerCase("vi")
        .replace(/^(xã|phường|đặc khu)\s+/, "")
        .trim();
    items = items.filter(
      (x) => normalize(x.commune ?? x.area) === normalize(a.commune),
    );
    const choices = [...new Set(items.map((x) => x.province_code))];
    if (choices.length > 1) return { ...info, choices };
    for (const k of layers)
      if (!items.some((x) => x.kind === k)) coverage[k].status = "unavailable";
  }
  if (name === "get_fire_summary") {
    const count = (kind, field, value) =>
      coverage[kind].status === "unavailable" ||
      (["risk", "danger"].includes(kind) && coverage[kind].status === "stale")
        ? null
        : items.filter((x) => x.kind === kind && (!field || x[field] === value))
            .length;
    return {
      ...info,
      provinces: geo,
      hotspots: count("hotspot"),
      wildfires: {
        field: count("wildfire", "verification", "field"),
        document: count("wildfire", "verification", "document"),
      },
      areas: Object.fromEntries(
        ["III", "IV", "V"].map((v) => [v, count("danger", "level", v)]),
      ),
    };
  }
  if (name === "check_nearby") {
    const radius = a.radius_km ?? 5;
    const regions = new Map(
      matches
        .filter((x) => x.kind === "danger")
        .map((r) => [r.id, JSON.parse(r.payload).cells ?? []]),
    );
    if (![...regions.values()].some((c) => c.length))
      coverage.danger = { status: "unavailable", checked_at: null };
    items = items.flatMap((x) => {
      if (x.kind === "danger") {
        const nearby = regions.get(x.id)?.some((key) => {
          const lat = ((key % 1000) + 0.5) / 20,
            lon = (Math.floor(key / 1000) + 0.5) / 20;
          return distance({ lat, lon }, a) <= radius + 4;
        });
        return nearby ? [{ ...x, boundary_uncertain: true }] : [];
      }
      const km = distance(x, a),
        margin = x.location_precision_m / 1000;
      return km <= radius + margin
        ? [{ ...x, boundary_uncertain: Math.abs(km - radius) <= margin }]
        : [];
    });
    info.radius_km = radius;
  }
  const page = items.slice(offset, offset + limit);
  const results =
    name === "check_nearby"
      ? Object.fromEntries(
          ["hotspot", "wildfire", "danger", "risk"].map((k) => [
            k,
            page.filter((x) => x.kind === k),
          ]),
        )
      : page;
  return {
    ...info,
    items: results,
    next_cursor:
      items.length > offset + limit
        ? release.version + "." + (offset + limit)
        : null,
  };
}
export default {
  async fetch(request, env) {
    try {
      if (request.method !== "POST") return json({ error: "method" }, 405);
      const input = await request.json();
      const meter = startMeter();
      const result = await read(
        { ...env, PUBLISHED: measured(env.PUBLISHED, meter) },
        input,
      );
      return json(
        result,
        result.error
          ? ["not_published", "retry_release", "data_unavailable"].includes(
              result.error,
            )
            ? 503
            : 400
          : 200,
        input.map
          ? {}
          : {
              "X-FT-Rows-Read": String(meter.read),
              "X-FT-Rows-Written": String(meter.written),
            },
      );
    } catch {
      return json({ error: "unavailable" }, 503);
    }
  },
};
