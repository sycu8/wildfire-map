import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { parseArticleSource, type Article } from "./articles.ts";

/**
 * Read `web/content/articles`. Dotfiles are ignored. An empty directory is valid
 * and returns no articles. The Worker serves the bundled copy of this list.
 */
export function readArticleDirectory(dir: string): Article[] {
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT") return [];
    throw error;
  }
  const files = names.filter((name) => !name.startsWith(".") && (name.endsWith(".md") || name.endsWith(".json"))).sort();
  const articles: Article[] = [];
  const seen = new Set<string>();
  for (const name of files) {
    const article = parseArticleSource(name, readFileSync(join(dir, name), "utf8"));
    if (seen.has(article.slug)) throw new Error(`duplicate article slug ${article.slug}`);
    seen.add(article.slug);
    articles.push(article);
  }
  articles.sort((a, b) => a.slug.localeCompare(b.slug));
  return articles;
}
