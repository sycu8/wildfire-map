import {forestLayer, type IncidentSummary } from "../../shared/incidents.ts";
import { isHistory, rangeMillis } from "./parse.ts";
import { demoBundle, type Bundle } from "./demo.ts";
import {
  parseDetections,
  parseFireDetail,
  parseFireScar,
  parseHeat,
  parseMeta,
  parseProvinces,
  HEAT_CELL,
  mapWindow,
  parseStats,
  rangeFor,
  type FireDetail,
  type Preset,
} from "./parse.ts";

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, url: string) {
    super(`${status} ${url}`);
    this.name = "ApiError";
    this.status = status;
  }
}

export type { Bundle };

const QUERY_BBOX = "102,6.5,117.5,23.5";
/** Default and the cap the map asks for. The API allows 1..10000. */
const DETECT_LIMIT = "5000";

/** Short-lived, bounded memory cache; only successful public responses are reused. */
const responseCache = new Map<string, {body: unknown; expires: number}>();
const CACHE_TTL_MS = 300_000;
const CACHE_LIMIT = 32;
function cachedBody(url: string): {body: unknown} | undefined {
  const entry = responseCache.get(url);
  if (!entry || entry.expires <= Date.now()) {
    responseCache.delete(url);
    return undefined;
  }
  return entry;
}
function cacheBody(url: string, body: unknown, response: Response): void {
  const control = response.headers.get("Cache-Control") ?? "";
  if (/no-store|no-cache|private/i.test(control)) return;
  const maxAge = /(?:^|,)\s*max-age=(\d+)/i.exec(control);
  const age = Number(response.headers.get("Age") ?? 0) || 0;
  const ttl = maxAge ? Math.min(CACHE_TTL_MS, Math.max(0, Number(maxAge[1]) - age) * 1000) : CACHE_TTL_MS;
  if (ttl <= 0) return;
  responseCache.delete(url);
  responseCache.set(url, {body, expires: Date.now() + ttl});
  while (responseCache.size > CACHE_LIMIT) {
    const oldest = responseCache.keys().next().value;
    if (oldest !== undefined) responseCache.delete(oldest);
  }
}

async function readJson(url: string, signal?: AbortSignal): Promise<unknown> {
  signal?.throwIfAborted();
  const hit = cachedBody(url);
  if (hit) return hit.body;
  let response = await fetch(url, { signal });
  // A short, bounded retry covers transient 5xx reads without hiding permanent errors.
  if (response.status >= 500 && response.status <= 599) {
    await response.body?.cancel();
    await wait(250, signal);
    signal?.throwIfAborted();
    response = await fetch(url, { signal });
  }
  if (!response.ok) throw new ApiError(response.status, url);
  const body: unknown = await response.json();
  signal?.throwIfAborted();
  cacheBody(url, body, response);
  return body;
}

/** First gaps between retries. After these, wait 60 seconds or Retry-After. */
const BACKOFF_MS = [2_000, 4_000, 8_000, 16_000];
const STEADY_MS = 60_000;

/** Delay before the next stats or meta try. `attempt` 0 is the first wait. */
export function nextSoftDelay(attempt: number, retryAfterMs: number | null): number {
  if (attempt < BACKOFF_MS.length) return BACKOFF_MS[attempt];
  if (retryAfterMs != null && retryAfterMs > 0) return retryAfterMs;
  return STEADY_MS;
}

function retryAfterHeader(header: string | null): number | null {
  if (!header) return null;
  const seconds = Number(header);
  if (Number.isFinite(seconds)) return Math.max(0, seconds) * 1000;
  const when = Date.parse(header);
  if (Number.isFinite(when)) return Math.max(0, when - Date.now());
  return null;
}

type SoftTry = { ok: true; body: unknown } | { ok: false; retryAfterMs: number | null };

/** One stats or meta read. A 500 or 503 can be retried. Any other status throws. */
async function readOnce(url: string, signal?: AbortSignal): Promise<SoftTry> {
  signal?.throwIfAborted();
  const hit = cachedBody(url);
  if (hit) return { ok: true, body: hit.body };
  try {
    const response = await fetch(url, { signal });
    if (response.ok) {
      const body: unknown = await response.json();
      signal?.throwIfAborted();
      cacheBody(url, body, response);
      return { ok: true, body };
    }
    if (response.status !== 500 && response.status !== 503) throw new ApiError(response.status, url);
    return { ok: false, retryAfterMs: retryAfterHeader(response.headers.get("Retry-After")) };
  } catch (error) {
    if (error instanceof ApiError || signal?.aborted) throw error;
    return { ok: false, retryAfterMs: null };
  }
}

