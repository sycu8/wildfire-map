import {bulletinDocument} from "./bulletin.ts";
import {BULLETIN_KEY,type Bulletin} from "../news/bulletin.ts";
import { PROJECT_CARD_PATH, isCanonicalHost } from "./copy.ts";
import { loadProvincePage } from "../province/page.ts";
import type { NoticeRead } from "../province/notices.ts";
import { EMPTY_FRESHNESS, type FireRead } from "../store/read.ts";
import { articleBySlug, bundledArticles, type Article } from "./articles.ts";
import { withTagManager } from "./tag-manager.ts";
import { CHECKLIST_HTML } from "./checklist-html.ts";
import { llmsTxt, robotsTxt, sitemapXml } from "./files.ts";
import {
  aboutDocument,
  articleDocument,
  articlesIndexDocument,
  extractSpaTags,
  fireDocument,
  homeDocument,
  notFoundDocument,
  provinceDocument,
  renderDocument,
  type SpaTags,
} from "./html.ts";
import { provinceBySlug } from "./provinces.ts";

/** Canonical checklist URL. `/lam-gi.html` redirects here. */
export const CHECKLIST_PATH = "/lam-gi";

export interface SitePageRead {
  objects?: {getJson(key:string):Promise<unknown>} | null;
  api: FireRead;
  notices?: NoticeRead | null;
  now?: Date;
}

export interface SiteAssets {
  fetch(request: Request): Promise<Response>;
}

type PageKind =
  | { kind: "home" }
  | { kind: "about" }
  | { kind: "province"; slug: string }
  | { kind: "bulletin" }
  | { kind: "articles" }
  | { kind: "article"; slug: string }
  | { kind: "fire"; id: string }
  | { kind: "robots" }
  | { kind: "sitemap" }
  | { kind: "llms" };

export type SiteMatch =
  | { type: "redirect"; pathname: string }
  | { type: "asset" }
  | { type: "not_found" }
  | { type: "checklist" }
  | { type: "page"; page: PageKind };

function decodePath(pathname: string): string | null {
  try {
    return decodeURIComponent(pathname);
  } catch {
    return null;
  }
}

function pageFor(stripped: string, articles: readonly Article[]): PageKind | null {
  const fire = /^\/fire\/([A-Za-z0-9_-]{1,96})$/.exec(stripped);
  if (fire) return { kind: "fire", id: fire[1] };
  const lower = stripped.toLowerCase();
  if (lower === "/") return { kind: "home" };
  if (lower === "/about") return { kind: "about" };
  if (lower === "/robots.txt") return { kind: "robots" };
  if (lower === "/sitemap.xml") return { kind: "sitemap" };
  if (lower === "/llms.txt") return { kind: "llms" };
  const province = /^\/tinh\/([^/]+)$/.exec(lower);
  if (province) {
    if (!provinceBySlug(province[1])) return null;
    return { kind: "province", slug: province[1] };
  }
  if (lower === "/ban-tin") return {kind:"bulletin"};
  if (lower === "/bai-viet") return { kind: "articles" };
  const article = /^\/bai-viet\/([^/]+)$/.exec(lower);
  if (article) {
    if (!articleBySlug(article[1], articles)) return null;
    return { kind: "article", slug: article[1] };
  }
  return null;
}

function canonicalPath(page: PageKind): string {
  if (page.kind === "home") return "/";
  if (page.kind === "about") return "/about";
  if (page.kind === "robots") return "/robots.txt";
  if (page.kind === "sitemap") return "/sitemap.xml";
  if (page.kind === "llms") return "/llms.txt";
  if (page.kind === "province") return `/tinh/${page.slug}`;
  if (page.kind === "bulletin") return "/ban-tin";
  if (page.kind === "articles") return "/bai-viet";
  if (page.kind === "fire") return `/fire/${page.id}`;
  return `/bai-viet/${page.slug}`;
}

function isAssetPath(pathname: string): boolean {
  if (pathname.startsWith("/assets/") || pathname.startsWith("/licenses/")) return true;
  return /\.[a-z0-9]+$/i.test(pathname);
}

