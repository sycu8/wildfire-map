import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { handleRequest } from "../src/api/http.ts";
import { HOTSPOT_DISCLAIMER, loadProvincePage, PROVINCE_FRONT_MATTER_KEYS } from "../src/province/page.ts";
import { D1NoticeRead, missingNoticesTable, noticeFrom } from "../src/province/notices.ts";
import { PROVINCE_PAGE_COVERAGE, PROVINCE_UNITS, slugFromSourceDir } from "../src/province/units.ts";
import { EMPTY_FRESHNESS, type FirePoint, type FireRead, type ProvinceCount } from "../src/store/read.ts";
import { fixturePath } from "./helpers.ts";

const EXPECTED_SLUGS = [
  "ha-noi",
  "cao-bang",
  "tuyen-quang",
  "dien-bien",
  "lai-chau",
  "son-la",
  "lao-cai",
  "thai-nguyen",
  "lang-son",
  "quang-ninh",
  "bac-ninh",
  "phu-tho",
  "hai-phong",
  "hung-yen",
  "ninh-binh",
  "thanh-hoa",
  "nghe-an",
  "ha-tinh",
  "quang-tri",
  "hue",
  "da-nang",
  "hoang-sa",
  "quang-ngai",
  "gia-lai",
  "khanh-hoa",
  "truong-sa",
  "dak-lak",
  "lam-dong",
  "dong-nai",
  "ho-chi-minh",
  "tay-ninh",
  "dong-thap",
  "vinh-long",
  "an-giang",
  "can-tho",
  "ca-mau",
];

class PageRead implements FireRead {
  constructor(private readonly points: FirePoint[]) {}
  async queryFires(): Promise<FirePoint[]> {
    return [];
  }
  async queryProvinceFires(args: { province: string; start: string; end: string; limit: number }): Promise<FirePoint[]> {
    return this.points
      .filter((point) => point.province_code === args.province)
      .filter((point) => point.acq_datetime_utc >= args.start && point.acq_datetime_utc < args.end)
      .slice(0, args.limit);
  }
  async countFires(): Promise<number> {
    return 0;
  }
  async heat() {
    return [];
  }
  async counts(start: string): Promise<ProvinceCount[]> {
    const week = start.startsWith("2026-10-12");
    return [{ province_code: "48", count: week ? 2 : 5, frp_sum: week ? 11 : 20, frp_max: week ? 8 : 9 }];
  }
  async lastUpdated(): Promise<string | null> {
    return "2026-10-18T03:00:00.000Z";
  }
  async provincesSince(): Promise<string[]> {
    return [];
  }
  async lastRuns() {
    return [];
  }
  async freshness() {
    return EMPTY_FRESHNESS;
  }
}

const points: FirePoint[] = [
  {
    lat: 16.1,
    lon: 108.2,
    frp: 8,
    confidence: "n",
    satellite: "N",
    acq_datetime_utc: "2026-10-17T00:00:00Z",
    province_code: "48",
  },
  {
    lat: 16.2,
    lon: 108.3,
    frp: 3,
    confidence: "h",
    satellite: "N",
    acq_datetime_utc: "2026-10-01T00:00:00Z",
    province_code: "48",
  },
];