function wait(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve();
      return;
    }
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
  });
}

/** Keep trying after the first miss. The map already drew detections. */
function watchSoft(url: string, signal: AbortSignal, onBody: (body: unknown) => void): void {
  void (async () => {
    let attempt = 0;
    let retryAfterMs: number | null = null;
    while (!signal.aborted) {
      await wait(nextSoftDelay(attempt, retryAfterMs), signal);
      if (signal.aborted) return;
      const result = await readOnce(url, signal);
      if (signal.aborted) return;
      if (result.ok) {
        onBody(result.body);
        return;
      }
      retryAfterMs = result.retryAfterMs;
      attempt += 1;
    }
  })();
}

export async function provinceRecent(preset: Preset, province: string, selectedOnly: boolean, signal?: AbortSignal) {
  const {from, to} = mapWindow(preset, 1);
  const query = new URLSearchParams({from, to, province, limit: "5", bbox: QUERY_BBOX});
  if (selectedOnly) query.set("filter", "selected");
  if (!isHistory(preset)) {
    query.set("period",preset);
    query.set("asof",String(Math.floor(Date.now()/300000)*300000));
  }
  return parseDetections(await readJson(`/api/detections?${query}`, signal)).fires;
}

// Request real observations in disjoint calendar ranges. Never reuse a cell centre as a point.
async function observationMap(query: URLSearchParams, reports: Set<string>, signal?: AbortSignal) {
  const selected = query.get("filter") === "selected";
  const day = 86400000;
  type Point = NonNullable<Bundle["mapPoints"]>[number];
  async function read(from: string, to: string): Promise<Point[]> {
    const params = new URLSearchParams(query);
    params.set("format","points");
    params.delete("cell");
    params.set("from",from);
    params.set("to",to);
    try {
      const body = await readJson("/api/heat?" + params, signal) as {points: unknown[]};
      if (!Array.isArray(body?.points)) throw Error("Missing observation rows");
      return body.points.map(row => {
        if (!Array.isArray(row)) throw Error("Invalid observation");
        const [lon, lat, frp, id, provinceCode] = row;
        if (!Number.isFinite(lon) || !Number.isFinite(lat) || !id || (frp !== null && !Number.isFinite(frp))) {
          throw Error("Invalid observation coordinates");
        }
        return { lon, lat, frp, id, provinceCode, verified: reports.has(id), suspected: selected };
      });
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 413 || from >= to || params.has("period")) throw error;
      const middle = Date.parse(from) + Math.floor((Date.parse(to) - Date.parse(from)) / (2 * day)) * day;
      const left = await read(from, new Date(middle).toISOString().slice(0,10));
      return left.concat(await read(new Date(middle + day).toISOString().slice(0,10), to));
    }
  }
  const start = query.get("from")!, end = query.get("to")!;
  if (query.has("period")) return read(start, end);
  // Selected history fits the compact endpoint on most dates. It splits
  // 413 responses itself. Retain the calendar fallback on transient errors.
  if(selected){
    try{return await read(start,end)}
    catch(error){
      signal?.throwIfAborted();
      if(!(error instanceof ApiError)||error.status<500)throw error;
    }
  }
  const ranges: [string, string][] = [];
  for (let year = Number(end.slice(0,4)); year >= Number(start.slice(0,4)); year--) {
    // Smaller recent slices avoid reloading a whole year when the daily window advances.
    const months = year === Number(end.slice(0,4)) ? 3 : 12;
    for (let month = 12 - months; month >= 0; month -= months) {
      const first = new Date(Date.UTC(year, month, 1)).toISOString().slice(0,10);
      const last = new Date(Date.UTC(year, month + months, 0)).toISOString().slice(0,10);
      if (last >= start && first <= end) ranges.push([first < start ? start : first, last > end ? end : last]);
    }
  }
  const result: Point[][] = [];
  let next = 0;
  async function worker() {
    while (next < ranges.length) {
      const index = next++;
      result[index] = await read(...ranges[index]);
    }
  }
  await Promise.all([worker(), worker(), worker(), worker()]);
  return result.flat();
}

// Share a complete public window with the on-device 5 km check. No GPS
// information is included. A cancelled or truncated window has its own fallback.
type WindowRead={page:ReturnType<typeof parseDetections>;metadata:unknown};
let recentRead:{cutoff:number;read:Promise<WindowRead|null>}|undefined;
export async function currentWindow(now:number){
  if(!recentRead||recentRead.cutoff!==Math.floor(now/300000)*300000)return null;
  let timer:ReturnType<typeof setTimeout>|undefined;
  try{return await Promise.race([recentRead.read,new Promise<null>(resolve=>{timer=setTimeout(()=>resolve(null),1500)})]);}
  finally{clearTimeout(timer)}
}

