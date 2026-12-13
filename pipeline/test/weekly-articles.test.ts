import { describe, expect, it, vi } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { generateWeekly, parseDraft, validateCopy, type WriterEnv } from "../src/editorial/generate.ts";
import { issue } from "../src/editorial/briefs.ts";
import { editorialRoute, publishedArticles, review } from "../src/editorial/api.ts";
import { articleDocument, renderDocument } from "../src/seo/html.ts";
import { sitemapXml } from "../src/seo/files.ts";
const now = new Date("2026-12-13T01:00:00Z");
const draft = [
  "Rừng vẫn xanh, vì sao vẫn có thể cháy?",
  "Tán rừng xanh có thể che khuất lớp lá khô dễ bén lửa. Cần kiểm tra thông báo tại địa phương trước khi đi chơi.",
  "## Dưới tán rừng",
  ...Array.from(
    { length: 25 },
    (_, n) => "Điểm khảo sát thứ " + n + " có cây con mọc cạnh gốc già và một khoảng đất còn trống.",
  ),
  "## Phòng cháy khi đi rừng",
  ...Array.from(
    { length: 25 },
    (_, n) => "Trong ô số " + n + " người đi khảo sát ghi lại tình trạng của cây non. ",
  ),
].join("\n\n");
function setup() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(readFileSync("migrations/0022_weekly_articles.sql", "utf8"));
  sqlite.exec(readFileSync("migrations/0024_article_images.sql", "utf8"));
  const db = {
    prepare(sql: string) {
      let args: never[] = [];
      const s = sqlite.prepare(sql);
      return {
        bind(...a: never[]) {
          args = a;
          return this;
        },
        async first() {
          return s.get(...args) ?? null;
        },
        async all() {
          return { results: s.all(...args) };
        },
        async run() {
          s.run(...args);
          return { meta: sqlite.prepare("SELECT changes() AS changes").get() };
        },
      };
    },
  } as unknown as D1Database;
  const bytes = new Uint8Array(1100);
  bytes.set(new TextEncoder().encode("WEBP"), 8);
  const run = vi.fn(async (model: string) =>
    model.includes("flux") ? { image: "AA==" } : { choices: [{ message: { content: draft } }] },
  );
  const put = vi.fn(async () => ({ key: "image" }));
  const env = {
    DB: db,
    ASSETS: { put, get: async () => ({ body: bytes }) },
    AI: { run },
    IMAGES: {
      input: () => ({ transform: () => ({ output: async () => ({ response: () => new Response(bytes) }) }) }),
    },
  } as unknown as WriterEnv;
  return { env, sqlite, db, run, put };
}
describe("weekly editorial queue", () => {
  it("starts Sunday 08:00 ICT and rotates subjects", () => {
    expect(issue(new Date(+now - 1)).week).toBe("2026-12-06");
    expect(issue(now).week).toBe("2026-12-13");
    const cycle = Array.from({length: 16}, (_, i) => issue(new Date(+now + i * 604800000)));
    const topics = ["Giáo dục bảo vệ rừng","Phòng cháy rừng","Công nghệ bảo vệ rừng","Công nghệ phát hiện cháy rừng"];
    expect(cycle.map(p => p.topic)).toEqual(Array(4).fill(topics).flat());
    expect(new Set(cycle.map(p => p.angle)).size).toBe(16);
    for (const p of cycle) {
      expect(p.scenes).toHaveLength(2);
      expect(p.scenes[0].art).not.toBe(p.scenes[1].art);
      expect(p.slug).toMatch(/^[a-z-]+-\d{4}-\d{2}-\d{2}$/);
      expect(p.sources.every(s => s.url.startsWith("https://") && !!s.facts)).toBe(true);
      if (p.key === "phat-hien-chay") expect(p.sources.some(s=>s.url.includes("firms.modaps.eosdis.nasa.gov"))).toBe(true);
    }
  });
  it("refreshes the topic and slug on a failed edition retry", async () => {
    const {env,sqlite}=setup();
    sqlite.prepare("INSERT INTO weekly_articles(week,slug,topic,state,changed) VALUES (?,?,?,'failed',?)")
      .run(issue(now).week,"trong-rung-2026-12-13","Trồng rừng",new Date(+now-3600000).toISOString());
    await generateWeekly(env, now);
    const {slug,topic}=issue(now);
    expect(sqlite.prepare("SELECT slug,topic,state FROM weekly_articles").get()).toEqual({slug,topic,state:"draft"});
  });
  it("blocks short, unsafe, incomplete or repeated submissions", () => {
    const copy = parseDraft(draft);
    expect(validateCopy(copy)).toBe(true);
    for (const body of [
      "short.",
      copy.body + " https://example.com.",
      copy.body + " sáng nay.",
      copy.body.slice(0, -1),
      copy.body + copy.body,
    ])
      expect(validateCopy({ ...copy, body })).toBe(false);
  });
  it("claims once, isolates drafts, enforces versioned review, publishes and withdraws", async () => {
    const { env, db, sqlite, run, put } = setup();
    await Promise.all([generateWeekly(env, now), generateWeekly(env, now)]);
    expect(run).toHaveBeenCalledTimes(4);
    expect(put).toHaveBeenCalledTimes(3);
    const { slug, week } = issue(now);
    const path = "/bai-viet/" + slug;
    const images = [1, 2].map((slot) => new Request("https://chayrung.vn/article-media/" + slug + "/" + slot + ".webp"));
    const cover = new Request("https://chayrung.vn/article-covers/" + slug + ".webp");
    for (const req of [cover, ...images]) expect((await editorialRoute(req, env))?.status).toBe(404);
    expect(await publishedArticles(db, path)).toHaveLength(0);
    expect(
      (
        await editorialRoute(new Request("https://chayrung.vn/api/ops/editorial"), {
          ...env,
          P1_ENABLED: "true",
          ACCESS_TEAM_DOMAIN: "example",
          ACCESS_AUD: "a",
        })
      )?.status,
    ).toBe(401);
    const act = (version: number, action: string) =>
      review(db, "editor@example.org", { version, action, week, ...parseDraft(draft) });
    await act(0, "save");
    await expect(act(0, "approve")).rejects.toMatchObject({ status: 409 });
    await act(1, "reject");
    await generateWeekly(env, now);
    expect(run).toHaveBeenCalledTimes(4);
    await act(2, "restore");
    await act(3, "approve");
    expect((await editorialRoute(cover, env))?.status).toBe(200);
    const published = await publishedArticles(db, path);
    expect(sitemapXml(await publishedArticles(db, "/sitemap.xml"))).toContain(path);
    const html = renderDocument(articleDocument(published[0], { scripts: "", styles: "" }));
    for (const req of images) {
      expect((await editorialRoute(req, env))?.status).toBe(200);
      expect(html).toContain('src="' + new URL(req.url).pathname + '"');
    }
    expect(html).not.toContain("editorial/2026-");
    expect(html.match(/Tranh minh họa do Workers AI tạo/g)).toHaveLength(2);
    expect(html.indexOf("/2.webp")).toBeLessThan(html.indexOf("<h2>Nguồn tham khảo</h2>"));
    expect(html).toContain("www.fao.org");
    expect(html).toContain("Phòng cháy khi đi rừng");
    expect(html).not.toContain("editor@example.org");
    await act(4, "withdraw");
    expect(await publishedArticles(db, path)).toHaveLength(0);
    for (const req of [cover, ...images]) expect((await editorialRoute(req, env))?.status).toBe(404);
    expect(sqlite.prepare("SELECT * FROM weekly_reviews").all()).toHaveLength(5);
  });
});