describe("province pages", () => {
  it("keeps 36 pages and links the two districts to their provinces", () => {
    expect(PROVINCE_UNITS).toHaveLength(36);
    expect(PROVINCE_UNITS.map((unit) => unit.slug)).toEqual(EXPECTED_SLUGS);
    expect(new Set(EXPECTED_SLUGS).size).toBe(36);
    expect(PROVINCE_PAGE_COVERAGE.api_features).toBe(36);
    expect(PROVINCE_PAGE_COVERAGE.parent_province).toEqual({
      "hoang-sa": "da-nang",
      "truong-sa": "khanh-hoa",
    });
    expect(PROVINCE_UNITS.filter((unit) => unit.parent_province == null)).toHaveLength(34);
    expect(slugFromSourceDir("48_da_nang")).toBe("da-nang");
    expect(PROVINCE_UNITS.find((unit) => unit.slug === "hoang-sa")).toMatchObject({
      code: "hoang-sa",
      parent_id: "48",
      parent_province: "da-nang",
      name_vi: "Hoàng Sa",
      name_en: "Hoang Sa Special Zone (Da Nang)",
      full_name_vi: "Đặc khu Hoàng Sa (TP Đà Nẵng)",
      full_name_en: "Hoang Sa Special Zone (Da Nang)",
    });
    expect(PROVINCE_UNITS.find((unit) => unit.slug === "truong-sa")).toMatchObject({
      parent_province: "khanh-hoa",
      full_name_vi: "Đặc khu Trường Sa (tỉnh Khánh Hòa)",
      full_name_en: "Truong Sa Special Zone (Khanh Hoa)",
    });
  });

  it("loads recent hotspots, 7- and 30-day stats, and the bilingual disclaimer", async () => {
    const page = await loadProvincePage("da-nang", {
      api: new PageRead(points),
      notices: {
        async forSlug() {
          return [
            {
              id: 1,
              province_slug: "da-nang",
              title_vi: "Thông báo",
              title_en: "Notice",
              body_vi: "Nội dung.",
              body_en: "Body.",
              source_url: "https://example.com/notice",
              source_name: "Example",
              published_at: "2026-10-01T00:00:00Z",
              created_at: "2026-10-02T00:00:00Z",
            },
          ];
        },
      },
      now: new Date("2026-10-18T12:00:00.000Z"),
    });
    expect(page).not.toBeNull();
    if (!page) return;
    expect(page.disclaimer).toEqual(HOTSPOT_DISCLAIMER);
    expect(page.front_matter.title_vi).toBe("Đà Nẵng: điểm nhiệt vệ tinh");
    expect(page.front_matter.title_en).toBe("Da Nang: satellite hotspots");
    expect(page.front_matter.updated).toBe("2026-10-18T03:00:00.000Z");
    expect(Object.keys(page.front_matter).sort()).toEqual([...PROVINCE_FRONT_MATTER_KEYS].sort());
    expect(page.stats.days_7).toMatchObject({ from: "2026-10-12", to: "2026-10-18", count: 2, frp_sum: 11, frp_max: 8 });
    expect(page.stats.days_30).toMatchObject({ from: "2026-09-19", to: "2026-10-18", count: 5 });
    expect(page.hotspots).toHaveLength(1);
    expect(page.hotspots[0]?.acq_datetime_utc).toBe("2026-10-17T00:00:00Z");
    expect(page.notices).toHaveLength(1);
    expect(page.note_vi).toBeNull();
    expect(page.geometry).toBeTruthy();
    expect(page.center).not.toBeNull();
    expect(page.parent_province).toBeNull();
    expect(page.coverage.api_features).toBe(36);
    expect(page.coverage.parent_province["hoang-sa"]).toBe("da-nang");
  });

  it("says Hoàng Sa and Trường Sa are part of Vietnam and belong to their provinces", async () => {
    const hoangSa = await loadProvincePage("hoang-sa", {
      api: new PageRead([]),
      now: new Date("2026-10-18T00:00:00.000Z"),
    });
    expect(hoangSa?.parent_province).toBe("da-nang");
    expect(hoangSa?.parent_label_vi).toBe("TP. Đà Nẵng");
    expect(hoangSa?.name_en).toBe("Hoang Sa Special Zone (Da Nang)");
    expect(hoangSa?.parent_label_en).toBe("Da Nang");
    expect(hoangSa?.front_matter.title_en).toBe("Hoang Sa Special Zone (Da Nang): satellite hotspots");
    expect(hoangSa?.note_vi).toBe("Đặc khu Hoàng Sa là một phần của Việt Nam. Đặc khu Hoàng Sa thuộc TP. Đà Nẵng.");
    expect(hoangSa?.note_en).toBe(
      "Hoang Sa Special Zone (Da Nang) is part of Vietnam. Hoang Sa Special Zone (Da Nang) belongs to Da Nang.",
    );
    expect(hoangSa?.note_vi).not.toMatch(/không phải|tranh chấp|dữ liệu bản đồ/i);
    expect(hoangSa?.note_en).not.toMatch(/not a unit|disputed|map data/i);
    expect(hoangSa?.hotspots).toEqual([]);
    const truongSa = await loadProvincePage("truong-sa", {
      api: new PageRead([]),
      now: new Date("2026-10-18T00:00:00.000Z"),
    });
    expect(truongSa?.parent_province).toBe("khanh-hoa");
    expect(truongSa?.note_vi).toBe("Đặc khu Trường Sa là một phần của Việt Nam. Đặc khu Trường Sa thuộc tỉnh Khánh Hòa.");
    expect(truongSa?.name_en).toBe("Truong Sa Special Zone (Khanh Hoa)");
    expect(truongSa?.parent_label_en).toBe("Khanh Hoa");
    expect(truongSa?.note_en).toBe(
      "Truong Sa Special Zone (Khanh Hoa) is part of Vietnam. Truong Sa Special Zone (Khanh Hoa) belongs to Khanh Hoa.",
    );
    expect(await loadProvincePage("not-a-province", { api: new PageRead([]) })).toBeNull();
  });

  it("serves the page and the notices read API", async () => {
    const deps = {
      api: new PageRead(points),
      notices: {
        async forSlug(slug: string) {
          return slug === "da-nang"
            ? [
                {
                  id: 4,
                  province_slug: "da-nang",
                  title_vi: "A",
                  title_en: "A",
                  body_vi: "B",
                  body_en: "B",
                  source_url: "https://example.com/a",
                  source_name: "Example",
                  published_at: "2026-10-01T00:00:00Z",
                  created_at: "2026-10-01T00:00:00Z",
                },
              ]
            : [];
        },
      },
      now: new Date("2026-10-18T00:00:00.000Z"),
    };
    const page = await handleRequest(new Request("https://chayrung.orangecloud.vn/api/tinh/da-nang"), deps);
    expect(page.status).toBe(200);
    expect(page.headers.get("Cache-Control")).toBe("public, max-age=60");
    const body = (await page.json()) as { slug: string; disclaimer: { vi: string; en: string } };
    expect(body.slug).toBe("da-nang");
    expect(`${body.disclaimer.vi} / ${body.disclaimer.en}`).toBe(
      "Điểm nhiệt không phải đám cháy đã xác nhận / A hotspot is not a confirmed fire",
    );
    const missing = await handleRequest(new Request("https://chayrung.orangecloud.vn/api/tinh/nope"), deps);
    expect(missing.status).toBe(404);
    const notices = await handleRequest(new Request("https://chayrung.orangecloud.vn/api/notices?province=da-nang"), deps);
    expect(notices.status).toBe(200);
    expect(notices.headers.get("Cache-Control")).toBe("no-store");
    expect(await notices.json()).toMatchObject({ province_slug: "da-nang", notices: [{ id: 4 }] });
    const html = await handleRequest(new Request("https://firetrace.orangecloud.vn/tinh/da-nang"), deps);
    expect(html.status).toBe(200);
    const markup = await html.text();
    expect(markup).toContain('href="tel:114"');
    expect(markup).toContain("ⓘ");
    expect(markup).toContain('data-testid="stat-7">2<');
    expect(markup).toContain('data-testid="stat-30">5<');
    expect(markup).toContain("2026-10-17T00:00:00Z");
    expect(markup).toContain('data-testid="notice-list"');
    expect(markup).toContain(">A<");
    expect(markup).toContain("data-province-view");
    const bad = await handleRequest(new Request("https://chayrung.orangecloud.vn/api/notices?province=nope"), deps);
    expect(bad.status).toBe(400);
    expect(await bad.json()).toEqual({ error: "invalid_province", param: "province" });
  });

  it("returns no notices when the table is not applied yet, and drops a non-http source", async () => {
    const missing = {
      prepare() {
        return {
          bind() {
            return {
              async all() {
                throw new Error("D1_ERROR: no such table: province_notices");
              },
            };
          },
        };
      },
    } as unknown as D1Database;
    expect(await new D1NoticeRead(missing).forSlug("da-nang")).toEqual([]);
    expect(missingNoticesTable(new Error("no such table: province_notices"))).toBe(true);
    expect(
      noticeFrom({
        id: 1,
        province_slug: "da-nang",
        title_vi: "A",
        title_en: "A",
        body_vi: "B",
        body_en: "B",
        source_url: "javascript:alert(1)",
        source_name: "Bad",
        published_at: "2026-10-01T00:00:00Z",
        created_at: "2026-10-01T00:00:00Z",
      }),
    ).toBeNull();

    const db = new DatabaseSync(":memory:");
    db.exec(readFileSync(fixturePath("migrations/0007_province_notices.sql"), "utf8"));
    db.prepare(
      `INSERT INTO province_notices
        (id, province_slug, title_vi, title_en, body_vi, body_en, source_url, source_name, published_at, created_at)
       VALUES (2, 'son-la', 'Tiêu đề', 'Title', 'Nội dung', 'Body', 'https://kiemlam.org.vn/notice', 'Cục Kiểm lâm', '2026-10-01T00:00:00Z', '2026-10-02T00:00:00Z')`,
    ).run();
    const read = new D1NoticeRead({
      prepare(sql: string) {
        return {
          bind(...args: unknown[]) {
            return {
              async all() {
                const values: unknown[] = [];
                const rewritten = sql.replace(/\?(\d+)/g, (_match, index: string) => {
                  values.push(args[Number(index) - 1]);
                  return "?";
                });
                return { results: db.prepare(rewritten).all(...(values as never[])) };
              },
            };
          },
        };
      },
    } as unknown as D1Database);
    const rows = await read.forSlug("son-la");
    expect(rows).toHaveLength(1);
    expect(rows[0]?.source_name).toBe("Cục Kiểm lâm");
  });

  it("keeps the notices migration in its own file", () => {
    const sql = readFileSync(fixturePath("migrations/0007_province_notices.sql"), "utf8");
    for (const column of [
      "id",
      "province_slug",
      "title_vi",
      "title_en",
      "body_vi",
      "body_en",
      "source_url",
      "source_name",
      "published_at",
      "created_at",
    ]) {
      expect(sql).toContain(column);
    }
    expect(sql).toContain("CREATE TABLE IF NOT EXISTS province_notices");
    expect(sql).not.toMatch(/\bINSERT\b/i);
  });
});
