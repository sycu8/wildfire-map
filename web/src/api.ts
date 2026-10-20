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

async function readJson(url: string, signal?: AbortSignal): Promise<unknown> {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new ApiError(response.status, url);
  return response.json() as Promise<unknown>;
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
  try {
    const response = await fetch(url, { signal });
    if (response.ok) return { ok: true, body: await response.json() };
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

export async function fetchBundle(
  preset: Preset,
  cursor = 1,
  onUpdate?: (bundle: Bundle) => void,
  signal?: AbortSignal,
): Promise<Bundle> {
  const statsRange = rangeFor(preset);
  const points = mapWindow(preset, cursor);
  const windowQuery = new URLSearchParams({ from: points.from, to: points.to, bbox: QUERY_BBOX, cell: HEAT_CELL });
  const detectionQuery = new URLSearchParams({ from: points.from, to: points.to, bbox: QUERY_BBOX, limit: DETECT_LIMIT });
  const statsQuery = new URLSearchParams({ from: statsRange.from, to: statsRange.to });
  const statsUrl = `/api/stats?${statsQuery}`;
  const metaUrl = "/api/meta";
  const [detections, provinces, statsTry, metaTry] = await Promise.all([
    readJson(`/api/detections?${detectionQuery}`, signal),
    readJson("/api/provinces", signal),
    readOnce(statsUrl, signal),
    readOnce(metaUrl, signal),
  ]);
  const page = parseDetections(detections);
  const heat = page.truncated ? parseHeat(await readJson(`/api/heat?${windowQuery}`, signal).catch(() => null)) : null;
  let statsBody: unknown | null = statsTry.ok ? statsTry.body : null;
  let metaBody: unknown | null = metaTry.ok ? metaTry.body : null;
  const build = (): Bundle => {
    const stats = parseStats(statsBody);
    return {
      fires: page.fires,
      heat: heat && heat.length ? heat : null,
      total: page.total,
      truncated: page.truncated,
      provinces: parseProvinces(provinces),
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

export function loadBundle(
  preset: Preset,
  demo: boolean,
  cursor = 1,
  onUpdate?: (bundle: Bundle) => void,
  signal?: AbortSignal,
): Promise<Bundle> {
  return demo ? Promise.resolve(demoBundle()) : fetchBundle(preset, cursor, onUpdate, signal);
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