export async function fetchBundle(
  preset: Preset,
  cursor = 1,
  onUpdate?: (bundle: Bundle) => void,
  signal?: AbortSignal,
  selectedOnly = false,
  exactMap = false,
): Promise<Bundle> {
  const statsRange = rangeFor(preset);
  const points = mapWindow(preset, cursor);
  const windowQuery = new URLSearchParams({ from: points.from, to: points.to, bbox: QUERY_BBOX, cell: HEAT_CELL });
  const detectionQuery = new URLSearchParams({ from: points.from, to: points.to, bbox: QUERY_BBOX, limit: DETECT_LIMIT });
  const statsQuery = new URLSearchParams({ from: statsRange.from, to: statsRange.to });
  const historical = isHistory(preset);
  const cutoff = String(Math.floor(Date.now()/300000)*300000);
  if (historical && !selectedOnly) detectionQuery.set("limit","80");
  const compactHistory=historical && selectedOnly && exactMap;
  if(compactHistory)detectionQuery.set("limit","160");
  for (const query of [statsQuery,detectionQuery,windowQuery]) {
    if (selectedOnly) query.set("filter","selected");
    if (!historical) { query.set("period",preset); query.set("asof",cutoff); }
  }
  if(!historical&&!selectedOnly&&exactMap){
    detectionQuery.set("sources","combined");
    statsQuery.set("sources","combined");
  }
  const statsUrl = `/api/stats?${statsQuery}`;
  const metaUrl = "/api/meta";
  // Begin independent reads together; a slow aggregate must not block the map.
  let statsBody: unknown | null = null;
  let metaBody: unknown | null = null;
  let softReady = false;
  const metadata=readOnce(metaUrl,signal);
  const soft = Promise.allSettled([
    readOnce(statsUrl, signal).then(result => { if (result.ok) statsBody = result.body; return result; }),
    metadata.then(result => { if (result.ok) metaBody = result.body; return result; }),
  ]).then(results => { softReady = true; return results; });
  const grid = () => readJson(`/api/heat?${windowQuery}`, signal).catch(() => null);
  const earlyGrid = !exactMap && historical && !selectedOnly ? grid() : null;
  // Read coordinates and lightweight recent details concurrently. An
  // aborted request must never publish results into the next preset.
  const historyPoints=compactHistory?observationMap(windowQuery,new Set(),signal)
    .then(points=>({points}),error=>({error})):null;
  const detections=readJson(`/api/detections?${detectionQuery}`, signal).then(parseDetections);
  if(detectionQuery.has("sources")){
    recentRead={cutoff:Number(cutoff),read:Promise.all([detections,metadata]).then(([page,meta])=>
      !page.truncated && page.passes && meta.ok ? {page,metadata:meta.body} : null).catch(()=>null)};
  }
  const [page, provinces] = await Promise.all([detections,readJson("/api/provinces", signal)]);
  // Publish usable points while the aggregate loads. Small responses never
  // need an extra heat query, even for a multi-year history preset.
  const heatRequest = page.truncated && !exactMap ? earlyGrid ?? grid() : null;
  let mapPoints: Bundle["mapPoints"];
  let partialMap=false;
  let heat: ReturnType<typeof parseHeat> | null = null;
  const parsedProvinces = parseProvinces(provinces);
  const build = (): Bundle => {
    const stats = parseStats(statsBody);
    return {
      publication:page.publication, fires: page.fires,
      passes:page.passes,combinedTotal:page.combinedTotal,cutoff:Number(cutoff),
      mapPoints,
      heat: heat && heat.length ? heat : null,
      total: page.total,
      truncated: page.truncated,partialMap,
      provinces: parsedProvinces,
      stats,
      statsLive: statsBody != null,
      metaLive: metaBody != null,
      meta: parseMeta(metaBody),
      from: points.from,
      to: points.to,
      demo: false,
      landcoverPending: page.landcoverPending || stats.landcoverPending,
      verified: page.verified,
    };
  };
  signal?.throwIfAborted();
  if (page.truncated && exactMap) {
    onUpdate?.(build());
    try {
      const reports = new Set(page.verified.flatMap(item => item.id ? [item.id] : []));
      if(historyPoints){
        const loaded=await historyPoints;
        if("error" in loaded)throw loaded.error;
        mapPoints=loaded.points;
        for(const point of mapPoints)point.verified=!!point.id&&reports.has(point.id);
      }else mapPoints = await observationMap(windowQuery, reports, signal);
      signal?.throwIfAborted();
    } catch (error) {
      signal?.throwIfAborted();
      // Preserve the genuine preview and the explicit partial-count notice on a failed shard.
      partialMap=true;
      console.warn("Could not load full observation map", error);
    }
  }
  if (heatRequest) {
    // Allow a fast grid to paint once, while preserving progressive loading
    // on slow links. Never leave a preview timer running after cancellation.
    const preview = setTimeout(() => { if (!signal?.aborted) onUpdate?.(build()); }, 120);
    try { heat = parseHeat(await heatRequest); }
    finally { clearTimeout(preview); }
    signal?.throwIfAborted();
    if (!heat.length && page.total > 0) {
      await wait(450, signal);
      heat = parseHeat(await grid());
      if (!heat.length) throw new Error("Incomplete map grid");
    }
    signal?.throwIfAborted();
  }
  if (!softReady && onUpdate) onUpdate(build());
  const [statsResult, metaResult] = await soft;
  if (statsResult.status === "rejected") throw statsResult.reason;
  if (metaResult.status === "rejected") throw metaResult.reason;
  const statsTry = statsResult.value;
  const metaTry = metaResult.value;
  signal?.throwIfAborted();
  if (signal && onUpdate) {
    if (!statsTry.ok) {
      watchSoft(statsUrl, signal, (body) => {
        statsBody = body;
        onUpdate(build());
      });
    }
    if (!metaTry.ok) {
      watchSoft(metaUrl, signal, (body) => {
        metaBody = body;
        onUpdate(build());
      });
    }
  }
  return build();
}

