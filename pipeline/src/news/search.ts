import type { NewsArticle } from "./match.ts";
import { hasFireKeyword } from "./match.ts";
import { decodeHtml } from "./rss.ts";
import { isPublicArticleUrl } from "./url.ts";

/**
 * A site's own search or listing page. Titles come from heading links.
 * A date is the YYYYMMDD stamp in the URL, or a nearby time element.
 */
export function parseSearchHtml(html: string, source: string, pageUrl: string): NewsArticle[] {
  const articles: NewsArticle[] = [];
  const seen = new Set<string>();
  const origin = originOf(pageUrl);
  const headings = /<h[23][^>]*>\s*<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  for (const match of html.matchAll(headings)) push(decodeHtml(match[1] ?? ""), decodeHtml(strip(match[2] ?? "")), match.index ?? 0);
  // VTV search puts the headline on the anchor title, not inside an h2/h3.
  const titled = /<a\b[^>]*\bhref="([^"]+)"[^>]*\btitle="([^"]+)"|<a\b[^>]*\btitle="([^"]+)"[^>]*\bhref="([^"]+)"/gi;
  for (const match of html.matchAll(titled)) {
    const href = match[1] || match[4] || "";
    const title = match[2] || match[3] || "";
    push(decodeHtml(href), decodeHtml(title), match.index ?? 0);
  }
  return articles;

  function push(href: string, title: string, index: number): void {
    if (!title || !hasFireKeyword(title)) return;
    const url = absoluteUrl(href, origin);
    if (!url || !isPublicArticleUrl(url) || seen.has(url)) return;
    const published = dateFromUrl(url) ?? dateNear(html, index);
    if (!published) return;
    seen.add(url);
    articles.push({ url, title: title.slice(0, 400), source, publishedAt: published, description: "" });
  }
}

/** The page summary. RSS related-link tails are not in this tag. */
export function descriptionFromHtml(html: string): string {
  const patterns = [
    /<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']*)["']/i,
    /<meta[^>]+content=["']([^"']*)["'][^>]+property=["']og:description["']/i,
    /<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i,
  ];
  for (const pattern of patterns) {
    const match = pattern.exec(html);
    const text = decodeHtml(match?.[1] ?? "").replace(/\s+/g, " ").trim();
    if (text.length >= 40) return text.slice(0, 600);
  }
  return "";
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
  const stamped = /-(\d{4})(\d{2})(\d{2})\d*/.exec(url);
  if (stamped) {
    const day = calendarDay(Number(stamped[1]), Number(stamped[2]), Number(stamped[3]));
    // A VTV id is "-100YYMMDD...". That is not a year, so keep looking.
    if (day) return day;
  }
  const vtv = /(?:^|\D)100(\d{2})(\d{2})(\d{2})\d{2,}/.exec(url);
  if (!vtv) return null;
  return calendarDay(2000 + Number(vtv[1]), Number(vtv[2]), Number(vtv[3]));
}

function calendarDay(year: number, month: number, day: number): string | null {
  if (year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const iso = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}T00:00:00.000Z`;
  const time = Date.parse(iso);
  if (!Number.isFinite(time)) return null;
  const check = new Date(time);
  if (check.getUTCFullYear() !== year || check.getUTCMonth() + 1 !== month || check.getUTCDate() !== day) return null;
  return check.toISOString();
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
