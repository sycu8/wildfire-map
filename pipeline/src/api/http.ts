import { publicCodes, sharedMapResponse, type MapCache } from "./map-cache.ts";
import { boundaryFileResponse, isDataPath } from "../boundaries/public.ts";
import { bundledArticles,type Article } from "../seo/articles.ts";
import { handleSite } from "../seo/routes.ts";
import { isTilePath, tileResponse, type TileBucket } from "../tiles/route.ts";
import { applyCors, corsDecision } from "./cors.ts";
import { cacheSeconds, isApiPath, json, routeApi, type ApiDeps } from "./handler.ts";

export interface ResponseCache {
  match(request: Request): Promise<Response | undefined>;
  put(request: Request, response: Response): Promise<void>;
}

export interface AssetFetcher {
  fetch(request: Request): Promise<Response>;
}

export interface HttpDeps extends ApiDeps {
  mapCache?: MapCache;
  published?: (path:string)=>Promise<Article[]>;
  cache?: ResponseCache | null;
  /**
   * Deploy id mixed into the Workers Cache API key for JSON routes.
   * A new Worker version misses the previous entries.
   */
  cacheVersion?: string | null;
  assets?: AssetFetcher | null;
  tiles?: TileBucket | null;
}

/**
 * Cache API key for a public JSON route. The path prefix is not a route.
 * It only separates entries so the next deploy does not reuse the last JSON.
 */
export function apiCacheKey(request: Request, version: string): Request {
  const url = new URL(request.url);
  const tag = encodeURIComponent(version);
  const path = url.pathname.startsWith("/") ? url.pathname : `/${url.pathname}`;
  url.pathname = `/__cache/${tag}${path}`;
  return new Request(url.toString(), { method: "GET" });
}

/**
 * Public read API, map tiles from R2, boundary files, /health, and the HTML
 * site. `/tiles/*` and `/data/*` never fall through to the SPA. HTML routes,
 * robots.txt, sitemap.xml, llms.txt, and unknown pages are answered here so
 * a missing URL is a real 404, not index.html with status 200.
 */
export async function handleRequest(request: Request, deps: HttpDeps): Promise<Response> {
  const url = new URL(request.url);
  if (isTilePath(url.pathname)) return handleTiles(request, deps);
  if (isDataPath(url.pathname)) return handleBoundary(request, url.pathname);
  if (!isApiPath(url.pathname) && url.pathname !== "/health") {
    const dynamic = deps.published && /^\/(?:bai-viet(?:\/|$)|sitemap\.xml|llms\.txt)/i.test(url.pathname)
      ? await deps.published(url.pathname).catch(()=>[]) : [];
    return handleSite(request, deps.assets ?? null, [...dynamic,...bundledArticles], {
      api: deps.api,
      notices: deps.notices,
      objects: deps.objects,
      now: deps.now,
    });
  }

  const cors = corsDecision(request);
  if (!cors.allow) return json({ error: "cross_origin" }, 403);

  if (request.method === "OPTIONS") {
    const headers = new Headers({ Allow: "GET, HEAD, OPTIONS" });
    applyCors(headers, cors);
    return new Response(null, { status: 204, headers });
  }
  if (request.method !== "GET" && request.method !== "HEAD") {
    return withCors(json({ error: "method_not_allowed" }, 405), cors);
  }
  if (url.pathname === "/health") {
    return withCors(json({ ok: true, service: "vn-wildfire" }), cors);
  }

  if (url.pathname === "/api/spread") return withCors(await spreadCached(request, deps), cors);

  // Public case decisions immediately supersede raw observations in selected views.
  const bypass = url.searchParams.get("filter")==="selected" || request.headers.has("Authorization");
  const seconds = bypass ? 0 : cacheSeconds(url.pathname);
  const shared = request.method === "GET" && seconds > 0 && !url.searchParams.has("filter") &&
    ["/api/meta","/api/detections","/api/stats","/api/heat","/api/provinces"].includes(url.pathname) ? deps.mapCache : undefined;
  const origin = () => routeApi(url,shared ? {...deps,provinceCodes: since=>publicCodes(shared,deps,since)} : deps);
  const response = await cached(
    request,
    seconds > 0 ? (deps.cache ?? null) : null,
    shared ? () => sharedMapResponse(shared,url,deps.now?.getTime() ?? Date.now(),seconds,origin) : origin,
    (status) => {
      if (url.pathname === "/api/ahp") {
        return status === 200 && url.searchParams.get("debug") === "1" ? "public, max-age=0" : "no-store";
      }
      return status === 200 && seconds > 0 ? `public, max-age=${seconds}` : "no-store";
    },
    deps.cacheVersion ?? null,
    deps.now,
  );
  return withCors(response, cors);
}