// A confirmed-only map needs boundaries, not a multi-year satellite query.
export async function caseMapBase(preset: Preset, signal: AbortSignal): Promise<Bundle> {
  const provinces = parseProvinces(await readJson("/api/provinces", signal));
  return { ...rangeFor(preset), provinces, fires: [], verified: [], heat: null, total: 0,
    truncated: false, demo: false, landcoverPending: false, stats: parseStats(null),
    meta: parseMeta(null), statsLive: true, metaLive: true };
}

export async function mapCases(preset: Preset, suspects: boolean, verified: boolean, signal: AbortSignal, sources=true) {
  const { fromMs, toMs } = rangeMillis(preset);
  const query = new URLSearchParams({ from: new Date(fromMs).toISOString(), to: new Date(toMs).toISOString(), limit: "100" });
  if (!sources && (!suspects || !verified)) query.set("state", suspects ? "suspected" : "confirmed");
  const cases = new Map<string, IncidentSummary>();
  const cursors = new Set<string>();
  for (;;) {
    const response = await fetch("/api/incidents?" + query, { cache: "no-store", signal });
    if (!response.ok) throw new ApiError(response.status, response.url);
    const page = await response.json() as {items: IncidentSummary[]; next_cursor?: string | null};
    for (const item of page.items) {
      const layer=forestLayer(item);
      if ((suspects && layer==="suspected") || (sources && layer==="source") || (verified && layer==="verified")) cases.set(item.id,item);
    }
    if (!page.next_cursor) break;
    if (cursors.has(page.next_cursor)) throw new Error("Repeated incident cursor");
    cursors.add(page.next_cursor);
    query.set("cursor", page.next_cursor);
  }
  return [...cases.values()].sort((a, b) => Number(a.evidence_state === "confirmed") - Number(b.evidence_state === "confirmed"));
}

export function loadBundle(
  preset: Preset,
  demo: boolean,
  cursor = 1,
  onUpdate?: (bundle: Bundle) => void,
  signal?: AbortSignal,
  selectedOnly = false,
  exactMap = false,
): Promise<Bundle> {
  return demo ? Promise.resolve(demoBundle()) : fetchBundle(preset, cursor, onUpdate, signal, selectedOnly, exactMap);
}

/** One public fire. A 404 or a bad body is null, so the panel can say there is no record. */
export async function fetchFire(id: string): Promise<FireDetail | null> {
  const response = await fetch(`/api/fire/${encodeURIComponent(id)}`);
  if (!response.ok) return null;
  return parseFireDetail(await response.json());
}

/** `GET /api/fire/:id` when the route exists. A missing route leaves the drawn scar in place. */
export async function fetchFireScar(id: string): Promise<[number, number][] | null> {
  try {
    const response = await fetch(`/api/fire/${encodeURIComponent(id)}`);
    if (!response.ok) return null;
    const type = response.headers.get("content-type") ?? "";
    if (!type.includes("json")) return null;
    return parseFireScar(await response.json());
  } catch {
    return null;
  }
}
