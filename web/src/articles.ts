/**
 * Parses FireTrace article markdown for `/bai-viet/{slug}`.
 * No filesystem access: the Worker can import the parsed JSON, and Node
 * reads the files in `web/scripts/load-articles.mjs`.
 *
 * A file is YAML front matter, a Vietnamese markdown body, a line
 * `---en---`, then the English markdown body.
 */

export const UNVERIFIED_MARK = "[cần kiểm chứng]";
export const DISCLAIMER_VI = "Điểm nhiệt không phải đám cháy đã xác nhận";
export const DISCLAIMER_EN = "A hotspot is not a confirmed fire.";
export const CANONICAL_ORIGIN = "https://firetrace.orangecloud.vn";

export interface ArticleSource {
  id: string;
  title_vi: string;
  title_en: string;
  url: string;
  checked: string;
}

export interface ArticleFaq {
  q_vi: string;
  q_en: string;
  a_vi: string;
  a_en: string;
}

export interface Article {
  slug: string;
  title_vi: string;
  title_en: string;
  description_vi: string;
  description_en: string;
  updated: string;
  schema: string[];
  keywords: string[];
  disclaimer_vi: string;
  disclaimer_en: string;
  sources: ArticleSource[];
  faq: ArticleFaq[];
  body_vi: string;
  body_en: string;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const CITE = /\[([a-z0-9-]+)\](?!\()/g;
const FWI_MAP = /cấp\s*I\s*[=:—-]\s*\d|FWI\s*0\s*[–-]\s*1|\|\s*Level\s*\|\s*FWI\s*\|/i;

export function parseArticle(markdown: string, expectedSlug?: string): Article {
  const text = markdown.replace(/\r\n/g, "\n");
  if (text.includes(UNVERIFIED_MARK)) {
    throw new Error(`${expectedSlug ?? "article"} contains ${UNVERIFIED_MARK}`);
  }
  if (!text.startsWith("---\n")) throw new Error("article must start with front matter");
  const end = text.indexOf("\n---\n", 4);
  if (end < 0) throw new Error("front matter is not closed");
  const block = text.slice(4, end);
  assertFlatFrontMatter(block);
  const meta = parseFrontMatter(block);
  const body = text.slice(end + 5);
  const parts = body.split("\n---en---\n");
  if (parts.length !== 2) throw new Error("body must contain one ---en--- divider");
  const article: Article = {
    slug: scalar(meta, "slug"),
    title_vi: scalar(meta, "title_vi"),
    title_en: scalar(meta, "title_en"),
    description_vi: scalar(meta, "description_vi"),
    description_en: scalar(meta, "description_en"),
    updated: scalar(meta, "updated"),
    schema: stringList(meta, "schema"),
    keywords: stringList(meta, "keywords"),
    disclaimer_vi: scalar(meta, "disclaimer_vi"),
    disclaimer_en: scalar(meta, "disclaimer_en"),
    sources: objectList(meta, "sources", ["id", "title_vi", "title_en", "url", "checked"]),
    faq: objectList(meta, "faq", ["q_vi", "q_en", "a_vi", "a_en"]),
    body_vi: parts[0].trim(),
    body_en: parts[1].trim(),
  };
  assertPublishable(article, expectedSlug);
  return article;
}

export function assertPublishable(article: Article, expectedSlug?: string): void {
  if (expectedSlug != null && article.slug !== expectedSlug) {
    throw new Error(`slug ${article.slug} does not match file ${expectedSlug}`);
  }
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(article.slug)) throw new Error(`bad slug ${article.slug}`);
  if (!DATE.test(article.updated)) throw new Error(`${article.slug} updated is not YYYY-MM-DD`);
  for (const key of ["Article", "FAQPage"] as const) {
    if (!article.schema.includes(key)) throw new Error(`${article.slug} schema missing ${key}`);
  }
  if (article.disclaimer_vi !== DISCLAIMER_VI || article.disclaimer_en !== DISCLAIMER_EN) {
    throw new Error(`${article.slug} disclaimer does not match the product wording`);
  }
  if (article.keywords.length === 0) throw new Error(`${article.slug} has no keywords`);
  if (article.faq.length === 0) throw new Error(`${article.slug} has no FAQ`);
  if (article.sources.length === 0) throw new Error(`${article.slug} has no sources`);
  if (!article.body_vi || !article.body_en) throw new Error(`${article.slug} is missing a language`);
  const blob = JSON.stringify(article);
  if (blob.includes(UNVERIFIED_MARK)) throw new Error(`${article.slug} contains ${UNVERIFIED_MARK}`);
  if (!article.body_vi.includes(DISCLAIMER_VI) || !article.body_en.includes(DISCLAIMER_EN)) {
    throw new Error(`${article.slug} body is missing the disclaimer`);
  }
  const ids = new Set(article.sources.map((source) => source.id));
  if (ids.size !== article.sources.length) throw new Error(`${article.slug} has a repeated source id`);
  for (const source of article.sources) {
    if (!/^https:\/\//.test(source.url)) throw new Error(`${article.slug} source ${source.id} needs an https URL`);
    if (!DATE.test(source.checked)) throw new Error(`${article.slug} source ${source.id} has no check date`);
  }
  for (const faq of article.faq) {
    for (const value of [faq.q_vi, faq.q_en, faq.a_vi, faq.a_en]) {
      if (!value.trim()) throw new Error(`${article.slug} has an empty FAQ field`);
    }
  }
  for (const [lang, body] of [
    ["vi", article.body_vi],
    ["en", article.body_en],
  ] as const) {
    for (const match of body.matchAll(CITE)) {
      if (!ids.has(match[1])) throw new Error(`${article.slug} cites missing source ${match[1]}`);
    }
    assertFwiLabel(article.slug, lang, body);
  }
}

export function articlePath(slug: string): string {
  return `/bai-viet/${slug}`;
}

export function articleJsonLd(article: Article): [Record<string, unknown>, Record<string, unknown>] {
  const url = `${CANONICAL_ORIGIN}${articlePath(article.slug)}`;
  const articleLd = {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: article.title_vi,
    inLanguage: "vi",
    dateModified: article.updated,
    description: article.description_vi,
    url,
    keywords: article.keywords.join(", "),
    citation: article.sources.map((source) => source.url),
    author: { "@id": "https://orangecloud.vn/#person" },
    publisher: { "@id": "https://orangecloud.vn/#person" },
  };
  const faqLd = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    url,
    inLanguage: "vi",
    mainEntity: article.faq.map((item) => ({
      "@type": "Question",
      name: item.q_vi,
      acceptedAnswer: { "@type": "Answer", text: item.a_vi },
    })),
  };
  return [articleLd, faqLd];
}

function assertFwiLabel(slug: string, lang: "vi" | "en", body: string): void {
  const mentions = /FWI|fire-weather index|chỉ số thời tiết cháy/i.test(body);
  if (!mentions) return;
  const label = lang === "vi" ? "chỉ số mô hình" : "model index";
  if (!body.includes(label)) throw new Error(`${slug} ${lang} mentions FWI without "${label}"`);
  if (FWI_MAP.test(body)) throw new Error(`${slug} maps FWI onto forecast levels`);
}

/** The route parser on fix/seo-ssr accepts only `key: value` lines. Nested lists break it. */
function assertFlatFrontMatter(block: string): void {
  for (const line of block.split("\n")) {
    if (!line.trim()) continue;
    if (/^\s/.test(line)) throw new Error("front matter must be one field per line");
    if (!/^[^:\s][^:]*:\s*\S/.test(line)) throw new Error(`front matter line needs a key and a value: ${line}`);
  }
}

function parseFrontMatter(block: string): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  let listKey: string | null = null;
  let list: unknown[] | null = null;
  let object: Record<string, string> | null = null;
  const lines = block.split("\n");
  for (const line of lines) {
    if (!line.trim()) continue;
    if (line.startsWith("    ")) {
      if (!object) throw new Error(`front matter field outside a list item: ${line}`);
      const split = splitKey(line.trim());
      object[split.key] = parseScalar(split.value);
      continue;
    }
    if (line.startsWith("  - ")) {
      if (!list || !listKey) throw new Error(`list item without a key: ${line}`);
      const item = line.slice(4);
      const keyAt = item.indexOf(":");
      if (keyAt > 0 && !item.startsWith('"') && !item.startsWith("'")) {
        object = {};
        const split = splitKey(item);
        object[split.key] = parseScalar(split.value);
        list.push(object);
      } else {
        object = null;
        list.push(parseScalar(item));
      }
      continue;
    }
    if (line.startsWith(" ") || line.startsWith("\t")) throw new Error(`bad indent: ${line}`);
    object = null;
    const split = splitKey(line);
    if (split.value === "") {
      listKey = split.key;
      list = [];
      out[split.key] = list;
    } else {
      listKey = null;
      list = null;
      out[split.key] = parseScalar(split.value);
    }
  }
  return out;
}

