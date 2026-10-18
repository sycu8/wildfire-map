import type { Article } from "./articles.ts";
import { DISCLAIMER, SITE_NAME, canonicalUrl, escapeHtml, ogCardForPath, ogImageUrl } from "./copy.ts";
import { aboutFaqs, aboutGraph, articleFaqs, articleGraph, articlesIndexGraph, homeGraph, pageFaqs, provinceGraph, type SchemaNode } from "./jsonld.ts";
import { provincesByName, type ProvincePage } from "./provinces.ts";

export interface SpaTags {
  styles: string;
  scripts: string;
}

export interface DocumentModel {
  title: string;
  description: string;
  path: string | null;
  hydrate: "map" | "page";
  status: 200 | 404;
  ogType: "website" | "article";
  body: string;
  graph: SchemaNode[];
  tags: SpaTags;
}

const BRAND_HEAD = `<meta name="theme-color" content="#f3f0e8" media="(prefers-color-scheme: light)" />
<meta name="theme-color" content="#1c1917" media="(prefers-color-scheme: dark)" />
<link rel="icon" href="/favicon.ico" sizes="any" />
<link rel="icon" href="/favicon.svg" type="image/svg+xml" />
<link rel="apple-touch-icon" href="/apple-touch-icon.png" />
<link rel="manifest" href="/site.webmanifest" />`;

const CSS = `<style>
body.seo-page { margin: 0; background: #f3f0e8; color: #1c1917; font: 18px/1.55 "Be Vietnam Pro", "Segoe UI", sans-serif; }
body.seo-page, body.seo-page #app { height: auto; min-height: 100%; }
body.seo-page a { color: #9a3412; overflow-wrap: anywhere; }
body.seo-page .seo { max-width: 46rem; margin: 0 auto; padding: 1.5rem 1.25rem 3rem; }
body.seo-page .seo header { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 1rem; align-items: baseline; }
body.seo-page .seo header a.brand { display: inline-flex; flex-direction: row; align-items: center; gap: 0.5rem; }
body.seo-page .logo { width: 32px; height: 32px; display: block; }
body.seo-page .seo nav { display: flex; flex-wrap: wrap; gap: 1rem; }
body.seo-page .seo h1 { font-size: 2rem; line-height: 1.2; margin: 1rem 0 0.5rem; }
body.seo-page .disclaimer { background: #fff7ed; border-left: 4px solid #c2410c; padding: 0.75rem 1rem; }
body.seo-page .seo-provinces { display: grid; grid-template-columns: repeat(auto-fill, minmax(14rem, 1fr)); gap: 0.35rem 1rem; padding: 0; list-style: none; }
body.seo-page .crumbs { padding: 0; list-style: none; display: flex; flex-wrap: wrap; gap: 0.35rem; color: #57534e; }
body.seo-page .crumbs li:not(:last-child)::after { content: "/"; margin-left: 0.35rem; }
@media (prefers-color-scheme: dark) {
  body.seo-page { background: #1c1917; color: #f6f3ec; }
  body.seo-page a { color: #fe9929; }
  body.seo-page .disclaimer { background: #3a2c24; border-left-color: #d95f0e; }
  body.seo-page .crumbs { color: #d2c6b8; }
}
</style>`;

