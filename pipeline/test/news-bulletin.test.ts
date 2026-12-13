import { describe, expect, it, vi } from "vitest";
import {
  articleEvidence,
  classify,
  cleanUrl,
  groupNews,
  listingLinks,
  storyDate,
  type Story,
} from "../src/news/bulletin.ts";
import { collectBulletin } from "../src/news/collect.ts";
import { bulletinDocument } from "../src/seo/bulletin.ts";
import { renderDocument } from "../src/seo/html.ts";
vi.mock("../src/news/feeds.ts", async (importOriginal) => {
  const mod = await importOriginal<typeof import("../src/news/feeds.ts")>();
  return { ...mod, waitTurn: async () => {} };
});
const now = new Date("2026-12-13T03:00:00Z");
const item = {
  title: "Cháy rừng ở Đắk Lắk",
  description: "Lực lượng địa phương tiếp cận hiện trường.",
  url: "https://thanhnien.vn/chay-rung-18501.htm",
  source: "untrusted",
  publishedAt: "2026-12-12T03:00:00.000Z",
};
const first = classify(item, +now)!;
const second = classify({ ...item, url: "https://nhandan.vn/chay-rung-post999.html" }, +now)!;
const page = "https://nhandan.vn/tu-khoa/chayrung-tag1699.html";
const list = '<h2><a href="/chay-rung-post999.html?utm=1">Cháy rừng ở Đắk Lắk</a></h2>';

