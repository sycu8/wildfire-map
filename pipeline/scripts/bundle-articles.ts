import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { readArticleDirectory } from "../src/seo/articles-fs.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
const articles = readArticleDirectory(join(root, "web/content/articles"));
writeFileSync(join(root, "web/content/articles.json"), `${JSON.stringify(articles, null, 2)}\n`);