/** Match a URL path to a public page, a static asset, a redirect, or a 404. */
export function matchSitePath(pathname: string, articles: readonly Article[] = bundledArticles): SiteMatch {
  const decoded = decodePath(pathname);
  if (decoded == null || decoded.includes("\0") || decoded.includes("\\") || decoded.startsWith("//")) {
    return { type: "not_found" };
  }
  const stripped = decoded.length > 1 && decoded.endsWith("/") ? decoded.slice(0, -1) : decoded;
  if (stripped === "/og.png") return { type: "redirect", pathname: PROJECT_CARD_PATH };
  const lower = stripped.toLowerCase();
  if (lower === CHECKLIST_PATH || lower === `${CHECKLIST_PATH}.html`) {
    if (pathname === CHECKLIST_PATH) return { type: "checklist" };
    return { type: "redirect", pathname: CHECKLIST_PATH };
  }
  const candidate = stripped === "/index.html" ? "/" : stripped;
  const page = pageFor(candidate, articles);
  if (page) {
    const canonical = canonicalPath(page);
    if (pathname !== canonical) return { type: "redirect", pathname: canonical };
    return { type: "page", page };
  }
  // /index.html already redirected to /. Any other HTML name is unknown.
  // The asset server would answer with index.html and status 200.
  if (decoded.toLowerCase().endsWith(".html") || stripped.toLowerCase().endsWith(".html")) {
    return { type: "not_found" };
  }
  if (isAssetPath(decoded) || isAssetPath(stripped)) return { type: "asset" };
  return { type: "not_found" };
}

