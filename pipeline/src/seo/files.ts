import { identity } from "../../../shared/identity.ts";
import type { Article } from "./articles.ts";
import { CANONICAL_ORIGIN, DISCLAIMER, SITE_NAME, canonicalUrl, escapeHtml } from "./copy.ts";
import { PROVINCE_PAGES, provinceForest } from "./provinces.ts";

const AI_AGENTS = [
  "Googlebot",
  "Google-Extended",
  "Bingbot",
  "Applebot",
  "Applebot-Extended",
  "GPTBot",
  "ChatGPT-User",
  "OAI-SearchBot",
  "ClaudeBot",
  "anthropic-ai",
  "PerplexityBot",
  "Amazonbot",
  "CCBot",
  "Bytespider",
  "meta-externalagent",
];

/** Allow search and AI crawlers. The sitemap is the canonical URL list. */
export function robotsTxt(): string {
  const groups = ["*", ...AI_AGENTS].map((agent) => `User-agent: ${agent}\nAllow: /\n`);
  return `# ${SITE_NAME} — ${CANONICAL_ORIGIN}\n# Search and AI crawlers may read the public pages.\n\n${groups.join("\n")}\nSitemap: ${canonicalUrl("/sitemap.xml")}\n`;
}

export function sitemapPaths(articles: readonly Article[]): string[] {
  const provinces = provinceForest().flatMap(({ page, children }) => [
    `/tinh/${page.slug}`,
    ...children.map((child) => `/tinh/${child.slug}`),
  ]);
  return ["/", "/about", "/lam-gi", "/bai-viet", "/ban-tin", ...provinces, ...articles.map((article) => `/bai-viet/${article.slug}`)];
}

export function sitemapXml(articles: readonly Article[]): string {
  const urls = sitemapPaths(articles)
    .map((path) => {
      const page = PROVINCE_PAGES.find((item) => path === `/tinh/${item.slug}`);
      const nested = page?.parentSlug ? `  <!-- /tinh/${page.slug} nested under /tinh/${page.parentSlug} -->\n` : "";
      return `${nested}  <url><loc>${escapeHtml(canonicalUrl(path))}</loc></url>`;
    })
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}

function provinceLine(page: { fullNameVi: string; fullNameEn: string; slug: string }, indent: string): string {
  return `${indent}- [${page.fullNameVi} / ${page.fullNameEn}](${canonicalUrl(`/tinh/${page.slug}`)}): Satellite hotspots for this area. Điểm nhiệt vệ tinh trong địa bàn này.`;
}

export function llmsTxt(articles: readonly Article[]): string {
  const provinces = provinceForest()
    .map(({ page, children }) => [provinceLine(page, ""), ...children.map((child) => provinceLine(child, "  "))].join("\n"))
    .join("\n");
  const pieces =
    articles.length === 0
      ? "- No articles are published yet. / Chưa có bài viết."
      : articles
          .map((article) => `- [${article.titleVi} / ${article.titleEn}](${canonicalUrl(`/bai-viet/${article.slug}`)}): ${article.descriptionEn} ${article.descriptionVi}`)
          .join("\n");
  return `# ${SITE_NAME}

> ${identity.vi.description} ${identity.en.description} ${DISCLAIMER}

${SITE_NAME} is a public bilingual (Vietnamese / English) site. The map combines NASA FIRMS (MODIS and VIIRS) hotspots with forest hotspots and local wildfire danger levels from PCCCR. They are not confirmed fires. Province names follow Resolution 202/2025/QH15. Boundaries are OpenStreetMap under ODbL 1.0.

The canonical site is ${CANONICAL_ORIGIN}.

## Pages

- [Bản đồ / Map](${canonicalUrl("/")}): Satellite heat map for Vietnam.
- [Bản tin rừng Việt Nam / Forest news](${canonicalUrl("/ban-tin")})
- [Giới thiệu / About](${canonicalUrl("/about")}): Sources, the NASA FIRMS licence, and the hotspot disclaimer.
${provinces}

## Articles

${pieces}

## Optional

- [Sitemap](${canonicalUrl("/sitemap.xml")})
- [NASA FIRMS](https://www.earthdata.nasa.gov/data/tools/firms)
`;
}
