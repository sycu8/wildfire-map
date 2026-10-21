import type { NewsArticle } from "./match.ts";
import { isPublicArticleUrl } from "./url.ts";

/** Pull item title, link, description, and pubDate. CDATA and the usual entities are decoded. */
export function parseRss(xml: string, source: string): NewsArticle[] {
  const articles: NewsArticle[] = [];
  const seen = new Set<string>();
  for (const block of xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)) {
    const item = block[1] ?? "";
    const title = textOf(item, "title");
    const url = textOf(item, "link");
    if (!title || !isPublicArticleUrl(url)) continue;
    if (seen.has(url)) continue;
    seen.add(url);
    const published = rfc822(textOf(item, "pubDate"));
    if (!published) continue;
    articles.push({
      url,
      title: title.slice(0, 400),
      source,
      publishedAt: published,
      description: textOf(item, "description").slice(0, 1200),
    });
  }
  return articles;
}

function textOf(item: string, tag: string): string {
  const match = new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`, "i").exec(item);
  if (!match) return "";
  return decodeHtml(strip(match[1] ?? ""));
}

function strip(value: string): string {
  const cdata = /<!\[CDATA\[([\s\S]*?)\]\]>/.exec(value);
  const raw = cdata ? cdata[1] ?? "" : value;
  return raw.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

/** Named characters Thanh Niên and other RSS feeds leave in titles. Folding does not decode them. */
const NAMED_ENTITIES: Record<string, string> = {
  nbsp: " ",
  agrave: "à", aacute: "á", acirc: "â", atilde: "ã", abreve: "ă",
  egrave: "è", eacute: "é", ecirc: "ê",
  igrave: "ì", iacute: "í",
  ograve: "ò", oacute: "ó", ocirc: "ô", otilde: "õ", ohorn: "ơ",
  ugrave: "ù", uacute: "ú", uhorn: "ư",
  yacute: "ý",
  dstrok: "đ",
};

function namedChar(name: string): string | null {
  const lower = name.toLowerCase();
  const letter = NAMED_ENTITIES[lower];
  if (!letter) return null;
  if (name[0] && name[0] !== name[0].toLowerCase()) return letter.toUpperCase();
  return letter;
}

/** Numeric, named, and the five XML escapes. A second pass catches `&amp;igrave;`. */
export function decodeHtml(value: string): string {
  let text = value;
  for (let pass = 0; pass < 2; pass += 1) {
    const next = text
      .replace(/&amp;/g, "&")
      .replace(/&#(\d+);/g, (_match, code: string) => safeChar(Number(code)))
      .replace(/&#x([0-9a-f]+);/gi, (_match, code: string) => safeChar(Number.parseInt(code, 16)))
      .replace(/&([a-z]+);/gi, (entity, name: string) => namedChar(name) ?? entity)
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'");
    if (next === text) break;
    text = next;
  }
  return text;
}

function safeChar(code: number): string {
  if (!Number.isFinite(code) || code < 32 || code > 0x10ffff) return "";
  return String.fromCodePoint(code);
}

function rfc822(value: string): string | null {
  if (!value) return null;
  const time = Date.parse(value);
  if (!Number.isFinite(time)) return null;
  return new Date(time).toISOString();
}
