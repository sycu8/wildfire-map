import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { DISCLAIMER_EN, DISCLAIMER_VI, UNVERIFIED_MARK, parseArticle } from "./articles.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dir = path.join(root, "content/articles");

test("published articles parse, cite sources, and carry both schemas", async () => {
  const names = (await readdir(dir)).filter((name) => name.endsWith(".md")).sort();
  assert.ok(names.length >= 6);
  for (const name of names) {
    const markdown = await readFile(path.join(dir, name), "utf8");
    const article = parseArticle(markdown, name.slice(0, -3));
    assert.equal(article.disclaimer_vi, DISCLAIMER_VI);
    assert.equal(article.disclaimer_en, DISCLAIMER_EN);
    assert.ok(article.schema.includes("Article"));
    assert.ok(article.schema.includes("FAQPage"));
    assert.equal(markdown.includes(UNVERIFIED_MARK), false);
    const front = markdown.split("\n---\n", 2)[0];
    for (const line of front.split("\n").slice(1)) {
      if (!line.trim()) continue;
      assert.equal(/^\S.+:\s+\S/.test(line), true, `${name} front matter is not one field per line`);
    }
  }
});

test("an unverified mark fails the publish check", () => {
  const sample = `---
slug: mau
title_vi: "Mẫu"
title_en: "Sample"
description_vi: "Mô tả"
description_en: "Description"
updated: 2026-10-18
schema:
  - Article
  - FAQPage
keywords:
  - mẫu
disclaimer_vi: "${DISCLAIMER_VI}"
disclaimer_en: "${DISCLAIMER_EN}"
sources:
  - id: firms-faq
    title_vi: "Hỏi đáp FIRMS"
    title_en: "FIRMS FAQ"
    url: https://www.earthdata.nasa.gov/data/tools/firms/faq
    checked: 2026-10-18
faq:
  - q_vi: "Hỏi"
    q_en: "Ask"
    a_vi: "Đáp"
    a_en: "Answer"
---

${DISCLAIMER_VI} ${UNVERIFIED_MARK}

---en---

${DISCLAIMER_EN}
`;
  assert.throws(() => parseArticle(sample, "mau"), new RegExp(UNVERIFIED_MARK.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
});