function splitKey(line: string): { key: string; value: string } {
  const index = line.indexOf(":");
  if (index <= 0) throw new Error(`front matter line needs a key: ${line}`);
  return { key: line.slice(0, index).trim(), value: line.slice(index + 1).trim() };
}

function parseScalar(value: string): string {
  if (value.startsWith('"')) return JSON.parse(value) as string;
  if (value.startsWith("'") && value.endsWith("'")) return value.slice(1, -1);
  return value;
}

function scalar(meta: Record<string, unknown>, key: string): string {
  const value = meta[key];
  if (typeof value !== "string" || !value.trim()) throw new Error(`missing ${key}`);
  return value;
}

function stringList(meta: Record<string, unknown>, key: string): string[] {
  const value = meta[key];
  const items = Array.isArray(value)
    ? value
    : typeof value === "string"
      ? value.split(",").map((item) => item.trim()).filter(Boolean)
      : null;
  if (items == null || items.some((item) => typeof item !== "string" || !item.trim())) {
    throw new Error(`${key} must be a list of strings`);
  }
  return items;
}

function objectList<K extends string>(
  meta: Record<string, unknown>,
  key: string,
  fields: readonly K[],
): Array<Record<K, string>> {
  const raw = meta[key];
  const value = typeof raw === "string" ? JSON.parse(raw) as unknown : raw;
  if (!Array.isArray(value)) throw new Error(`${key} must be a list`);
  return value.map((item) => {
    if (item == null || typeof item !== "object" || Array.isArray(item)) throw new Error(`${key} item is not a record`);
    const record = item as Record<string, unknown>;
    const out = {} as Record<K, string>;
    for (const field of fields) {
      if (typeof record[field] !== "string" || !record[field].trim()) throw new Error(`${key} item missing ${field}`);
      out[field] = record[field];
    }
    return out;
  });
}