async function handleBoundary(request: Request, pathname: string): Promise<Response> {
  const cors = corsDecision(request);
  if (!cors.allow) return json({ error: "cross_origin" }, 403);
  if (request.method === "OPTIONS") {
    const headers = new Headers({ Allow: "GET, HEAD, OPTIONS" });
    applyCors(headers, cors);
    return new Response(null, { status: 204, headers });
  }
  if (request.method !== "GET" && request.method !== "HEAD") {
    return withCors(json({ error: "method_not_allowed" }, 405), cors);
  }
  return withCors(boundaryFileResponse(pathname), cors);
}

async function handleTiles(request: Request, deps: HttpDeps): Promise<Response> {
  const cors = corsDecision(request);
  if (!cors.allow) return json({ error: "cross_origin" }, 403);
  if (request.method === "OPTIONS") {
    const headers = new Headers({ Allow: "GET, HEAD, OPTIONS" });
    applyCors(headers, cors);
    return new Response(null, { status: 204, headers });
  }
  const response = await cached(
    request,
    deps.cache ?? null,
    () => tileResponse(request, deps.tiles ?? null),
    (status) => (status === 200 ? null : status === 404 ? null : "no-store"),
  );
  return withCors(response, cors);
}

/**
 * A live spread object can sit in the cache for five minutes.
 * A simulation must not: the next cron may have written real cells.
 */
async function spreadCached(request: Request, deps: HttpDeps): Promise<Response> {
  const version = deps.cacheVersion ?? null;
  const key = version ? apiCacheKey(request, version) : new Request(request.url, { method: "GET" });
  const cache = deps.cache ?? null;
  if (cache && request.method === "GET") {
    const hit = await safeCacheMatch(cache, key);
    const control = hit?.headers.get("Cache-Control") ?? "";
    if (hit && control.includes("max-age") && !control.includes("no-store")) return hit;
  }
  const produced = await routeApi(new URL(request.url), deps);
  const headers = new Headers(produced.headers);
  const live = headers.get("x-spread-mode") === "cache" && produced.status === 200;
  headers.delete("x-spread-mode");
  headers.set("Cache-Control", live ? "public, max-age=300" : "no-store");
  const response = new Response(produced.body, { status: produced.status, headers });
  if (live && cache && request.method === "GET") await safeCachePut(cache, key, response.clone());
  return response;
}

async function cached(
  request: Request,
  cache: ResponseCache | null,
  produce: () => Promise<Response>,
  cacheControl: (status: number) => string | null,
  version: string | null = null,
  now?: Date,
): Promise<Response> {
  const key = version ? apiCacheKey(request, version) : new Request(request.url, { method: "GET" });
  if (cache && request.method === "GET") {
    const hit = await safeCacheMatch(cache, key);
    if (hit) {
      if (!hit.headers.has("X-FireTrace-Cache")) return hit;
      // A zone cache rule can extend max-age. Enforce our own absolute
      // expiry and never hand the browser another full TTL on a hit.
      const remaining = Math.floor((Number(hit.headers.get("X-FireTrace-Expires")) - (now?.getTime() ?? Date.now())) / 1000);
      if (remaining > 0 && remaining <= 300) {
        const headers = new Headers(hit.headers);
        headers.delete("Expires");
        headers.delete("Age");
        headers.set("Cache-Control","public, max-age="+remaining);
        headers.set("X-FireTrace-Cache","edge");
        return new Response(hit.body,{headers,status:hit.status});
      }
    }
  }
  const produced = await produce();
  const headers = new Headers(produced.headers);
  const override = cacheControl(produced.status);
  if (override && !headers.has("X-FireTrace-Cache")) headers.set("Cache-Control", override);
  const response = new Response(produced.body, { status: produced.status, headers });
  if (cache && request.method === "GET" && (response.status === 200 || response.status === 404) && override !== "no-store") {
    await safeCachePut(cache, key, response.clone());
  }
  return response;
}

function withCors(response: Response, cors: ReturnType<typeof corsDecision>): Response {
  const headers = new Headers(response.headers);
  applyCors(headers, cors);
  return new Response(response.body, { status: response.status, headers });
}

/** Cache availability must not determine whether a healthy origin API succeeds. */
export async function safeCacheMatch(cache: ResponseCache, key: Request): Promise<Response | undefined> {
  try {
    return await cache.match(key);
  } catch {
    return undefined;
  }
}

export async function safeCachePut(cache: ResponseCache, key: Request, response: Response): Promise<void> {
  try {
    await cache.put(key, response);
  } catch {
    // A failed cache write must not turn a successful API response into an error.
  }
}