function allowHeaders(): Headers {
  return new Headers({
    Allow: "GET, HEAD, OPTIONS",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
}

function canonicalRequest(requestUrl: string): boolean {
  try {
    return isCanonicalHost(new URL(requestUrl).hostname);
  } catch {
    return false;
  }
}

/** workers.dev, preview hosts, and the old hostname must not be indexed. */
function markNonCanonical(headers: Headers, requestUrl: string, force = false): void {
  if (force || !canonicalRequest(requestUrl)) headers.set("X-Robots-Tag", "noindex");
}

function textResponse(body: string, contentType: string, method: string, requestUrl: string): Response {
  const headers = new Headers({
    "content-type": contentType,
    "Cache-Control": "public, max-age=3600",
    "X-Content-Type-Options": "nosniff",
  });
  markNonCanonical(headers, requestUrl);
  if (method === "HEAD") return new Response(null, { status: 200, headers });
  return new Response(body, { status: 200, headers });
}

function htmlResponse(html: string, status: number, method: string, requestUrl: string): Response {
  const headers = new Headers({
    "content-type": "text/html; charset=utf-8",
    "Cache-Control": status !== 200 ? "no-store" : "no-cache",
    "X-Content-Type-Options": "nosniff",
  });
  markNonCanonical(headers, requestUrl, status === 404);
  if (method === "HEAD") return new Response(null, { status, headers });
  return new Response(status === 200 ? withTagManager(html, requestUrl) : html, { status, headers });
}

// A deployed assets binding is immutable for the lifetime of its Worker.
// Cache only extracted filenames, never a response body or an in-flight request.
const bundleTags = new WeakMap<SiteAssets, SpaTags>();
async function spaTags(assets: SiteAssets | null, requestUrl: string): Promise<SpaTags> {
  if (!assets) return { styles: "", scripts: "" };
  const previous = bundleTags.get(assets);
  if (previous) return previous;
  let shell = await assets.fetch(new Request(new URL("/index.html", requestUrl)));
  // Local `wrangler dev` answers /index.html with a redirect to /.
  if (!shell.ok) shell = await assets.fetch(new Request(new URL("/", requestUrl)));
  if (!shell.ok) return { styles: "", scripts: "" };
  const tags = extractSpaTags(await shell.text());
  if (tags.styles && tags.scripts && !/^(localhost|127\.0\.0\.1)$/.test(new URL(requestUrl).hostname)) {
    bundleTags.set(assets, tags);
  }
  return tags;
}

async function serveAsset(request: Request, assets: SiteAssets | null): Promise<Response> {
  if (!assets) return htmlResponse(renderDocument(notFoundDocument()), 404, request.method, request.url);
  const asset = await assets.fetch(request);
  const type = asset.headers.get("content-type") ?? "";
  const path = new URL(request.url).pathname;
  const expectsHtml = path === "/" || path.endsWith(".html");
  if (path.startsWith("/assets/") && (asset.status >= 400 || type.includes("text/html"))) {
    return new Response(null,{status:asset.status>=500?503:404,headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
  }
  if (!expectsHtml && asset.status === 200 && type.includes("text/html")) {
    return htmlResponse(renderDocument(notFoundDocument()), 404, request.method, request.url);
  }
  return asset;
}

function checklistResponse(method: string, requestUrl: string): Response {
  const headers = new Headers({
    "content-type": "text/html; charset=utf-8",
    "Cache-Control": "public, max-age=300",
    "X-Content-Type-Options": "nosniff",
  });
  markNonCanonical(headers, requestUrl);
  if (method === "HEAD") return new Response(null, { status: 200, headers });
  return new Response(CHECKLIST_HTML, { status: 200, headers });
}

const emptyPageRead: FireRead = {
  async queryFires() {
    return [];
  },
  async queryProvinceFires() {
    return [];
  },
  async countFires() {
    return 0;
  },
  async heat() {
    return [];
  },
  async counts() {
    return [];
  },
  async lastUpdated() {
    return null;
  },
  async provincesSince() {
    return [];
  },
  async lastRuns() {
    return [];
  },
  async freshness() {
    return EMPTY_FRESHNESS;
  },
};

/**
 * HTML pages, robots.txt, sitemap.xml, llms.txt, and real 404s.
 * `/` sets `data-hydrate="map"` so the SPA mounts the map. `/fire/<id>` sets
 * `data-hydrate="fire"` and the SPA renders the deep dive. About and article
 * pages set `data-hydrate="page"`. Province pages use the same flag and also
 * include the province view, which the client hydrates in place.
 * `/lam-gi` is the checklist. `/lam-gi.html` redirects to it.
 */
export async function handleSite(
  request: Request,
  assets: SiteAssets | null,
  articles: readonly Article[] = bundledArticles,
  read: SitePageRead | null = null,
): Promise<Response> {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: allowHeaders() });
  if (request.method !== "GET" && request.method !== "HEAD") {
    const headers = allowHeaders();
    headers.set("content-type", "text/html; charset=utf-8");
    markNonCanonical(headers, request.url);
    const html = renderDocument(notFoundDocument()).replace("<h1>Không tìm thấy trang / Page not found</h1>", "<h1>Phương thức không được hỗ trợ / Method not allowed</h1>");
    if (request.method === "HEAD") return new Response(null, { status: 405, headers });
    return new Response(html, { status: 405, headers });
  }

  const url = new URL(request.url);
  const match = matchSitePath(url.pathname, articles);
  if (match.type === "redirect") {
    const dest = new URL(request.url);
    dest.pathname = match.pathname;
    const headers = new Headers({ Location: dest.toString(), "Cache-Control": "public, max-age=3600" });
    markNonCanonical(headers, request.url);
    return new Response(null, { status: 301, headers });
  }
  if (match.type === "checklist") return checklistResponse(request.method, request.url);
  if (match.type === "asset") return serveAsset(request, assets);
  if (match.type === "not_found") return htmlResponse(renderDocument(notFoundDocument()), 404, request.method, request.url);

  const page = match.page;
  if (page.kind === "robots") return textResponse(robotsTxt(), "text/plain; charset=utf-8", request.method, request.url);
  if (page.kind === "sitemap") return textResponse(sitemapXml(articles), "application/xml; charset=utf-8", request.method, request.url);
  if (page.kind === "llms") return textResponse(llmsTxt(articles), "text/plain; charset=utf-8", request.method, request.url);

  const tags = await spaTags(assets, request.url);
  if (page.kind === "home") return htmlResponse(renderDocument(homeDocument(tags)), 200, request.method, request.url);
  if (page.kind === "about") return htmlResponse(renderDocument(aboutDocument(tags)), 200, request.method, request.url);
  if(page.kind==="bulletin"){
    const data=await read?.objects?.getJson(BULLETIN_KEY).catch(()=>null) as Bulletin|null;
    return htmlResponse(renderDocument(bulletinDocument(data,url.searchParams,tags)),200,request.method,request.url);
  }
  if (page.kind === "articles") return htmlResponse(renderDocument(articlesIndexDocument(articles, tags)), 200, request.method, request.url);
  if (page.kind === "fire") return htmlResponse(renderDocument(fireDocument(page.id, tags)), 200, request.method, request.url);
  if (page.kind === "province") {
    const province = provinceBySlug(page.slug);
    if (!province) return htmlResponse(renderDocument(notFoundDocument()), 404, request.method, request.url);
    const load = () => loadProvincePage(page.slug, {
      api: read?.api ?? emptyPageRead,
      notices: read?.notices,
      now: read?.now,
    });
    const data = await load().catch(async () => {
      await new Promise(resolve => setTimeout(resolve, 200 + Math.random() * 300));
      return load().catch(() => undefined);
    });
    if (data === undefined) return new Response("Dữ liệu tỉnh tạm thời chưa tải được. Vui lòng thử lại sau.", {
      status: 503, headers: { "Retry-After": "30", "Cache-Control": "no-store", "Content-Type": "text/plain; charset=utf-8" },
    });
    if (!data) return htmlResponse(renderDocument(notFoundDocument()), 404, request.method, request.url);
    return htmlResponse(renderDocument(provinceDocument(province, data, tags)), 200, request.method, request.url);
  }
  const article = articleBySlug(page.slug, articles);
  if (!article) return htmlResponse(renderDocument(notFoundDocument()), 404, request.method, request.url);
  return htmlResponse(renderDocument(articleDocument(article, tags)), 200, request.method, request.url);
}
