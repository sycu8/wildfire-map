# Articles

`articles/` is the source for `/bai-viet/{slug}`. It can be empty. The site then has no article URLs.

Add `articles/{slug}.md` or `articles/{slug}.json`, then from `pipeline/` run `npm run content`. That rewrites `articles.json`, which the Worker bundles. The slug is the filename.

Markdown:

```markdown
---
title_vi: Tiêu đề
title_en: Title
description_vi: Mô tả ngắn
description_en: Short description
updated: 2026-10-18
---
Đoạn tiếng Việt.

---en---
English paragraph.
```

JSON uses the same fields plus `body_vi` and `body_en`. Both languages are required. A hotspot is not a confirmed fire, so keep that disclaimer in the wording when the piece talks about heat detections.
