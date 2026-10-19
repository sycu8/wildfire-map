import { articleBySlug, bundledArticles, type Article } from "./articles.ts";
import { llmsTxt, robotsTxt, sitemapXml } from "./files.ts";
import {
  aboutDocument,
  articleDocument,
  articlesIndexDocument,
  extractSpaTags,
  homeDocument,
  notFoundDocument,
  provinceDocument,
  renderDocument,
  type SpaTags,
} from "./html.ts";
import { provinceBySlug } from "./provinces.ts";

export interface SiteAssets {
  fetch(request: Request): Promise<Response>;
}

type PageKind =
  | { kind: "home" }
  | { kind: "about" }
  | { kind: "province"; slug: string }
  | { kind: "articles" }
  | { kind: "article"; slug: string }
  | { kind: "robots" }
  | { kind: "sitemap" }
  | { kind: "llms" };

export type SiteMatch =
  | { type: "redirect"; pathname: string }
  | { type: "asset" }
  | { type: "not_found" }
  | { type: "page"; page: PageKind };

function decodePath(pathname: string): string | null {
  try {
    return decodeURIComponent(pathname);
  } catch {
    return null;
  }
}

function pageFor(stripped: string, articles: readonly Article[]): PageKind | null {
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
  if (page.kind === "articles") return "/bai-viet";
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
  if (stripped === "/og.png") return { type: "redirect", pathname: "/og/home.png" };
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

function textResponse(body: string, contentType: string, method: string): Response {
  const headers = new Headers({
    "content-type": contentType,
    "Cache-Control": "public, max-age=3600",
    "X-Content-Type-Options": "nosniff",
  });
  if (method === "HEAD") return new Response(null, { status: 200, headers });
  return new Response(body, { status: 200, headers });
}

function htmlResponse(html: string, status: number, method: string): Response {
  const headers = new Headers({
    "content-type": "text/html; charset=utf-8",
    "Cache-Control": status === 200 ? "public, max-age=300" : "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  if (status === 404) headers.set("X-Robots-Tag", "noindex");
  if (method === "HEAD") return new Response(null, { status, headers });
  return new Response(html, { status, headers });
}

async function spaTags(assets: SiteAssets | null, requestUrl: string): Promise<SpaTags> {
  if (!assets) return { styles: "", scripts: "" };
  const shell = await assets.fetch(new Request(new URL("/index.html", requestUrl)));
  if (!shell.ok) return { styles: "", scripts: "" };
  return extractSpaTags(await shell.text());
}

async function serveAsset(request: Request, assets: SiteAssets | null): Promise<Response> {
  if (!assets) return htmlResponse(renderDocument(notFoundDocument()), 404, request.method);
  const asset = await assets.fetch(request);
  const type = asset.headers.get("content-type") ?? "";
  const path = new URL(request.url).pathname;
  const expectsHtml = path === "/" || path.endsWith(".html");
  if (!expectsHtml && asset.status === 200 && type.includes("text/html")) {
    return htmlResponse(renderDocument(notFoundDocument()), 404, request.method);
  }
  return asset;
}

/**
 * HTML pages, robots.txt, sitemap.xml, llms.txt, and real 404s.
 * `/` sets `data-hydrate="map"` so the SPA mounts the map. About, province,
 * and article pages set `data-hydrate="page"` so that text stays in place.
 */
export async function handleSite(
  request: Request,
  assets: SiteAssets | null,
  articles: readonly Article[] = bundledArticles,
): Promise<Response> {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: allowHeaders() });
  if (request.method !== "GET" && request.method !== "HEAD") {
    const headers = allowHeaders();
    headers.set("content-type", "text/html; charset=utf-8");
    const html = renderDocument(notFoundDocument()).replace("<h1>Không tìm thấy trang / Page not found</h1>", "<h1>Phương thức không được hỗ trợ / Method not allowed</h1>");
    if (request.method === "HEAD") return new Response(null, { status: 405, headers });
    return new Response(html, { status: 405, headers });
  }

  const url = new URL(request.url);
  const match = matchSitePath(url.pathname, articles);
  if (match.type === "redirect") {
    const dest = new URL(request.url);
    dest.pathname = match.pathname;
    return new Response(null, {
      status: 301,
      headers: { Location: dest.toString(), "Cache-Control": "public, max-age=3600" },
    });
  }
  if (match.type === "asset") return serveAsset(request, assets);
  if (match.type === "not_found") return htmlResponse(renderDocument(notFoundDocument()), 404, request.method);

  const page = match.page;
  if (page.kind === "robots") return textResponse(robotsTxt(), "text/plain; charset=utf-8", request.method);
  if (page.kind === "sitemap") return textResponse(sitemapXml(articles), "application/xml; charset=utf-8", request.method);
  if (page.kind === "llms") return textResponse(llmsTxt(articles), "text/plain; charset=utf-8", request.method);

  const tags = await spaTags(assets, request.url);
  if (page.kind === "home") return htmlResponse(renderDocument(homeDocument(tags)), 200, request.method);
  if (page.kind === "about") return htmlResponse(renderDocument(aboutDocument(tags)), 200, request.method);
  if (page.kind === "articles") return htmlResponse(renderDocument(articlesIndexDocument(articles, tags)), 200, request.method);
  if (page.kind === "province") {
    const province = provinceBySlug(page.slug);
    if (!province) return htmlResponse(renderDocument(notFoundDocument()), 404, request.method);
    return htmlResponse(renderDocument(provinceDocument(province, tags)), 200, request.method);
  }
  const article = articleBySlug(page.slug, articles);
  if (!article) return htmlResponse(renderDocument(notFoundDocument()), 404, request.method);
  return htmlResponse(renderDocument(articleDocument(article, tags)), 200, request.method);
}