export function extractSpaTags(html: string): SpaTags {
  const links = html.match(/<link\b[^>]*>/gi) ?? [];
  const styles = links
    .filter((tag) => /rel=["']stylesheet["']/i.test(tag) || /rel=["']modulepreload["']/i.test(tag))
    .join("");
  const scripts = (html.match(/<script\b[^>]*\bsrc=["'][^"']+["'][^>]*>\s*<\/script>/gi) ?? [])
    .filter((tag) => /type=["']module["']/i.test(tag))
    .join("");
  return { styles, scripts };
}

function jsonLd(graph: readonly SchemaNode[]): string {
  if (graph.length === 0) return "";
  const payload = JSON.stringify({ "@context": "https://schema.org", "@graph": graph }).replaceAll("<", "\\u003c");
  return `<script type="application/ld+json">${payload}</script>`;
}

function disclaimer(): string {
  return `<p class="disclaimer"><strong>${escapeHtml(DISCLAIMER)}</strong></p>`;
}

function faqBlock(items: readonly { name: string; text: string }[]): string {
  const rendered = items
    .map((faq) => `<section><h3>${escapeHtml(faq.name)}</h3><p>${escapeHtml(faq.text)}</p></section>`)
    .join("");
  return `<section><h2>Câu hỏi thường gặp / Common questions</h2>${rendered}</section>`;
}

function crumbs(items: readonly { name: string; path: string }[]): string {
  const list = items
    .map((item, index) => {
      const label = escapeHtml(item.name);
      if (index === items.length - 1) return `<li>${label}</li>`;
      return `<li><a href="${escapeHtml(item.path)}">${label}</a></li>`;
    })
    .join("");
  return `<nav aria-label="Breadcrumb"><ol class="crumbs">${list}</ol></nav>`;
}

function shell(main: string): string {
  const mark = `<picture><source srcset="/brand/mark-dark.svg" media="(prefers-color-scheme: dark)" /><img class="logo" src="/brand/mark.svg" alt="" width="32" height="32" /></picture>`;
  return `<header><a class="brand" href="/">${mark}${SITE_NAME}</a><nav aria-label="Site"><a href="/">Bản đồ / Map</a><a href="/bai-viet">Bài viết / Articles</a><a href="/about">Giới thiệu / About</a></nav></header>${main}`;
}

export function homeBody(): string {
  const links = provincesByName()
    .map(
      (page) =>
        `<li><a href="/tinh/${page.slug}">${escapeHtml(page.nameVi)} / ${escapeHtml(page.nameEn)}</a></li>`,
    )
    .join("");
  return shell(`
    <h1>${SITE_NAME}</h1>
    <p>Nơi vệ tinh thấy nhiệt / Where a satellite saw heat.</p>
    ${disclaimer()}
    <p>FireTrace là bản đồ điểm nhiệt vệ tinh tại Việt Nam. Dữ liệu lấy từ NASA FIRMS. FireTrace is a map of satellite hotspots in Vietnam. The data comes from NASA FIRMS.</p>
    <p>Tên 36 địa bàn theo Nghị quyết 202/2025/QH15, gồm Hoàng Sa và Trường Sa. Ranh giới lấy từ OpenStreetMap, giấy phép ODbL 1.0. Names of the 36 areas follow Resolution 202/2025/QH15, including Hoàng Sa and Trường Sa. Boundaries are OpenStreetMap under ODbL 1.0.</p>
    ${faqBlock(pageFaqs("Việt Nam", "Vietnam"))}
    <section><h2>Tỉnh thành / Provinces</h2><ul class="seo-provinces">${links}</ul></section>
  `);
}

export function aboutBody(): string {
  return shell(`
    ${crumbs([
      { name: "FireTrace", path: "/" },
      { name: "Giới thiệu / About", path: "/about" },
    ])}
    <h1>Giới thiệu / About</h1>
    ${disclaimer()}
    <p>FireTrace cho xem chỗ vệ tinh thấy nhiệt trên lãnh thổ Việt Nam. FireTrace shows where a satellite saw heat in Vietnam. Trang này không phải cảnh báo cháy đã được cơ quan chức năng xác nhận. This site is not a warning of a fire confirmed by local authorities.</p>
    <h2>Nguồn / Sources</h2>
    <p>Điểm nhiệt: NASA FIRMS (MODIS, VIIRS). Giấy phép dữ liệu mở của NASA Earthdata. Hotspots: NASA FIRMS (MODIS, VIIRS), under the NASA Earthdata open-data licence. We acknowledge the use of data and/or imagery from NASA's Fire Information for Resource Management System (FIRMS).</p>
    <p>Ranh giới tỉnh là cơ sở dữ liệu phái sinh của OpenStreetMap, giấy phép ODbL 1.0. Province boundaries are a Derivative Database of OpenStreetMap under ODbL 1.0. Tên theo Nghị quyết 202/2025/QH15. Names follow Resolution 202/2025/QH15.</p>
    ${faqBlock(aboutFaqs())}
  `);
}

export function provinceBody(page: ProvincePage): string {
  const former =
    page.oldProvinces.length > 0
      ? `<p>Gồm các địa bàn trước đây: ${escapeHtml(page.oldProvinces.join(", "))}. / Includes the former areas: ${escapeHtml(page.oldProvinces.join(", "))}.</p>`
      : "";
  const parent =
    page.kind === "archipelago" && page.parentNameVi
      ? `<p>Thuộc ${escapeHtml(page.parentNameVi)}. / Part of ${escapeHtml(page.parentNameEn ?? page.parentNameVi)}.</p>`
      : "";
  return shell(`
    ${crumbs([
      { name: "FireTrace", path: "/" },
      { name: page.fullNameVi, path: `/tinh/${page.slug}` },
    ])}
    <h1>${escapeHtml(page.fullNameVi)}</h1>
    <p>${escapeHtml(page.fullNameVi)} / ${escapeHtml(page.fullNameEn)}. Mã / Code: ${escapeHtml(page.code)}.</p>
    ${disclaimer()}
    <p>Trang này mô tả điểm nhiệt vệ tinh trong địa bàn ${escapeHtml(page.nameVi)}. Đây chưa phải danh sách đám cháy đã kiểm tra dưới đất. This page describes satellite hotspots in ${escapeHtml(page.nameEn)}. It is not a list of fires checked on the ground.</p>
    ${former}
    ${parent}
    <p>Tên theo Nghị quyết 202/2025/QH15 và Quyết định 19/2025/QĐ-TTg. Ranh giới lấy từ OpenStreetMap, giấy phép ODbL 1.0. Names follow Resolution 202/2025/QH15 and Decision 19/2025/QĐ-TTg. Boundaries are OpenStreetMap under ODbL 1.0.</p>
    <p><a href="/">Mở bản đồ / Open the map</a></p>
    ${faqBlock(pageFaqs(page.fullNameVi, page.fullNameEn))}
  `);
}

/** Citation ids stay in the markdown for the publish check. The page shows links, not `[id]` or backticks. */
function inline(text: string): string {
  const cleaned = text.replace(/`([^`]*)`/g, "$1").replace(/\s*\[[a-z0-9]+(?:-[a-z0-9]+)*\](?!\()/g, "");
  const pattern = /(\[[^\]]+\]\(https?:\/\/[^)\s]+\)|https?:\/\/[^\s<]+|\/bai-viet\/[a-z0-9-]+|\*\*[^*]+\*\*)/g;
  let html = "";
  let last = 0;
  for (const match of cleaned.matchAll(pattern)) {
    const index = match.index ?? 0;
    html += escapeHtml(cleaned.slice(last, index));
    html += renderToken(match[0]);
    last = index + match[0].length;
  }
  return html + escapeHtml(cleaned.slice(last));
}

function renderToken(token: string): string {
  const linked = /^\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)$/.exec(token);
  if (linked) return anchor(linked[2], linked[1]);
  if (token.startsWith("**") && token.endsWith("**")) return `<strong>${escapeHtml(token.slice(2, -2))}</strong>`;
  if (token.startsWith("/bai-viet/")) return anchor(token, token);
  const href = token.replace(/[.,;:)]+$/, "");
  return anchor(href, href) + escapeHtml(token.slice(href.length));
}

function anchor(href: string, label: string): string {
  return `<a href="${escapeHtml(href)}">${escapeHtml(label)}</a>`;
}

function paragraphs(text: string): string {
  return text
    .split(/\n{2,}/)
    .map((part) => part.trim())
    .filter((part) => part !== "")
    .map((part) => block(part))
    .join("");
}

/** Bold and the two list shapes used in the article markdown. Everything else stays a paragraph. */
function block(part: string): string {
  const lines = part
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "");
  if (lines.length > 0 && lines.every((line) => line.startsWith("- "))) {
    return `<ul>${lines.map((line) => `<li>${inline(line.slice(2))}</li>`).join("")}</ul>`;
  }
  if (lines.length > 0 && lines.every((line) => /^\d+\.\s/.test(line))) {
    return `<ol>${lines.map((line) => `<li>${inline(line.replace(/^\d+\.\s/, ""))}</li>`).join("")}</ol>`;
  }
  return `<p>${inline(part)}</p>`;
}

export function articleBody(article: Article): string {
  return shell(`
    ${crumbs([
      { name: "FireTrace", path: "/" },
      { name: article.titleVi, path: `/bai-viet/${article.slug}` },
    ])}
    <article>
      <h1>${escapeHtml(article.titleVi)}</h1>
      <p>${escapeHtml(article.titleEn)}</p>
      <p><time datetime="${escapeHtml(article.updated)}">${escapeHtml(article.updated)}</time></p>
      ${disclaimer()}
      ${paragraphs(article.bodyVi)}
      <h2 lang="en">${escapeHtml(article.titleEn)}</h2>
      ${paragraphs(article.bodyEn)}
    </article>
    ${articleFaqs(article).length > 0 ? faqBlock(articleFaqs(article)) : ""}
  `);
}

export function notFoundBody(): string {
  return shell(`
    <h1>Không tìm thấy trang / Page not found</h1>
    ${disclaimer()}
    <p>Địa chỉ này không có trên FireTrace. This address is not on FireTrace.</p>
    <p><a href="/">Về bản đồ / Back to the map</a></p>
  `);
}

export function homeDocument(tags: SpaTags): DocumentModel {
  return {
    title: `${SITE_NAME} — Nơi vệ tinh thấy nhiệt`,
    description: `Bản đồ điểm nhiệt vệ tinh tại Việt Nam. A map of satellite hotspots in Vietnam. ${DISCLAIMER}`,
    path: "/",
    hydrate: "map",
    status: 200,
    ogType: "website",
    body: homeBody(),
    graph: homeGraph(),
    tags,
  };
}

export function aboutDocument(tags: SpaTags): DocumentModel {
  return {
    title: `Giới thiệu / About — ${SITE_NAME}`,
    description: `FireTrace công bố điểm nhiệt vệ tinh, không phải đám cháy đã xác nhận. FireTrace publishes satellite hotspots, not confirmed fires. ${DISCLAIMER}`,
    path: "/about",
    hydrate: "page",
    status: 200,
    ogType: "website",
    body: aboutBody(),
    graph: aboutGraph(),
    tags,
  };
}

export function provinceDocument(page: ProvincePage, tags: SpaTags): DocumentModel {
  return {
    title: `${page.fullNameVi} — ${SITE_NAME}`,
    description: `Điểm nhiệt vệ tinh tại ${page.fullNameVi}. Satellite hotspots in ${page.fullNameEn}. ${DISCLAIMER}`,
    path: `/tinh/${page.slug}`,
    hydrate: "page",
    status: 200,
    ogType: "website",
    body: provinceBody(page),
    graph: provinceGraph(page),
    tags,
  };
}

export function articlesIndexDocument(articles: readonly Article[], tags: SpaTags): DocumentModel {
  const items = articles
    .map(
      (article) =>
        `<li><a href="/bai-viet/${escapeHtml(article.slug)}">${escapeHtml(article.titleVi)}</a> / ${escapeHtml(article.titleEn)}</li>`,
    )
    .join("");
  return {
    title: `Bài viết / Articles — ${SITE_NAME}`,
    description: `Các bài về điểm nhiệt, mùa cháy, và giới hạn của dữ liệu. Articles on hotspots, fire season, and the limits of the data. ${DISCLAIMER}`,
    path: "/bai-viet",
    hydrate: "page",
    status: 200,
    ogType: "website",
    body: shell(`
      ${crumbs([
        { name: "FireTrace", path: "/" },
        { name: "Bài viết", path: "/bai-viet" },
      ])}
      <h1>Bài viết / Articles</h1>
      ${disclaimer()}
      <ul>${items}</ul>
    `),
    graph: articlesIndexGraph(),
    tags,
  };
}

export function articleDocument(article: Article, tags: SpaTags): DocumentModel {
  return {
    title: `${article.titleVi} — ${SITE_NAME}`,
    description: `${article.descriptionVi} ${article.descriptionEn} ${DISCLAIMER}`,
    path: `/bai-viet/${article.slug}`,
    hydrate: "page",
    status: 200,
    ogType: "article",
    body: articleBody(article),
    graph: articleGraph(article),
    tags,
  };
}

export function notFoundDocument(): DocumentModel {
  return {
    title: `Không tìm thấy trang / Page not found — ${SITE_NAME}`,
    description: `Không tìm thấy trang. Page not found. ${DISCLAIMER}`,
    path: null,
    hydrate: "page",
    status: 404,
    ogType: "website",
    body: notFoundBody(),
    graph: [],
    tags: { styles: "", scripts: "" },
  };
}

export function renderDocument(doc: DocumentModel): string {
  const canonical = doc.path ? canonicalUrl(doc.path) : "";
  const canonicalTags =
    doc.path == null
      ? ""
      : `<link rel="canonical" href="${escapeHtml(canonical)}" />
<link rel="alternate" hreflang="vi" href="${escapeHtml(canonical)}" />
<link rel="alternate" hreflang="x-default" href="${escapeHtml(canonical)}" />
<meta property="og:url" content="${escapeHtml(canonical)}" />`;
  const robots = doc.status === 404 ? `<meta name="robots" content="noindex" />` : "";
  const card = doc.path == null ? null : ogImageUrl(ogCardForPath(doc.path));
  const image =
    card == null
      ? ""
      : `<meta property="og:image" content="${escapeHtml(card)}" />
<meta property="og:image:alt" content="${escapeHtml(DISCLAIMER)}" />
<meta name="twitter:image" content="${escapeHtml(card)}" />`;
  return `<!doctype html>
<html lang="vi">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
${BRAND_HEAD}
<title>${escapeHtml(doc.title)}</title>
<meta name="description" content="${escapeHtml(doc.description)}" />
${robots}
${canonicalTags}
<meta property="og:type" content="${doc.ogType}" />
<meta property="og:site_name" content="${SITE_NAME}" />
<meta property="og:title" content="${escapeHtml(doc.title)}" />
<meta property="og:description" content="${escapeHtml(doc.description)}" />
<meta property="og:locale" content="vi_VN" />
<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:title" content="${escapeHtml(doc.title)}" />
<meta name="twitter:description" content="${escapeHtml(doc.description)}" />
${image}
${doc.tags.styles}
${jsonLd(doc.graph)}
${CSS}
</head>
<body${doc.hydrate === "page" ? ' class="seo-page"' : ""}>
<div id="app" data-hydrate="${doc.hydrate}">
<main class="seo">
${doc.body}
</main>
</div>
${doc.tags.scripts}
</body>
</html>`;
}