describe("Vietnam forest news", () => {
  it("accepts only the publisher's own HTTPS articles and normalizes tracking links", () => {
    expect(cleanUrl("https://nhandan.vn.example.com/a.html")).toBeNull();
    expect(cleanUrl("https://user@nhandan.vn/a.html")).toBeNull();
    expect(cleanUrl(item.url, page)).toBeNull();
    expect(listingLinks(list + list + list.replace("/chay-", "https://bad.example/chay-"), page)).toEqual([
      { title: item.title, url: second.url },
    ]);
    expect(storyDate('{"datePublished":"2026-12-12T10:00:00+07:00"}')).toBe(item.publishedAt);
    expect(storyDate("undated")).toBeNull();
  });
  it("limits topics to domestic forest coverage and distinguishes prevention", () => {
    expect(first).toMatchObject({ topic: "fire", source: "Thanh Niên", province: "66" });
    for (const title of [
      "Cháy rừng ở Indonesia",
      "Cháy rừng ở miền bắc Algeria",
      "Thu hoạch lúa ở Gia Lai",
      "Cháy rừng ở một nơi xa",
    ])
      expect(classify({ ...item, title }, +now)).toBeNull();
    expect(classify({ ...item, title: "Gia Lai chủ động phòng cháy rừng" }, +now)?.topic).toBe("prevent");
    expect(classify({ ...item, title: "Phục hồi rừng ngập mặn ở Cà Mau" }, +now)?.topic).toBe("grow");
    expect(classify({ ...item, publishedAt: "2021-10-01" }, +now)).toBeNull();
  });
  it("breaks ties by publisher and rewards verifiable detail, preserving alternate links", () => {
    expect(groupNews([first, first, second])).toEqual([{ lead: second, others: [first] }]);
    const rich = classify(
      { ...item, description: "UBND xã Đức Bình, Đắk Lắk huy động 120 người lúc 14 giờ để bảo vệ 33 ha rừng." },
      +now,
    )!;
    expect(groupNews([second, rich])[0].lead).toBe(rich);
  });
  it("separates distinct communes, updates and later incidents", () => {
    const a = { ...first, description: "Tại xã Đức Bình, Đắk Lắk." };
    for (const b of [
      { ...second, description: "Tại xã Ô Loan, Đắk Lắk." },
      { ...second, title: "Đã khống chế cháy rừng ở Đắk Lắk" },
      { ...second, publishedAt: "2026-12-08T00:00:00Z" },
    ])
      expect(groupNews([a, b])).toHaveLength(2);
  });
  it("matches republished bodies with rewritten headlines without retaining text", () => {
    const content = Array.from({ length: 100 }, (_, i) => "rừng số " + i).join(" ");
    const sketch = articleEvidence(
      '<article itemprop="articleBody"><p>Hạt kiểm lâm huy động 40 người ' + content + "</p></article>",
    );
    expect(sketch.fingerprint).toHaveLength(128);
    expect(sketch.facts).toBe(2);
    expect(JSON.stringify(sketch)).not.toContain(content);
    expect(
      groupNews([
        { ...first, ...sketch },
        { ...second, ...sketch, title: "Hàng trăm người cứu cây tại Đắk Lắk", description: "" },
      ]),
    ).toHaveLength(1);
  });
  it("uses partial text overlap only with corroborating location, topic and headline", () => {
    const fingerprint = Array.from({ length: 120 }, (_, i) => i * 2);
    const a = {
      ...first,
      topic: "protect" as const,
      title: "Đắk Lắk tập trung khắc phục tồn tại trong quản lý, bảo vệ rừng",
      fingerprint,
    };
    const b = {
      ...second,
      topic: "protect" as const,
      title: "Đắk Lắk xử lý căn cơ các tồn tại trong quản lý, bảo vệ rừng",
      fingerprint: fingerprint.map((v) => (v < 110 ? v : v + 1)),
    };
    expect(groupNews([a, b])).toHaveLength(1);
    expect(groupNews([a, { ...b, title: "Bảo vệ cây quý trong vườn quốc gia" }])).toHaveLength(2);
  });
  it("renders filtered, escaped, paginated links without the stored comparison data", () => {
    function render(stories: Story[], query = "") {
      return renderDocument(
        bulletinDocument({ updated: now.toISOString(), stories, checked: {} }, new URLSearchParams(query), {
          scripts: "",
          styles: "",
        }),
      );
    }
    const html = render([first, second], "q=dak+lak&topic=fire&province=66");
    expect(html).toContain("Đối chiếu thêm 1 bài");
    expect(html).toContain(second.url);
    expect(html).not.toContain(first.description);
    expect(render([first], "topic=grow")).not.toContain(first.url);
    expect(render([first], 'q="><script>bad()</script>')).not.toContain("<script>bad()");
    const stories = Array.from({ length: 16 }, (_, i) => ({
      ...first,
      url: "https://thanhnien.vn/" + i + ".htm",
      publishedAt: new Date(+now - i * 86400000 * 4).toISOString(),
    }));
    expect(render(stories).match(/class="forest-story"/g)).toHaveLength(6);
    expect(render(stories, "page=3").match(/class="forest-story"/g)).toHaveLength(4);
  });
  it("keeps the snapshot on outage and respects robots and 429", async () => {
    const putJson = vi.fn();
    const store = { readForUpdate: async () => ({ stories: [first], checked: {} }), putJson };
    for (const status of [200, 429]) {
      const fetcher = vi.fn(async () => new Response("User-agent: *\nDisallow: /", { status }));
      const old = { ...first, publishedAt: "2026-12-01T00:00:00Z" };
      await expect(
        collectBulletin({ ...store, readForUpdate: async () => ({ stories: [old] }) }, [], fetcher, now, 5, [
          page,
        ]),
      ).rejects.toThrow("No feeds");
      expect(fetcher).toHaveBeenCalledTimes(1);
    }
    expect(putJson).not.toHaveBeenCalled();
    const fetcher = async (url: RequestInfo | URL) =>
      new Response(
        String(url) === page
          ? list
          : String(url) === second.url
            ? '<meta property="article:published_time" content="' + item.publishedAt + '">'
            : "",
      );
    expect(await collectBulletin(store, [], fetcher, now, 5, [page])).toEqual({ success: 1, count: 2 });
    expect(putJson).toHaveBeenCalledTimes(1);
  });
});
