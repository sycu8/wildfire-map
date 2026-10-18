import rawArticles from "../../../web/content/articles.json" with { type: "json" };

export interface Article {
  slug: string;
  titleVi: string;
  titleEn: string;
  descriptionVi: string;
  descriptionEn: string;
  /** YYYY-MM-DD */
  updated: string;
  bodyVi: string;
  bodyEn: string;
}

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export function isArticle(value: unknown): value is Article {
  if (typeof value !== "object" || value == null) return false;
  const row = value as Record<string, unknown>;
  return (
    typeof row.slug === "string" &&
    SLUG.test(row.slug) &&
    typeof row.titleVi === "string" &&
    row.titleVi.trim() !== "" &&
    typeof row.titleEn === "string" &&
    row.titleEn.trim() !== "" &&
    typeof row.descriptionVi === "string" &&
    row.descriptionVi.trim() !== "" &&
    typeof row.descriptionEn === "string" &&
    row.descriptionEn.trim() !== "" &&
    typeof row.updated === "string" &&
    DAY.test(row.updated) &&
    typeof row.bodyVi === "string" &&
    row.bodyVi.trim() !== "" &&
    typeof row.bodyEn === "string" &&
    row.bodyEn.trim() !== ""
  );
}

function assertArticles(value: unknown): Article[] {
  if (!Array.isArray(value)) throw new Error("web/content/articles.json must be an array");
  return value.map((row, index) => {
    if (!isArticle(row)) throw new Error(`web/content/articles.json[${index}] is not a valid article`);
    return row;
  });
}

/**
 * Articles bundled from `web/content/articles`. The directory may be empty.
 * Regenerate this JSON with `npm run content` in `pipeline/` after adding a file.
 */
export const bundledArticles: readonly Article[] = assertArticles(rawArticles);

export function articleBySlug(slug: string, articles: readonly Article[] = bundledArticles): Article | undefined {
  return articles.find((article) => article.slug === slug);
}

interface ArticleFields {
  title_vi?: string;
  title_en?: string;
  description_vi?: string;
  description_en?: string;
  updated?: string;
}

function slugFromFilename(filename: string): string {
  const base = filename.split(/[/\\]/).pop() ?? filename;
  const stem = base.replace(/\.(md|json)$/i, "");
  return stem.toLowerCase();
}

function articleFromFields(filename: string, fields: ArticleFields, bodyVi: string, bodyEn: string): Article {
  const article = {
    slug: slugFromFilename(filename),
    titleVi: fields.title_vi?.trim() ?? "",
    titleEn: fields.title_en?.trim() ?? "",
    descriptionVi: fields.description_vi?.trim() ?? "",
    descriptionEn: fields.description_en?.trim() ?? "",
    updated: fields.updated?.trim() ?? "",
    bodyVi: bodyVi.trim(),
    bodyEn: bodyEn.trim(),
  };
  if (!isArticle(article)) throw new Error(`${filename} is missing a title, description, date, or bilingual body`);
  return article;
}

function parseFrontMatter(filename: string, block: string): ArticleFields {
  const fields: Record<string, string> = {};
  for (const line of block.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const split = line.indexOf(":");
    if (split === -1) throw new Error(`${filename} has a front-matter line without a colon`);
    const key = line.slice(0, split).trim();
    let value = line.slice(split + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    fields[key] = value;
  }
  return fields;
}

/** Parse one markdown or JSON file from `web/content/articles`. The slug is the filename. */
export function parseArticleSource(filename: string, text: string): Article {
  if (filename.endsWith(".json")) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new Error(`${filename} is not valid JSON`);
    }
    if (typeof parsed !== "object" || parsed == null) throw new Error(`${filename} must be an object`);
    const row = parsed as ArticleFields & { body_vi?: string; body_en?: string };
    return articleFromFields(filename, row, row.body_vi ?? "", row.body_en ?? "");
  }
  if (filename.endsWith(".md")) {
    const match = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/);
    if (!match) throw new Error(`${filename} is missing front matter`);
    const [bodyVi, bodyEn = ""] = match[2].split(/\r?\n---en---\r?\n/);
    return articleFromFields(filename, parseFrontMatter(filename, match[1]), bodyVi, bodyEn);
  }
  throw new Error(`${filename} is not an article file`);
}
