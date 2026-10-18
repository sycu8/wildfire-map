/**
 * Reads `web/content/articles/*.md` and writes `web/content/articles.json`.
 *
 * The `/bai-viet/{slug}` route can import that JSON. This script does not
 * run inside the Worker. Pass `--check` to fail when the JSON is stale or
 * any article contains `[cần kiểm chứng]`.
 */
import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { articleJsonLd, articlePath, parseArticle } from "../src/articles.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dir = path.join(root, "content/articles");
const out = path.join(root, "content/articles.json");

const names = (await readdir(dir)).filter((name) => name.endsWith(".md")).sort();
if (names.length === 0) {
  console.error("no articles in web/content/articles");
  process.exit(1);
}

const articles = [];
for (const name of names) {
  const slug = name.slice(0, -3);
  const markdown = await readFile(path.join(dir, name), "utf8");
  const article = parseArticle(markdown, slug);
  const [articleLd, faqLd] = articleJsonLd(article);
  articles.push({
    slug: article.slug,
    titleVi: article.title_vi,
    titleEn: article.title_en,
    descriptionVi: article.description_vi,
    descriptionEn: article.description_en,
    updated: article.updated,
    bodyVi: article.body_vi,
    bodyEn: article.body_en,
    schema: article.schema,
    keywords: article.keywords,
    disclaimerVi: article.disclaimer_vi,
    disclaimerEn: article.disclaimer_en,
    sources: article.sources,
    faq: article.faq,
    path: articlePath(slug),
    jsonLd: [articleLd, faqLd],
  });
}

const bundle = `${JSON.stringify(articles, null, 2)}\n`;
const check = process.argv.includes("--check");
if (check) {
  const current = await readFile(out, "utf8").catch(() => "");
  if (current !== bundle) {
    console.error("web/content/articles.json does not match the markdown. Run: node --experimental-strip-types scripts/load-articles.mjs");
    process.exit(1);
  }
  console.log(`articles ok (${articles.length})`);
} else {
  await writeFile(out, bundle);
  console.log(`wrote ${articles.length} articles to content/articles.json`);
}
