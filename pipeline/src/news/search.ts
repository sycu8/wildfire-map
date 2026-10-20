import type { NewsArticle } from "./match.ts";
import { hasFireKeyword } from "./match.ts";
import { isPublicArticleUrl } from "./url.ts";

/**
 * A site's own search or listing page. Titles come from heading links.
 * A date is the YYYYMMDD stamp in the URL, or a nearby time element.
 */
export function parseSearchHtml(html: string, source: string, pageUrl: string): NewsArticle[] {
  const articles: NewsArticle[] = [];
  const seen = new Set<string>();
  const origin = originOf(pageUrl);
  const pattern = /<h[23][^>]*>\s*<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  for (const match of html.matchAll(pattern)) {
    const href = decode(match[1] ?? "");
    const title = decode(strip(match[2] ?? ""));
    if (!title || !hasFireKeyword(title)) continue;
    const url = absoluteUrl(href, origin);
    if (!url || !isPublicArticleUrl(url) || seen.has(url)) continue;
    const published = dateFromUrl(url) ?? dateNear(html, match.index ?? 0);
    if (!published) continue;
    seen.add(url);
    articles.push({ url, title: title.slice(0, 400), source, publishedAt: published, description: "" });
  }
  return articles;
}

function originOf(pageUrl: string): string {
  try {
    return new URL(pageUrl).origin;
  } catch {
    return "";
  }
}

function absoluteUrl(href: string, origin: string): string | null {
  try {
    return new URL(href, origin || undefined).toString();
  } catch {
    return null;
  }
}

function dateFromUrl(url: string): string | null {
  const match = /-(\d{4})(\d{2})(\d{2})\d*/.exec(url);
  if (!match) return null;
  const iso = `${match[1]}-${match[2]}-${match[3]}T00:00:00.000Z`;
  const time = Date.parse(iso);
  if (!Number.isFinite(time)) return null;
  return new Date(time).toISOString();
}

function dateNear(html: string, index: number): string | null {
  const window = html.slice(Math.max(0, index - 400), index + 800);
  const stamp = /datetime="([^"]+)"/i.exec(window);
  if (stamp) {
    const time = Date.parse(stamp[1] ?? "");
    if (Number.isFinite(time)) return new Date(time).toISOString();
  }
  const vn = /(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(window);
  if (!vn) return null;
  const iso = `${vn[3]}-${vn[2]!.padStart(2, "0")}-${vn[1]!.padStart(2, "0")}T00:00:00.000Z`;
  const time = Date.parse(iso);
  if (!Number.isFinite(time)) return null;
  return new Date(time).toISOString();
}

function strip(value: string): string {
  return value.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

function decode(value: string): string {
  return value
    .replace(/&#(\d+);/g, (_match, code: string) => {
      const point = Number(code);
      if (!Number.isInteger(point) || point < 0 || point > 0x10ffff || (point >= 0xd800 && point <= 0xdfff)) return "";
      return String.fromCodePoint(point);
    })
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}
