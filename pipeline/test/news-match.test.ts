import { describe, expect, it } from "vitest";
import { COMMUNES } from "../src/news/communes.ts";
import { NEWS_FEEDS } from "../src/news/feeds.ts";
import { articleAdmin, hasFireKeyword, matchArticle, type MatchCluster, type NewsArticle } from "../src/news/match.ts";
import { robotsDecision } from "../src/news/robots.ts";
import { parseRss } from "../src/news/rss.ts";
import { parseSearchHtml } from "../src/news/search.ts";
import { isPublicArticleUrl } from "../src/news/url.ts";

const when = "2026-10-10T03:00:00.000Z";

function cluster(patch: Partial<MatchCluster> & Pick<MatchCluster, "eventId" | "provinceCode">): MatchCluster {
  return {
    district: "Huyện Mường La",
    lat: 21.52,
    lon: 104.03,
    start: "2026-10-10T00:00:00.000Z",
    end: "2026-10-10T06:00:00.000Z",
    members: [{ id: `det-${patch.eventId}`, time: "2026-10-10T02:00:00.000Z" }],
    ...patch,
  };
}

function article(patch: Partial<NewsArticle>): NewsArticle {
  return {
    url: "https://vnexpress.net/chay-rung",
    title: "Cháy rừng ở huyện Mường La, Sơn La",
    source: "VnExpress",
    publishedAt: when,
    description: "",
    ...patch,
  };
}

describe("news match", () => {
  const one = [cluster({ eventId: "e1", provinceCode: "14" })];

  it("accepts the same province, the same district, and the same day", () => {
    const decision = matchArticle(article({}), one);
    expect(decision.accepted).toBe(true);
    expect(decision.eventId).toBe("e1");
    expect(decision.detectionId).toBe("det-e1");
    expect(decision.score).toBeGreaterThanOrEqual(0.75);
    expect(decision.reasons.join(" ")).toContain("Mường La");
  });

  it("rejects a province-only article even when that province has one cluster", () => {
    const decision = matchArticle(article({ title: "Cháy rừng tại Sơn La", description: "Lực lượng đang khống chế đám cháy." }), one);
    expect(decision.accepted).toBe(false);
    expect(decision.score).toBeLessThan(0.75);
    expect(decision.reasons.join(" ")).toContain("no named place");
  });

  it("rejects a province-only article when several clusters share the window", () => {
    const clusters = [
      cluster({ eventId: "e1", provinceCode: "14" }),
      cluster({ eventId: "e2", provinceCode: "14", district: "Huyện Mai Sơn", members: [{ id: "det-e2", time: when }] }),
    ];
    const decision = matchArticle(article({ title: "Cháy rừng tại Sơn La" }), clusters);
    expect(decision.accepted).toBe(false);
    expect(decision.score).toBeLessThan(0.75);
    expect(decision.reasons.join(" ")).toContain("2 clusters");
  });

  it("rejects a named district that is not the cluster district", () => {
    const decision = matchArticle(article({ title: "Cháy rừng ở huyện Mai Sơn, Sơn La" }), one);
    expect(decision.accepted).toBe(false);
    expect(decision.reasons.join(" ")).toContain("does not match");
  });

  it("rejects a date more than three days away", () => {
    const decision = matchArticle(article({ publishedAt: "2026-10-16T03:00:00.000Z" }), one);
    expect(decision.accepted).toBe(false);
    expect(decision.reasons.join(" ")).toContain("within 3 days");
  });

  it("maps a former province name onto the July 2025 unit", () => {
    const clusters = [cluster({ eventId: "dn", provinceCode: "48", district: "Huyện Hòa Vang" })];
    const decision = matchArticle(
      article({ title: "Cháy đồi ở huyện Hòa Vang, Quảng Nam", url: "https://tuoitre.vn/chay-doi" }),
      clusters,
    );
    expect(decision.accepted).toBe(true);
    expect(decision.provinceCode).toBe("48");
  });

  it("accepts the town within 25 km when the cluster has no district", () => {
    const clusters = [
      cluster({ eventId: "near", provinceCode: "14", district: null, lat: 21.55, lon: 104.05 }),
      cluster({ eventId: "far", provinceCode: "14", district: null, lat: 21.1, lon: 103.4, members: [{ id: "det-far", time: when }] }),
    ];
    const decision = matchArticle(article({ title: "Cháy rừng ở thị trấn Mường La, Sơn La" }), clusters, [
      { name: "Mường La", lat: 21.52, lon: 104.03 },
    ]);
    expect(decision.accepted).toBe(true);
    expect(decision.eventId).toBe("near");
    expect(decision.reasons.join(" ")).toContain("km from the cluster");
  });

  it("reads an apostrophe in a commune name", () => {
    const clusters = [cluster({ eventId: "near", provinceCode: "68", district: null, lat: 11.85, lon: 108.6 })];
    const decision = matchArticle(
      article({
        title: "Cháy rừng trong đêm ở D'Ran",
        description: "Đám cháy tại xã D'Ran, tỉnh Lâm Đồng",
      }),
      clusters,
      [{ name: "D'Ran", lat: 11.843, lon: 108.598 }],
    );
    expect(decision.accepted).toBe(true);
    expect(decision.reasons.join(" ")).toContain("D'Ran");
  });

  it("rejects a town more than 25 km from every cluster", () => {
    const clusters = [cluster({ eventId: "far", provinceCode: "14", district: null, lat: 20.7, lon: 104.9 })];
    const decision = matchArticle(article({ title: "Cháy rừng ở thị trấn Mường La, Sơn La" }), clusters, [
      { name: "Mường La", lat: 21.52, lon: 104.03 },
    ]);
    expect(decision.accepted).toBe(false);
    expect(decision.reasons.join(" ")).toContain("past 25 km");
  });

  it("treats cháy and rừng a few words apart as a forest fire", () => {
    const decision = matchArticle(
      article({ title: "Cháy 400 ha rừng tràm ở huyện Giang Thành, Kiên Giang" }),
      [cluster({ eventId: "kg", provinceCode: "91", district: null, lat: 10.39, lon: 104.77 })],
      [{ name: "Giang Thành", lat: 10.515, lon: 104.633 }],
    );
    expect(decision.accepted).toBe(true);
    expect(decision.reasons.join(" ")).toContain("Giang Thành");
  });

  it("keeps both places in huyện A và B", () => {
    const decision = matchArticle(
      article({ title: "500 người xuyên đêm chữa cháy rừng ở huyện Thanh Chương và Nam Đàn, Nghệ An" }),
      [cluster({ eventId: "na", provinceCode: "40", district: null, lat: 18.705, lon: 105.465 })],
      [{ name: "Nam Đàn", lat: 18.729, lon: 105.503 }],
    );
    expect(decision.accepted).toBe(true);
    expect(decision.reasons.join(" ")).toContain("Nam Đàn");
  });

  it("reads ở plus a known multi-word place", () => {
    const decision = matchArticle(
      article({ title: "Cháy rừng tràm ở Phú Quốc, khoảng 2ha rừng bị thiệt hại", description: "Xã Bãi Thơm, Kiên Giang." }),
      [cluster({ eventId: "pq", provinceCode: "91", district: null, lat: 10.413, lon: 103.995 })],
      [{ name: "Phú Quốc", lat: 10.216, lon: 103.959 }, { name: "Bai", lat: 15.2, lon: 108.8 }],
    );
    expect(decision.accepted).toBe(true);
    expect(decision.reasons.join(" ")).toContain("Phú Quốc");
  });

  it("ignores a headline that is not a forest fire", () => {
    const decision = matchArticle(article({ title: "Mưa lớn tại Sơn La" }), one);
    expect(decision.accepted).toBe(false);
    expect(decision.reasons).toEqual(["no fire keyword"]);
  });
});

describe("commune list", () => {
  const places = COMMUNES;

  function dated(eventId: string, provinceCode: string, lat: number, lon: number, day: string): MatchCluster {
    return cluster({
      eventId,
      provinceCode,
      district: null,
      lat,
      lon,
      start: `${day}T00:00:00.000Z`,
      end: `${day}T23:00:00.000Z`,
      members: [{ id: `det-${eventId}`, time: `${day}T06:00:00.000Z` }],
    });
  }

  it("matches xã X and X commune inside 25 km", () => {
    const ky = matchArticle(
      article({
        title: "Cháy rừng tràm ở xã Kỳ Văn, tỉnh Hà Tĩnh",
        publishedAt: "2026-06-20T08:00:00.000Z",
        description: "",
      }),
      [dated("ky", "42", 18.0876, 106.1109, "2026-06-20")],
      places,
    );
    expect(ky.accepted).toBe(true);
    expect(ky.reasons.join(" ")).toContain("Kỳ Văn");

    const loan = matchArticle(
      article({
        title: "Cháy rừng ở xã Ô Loan, Đắk Lắk",
        publishedAt: "2026-08-26T07:00:00.000Z",
      }),
      [dated("loan", "66", 13.3458, 109.1038, "2026-08-26")],
      places,
    );
    expect(loan.accepted).toBe(true);
    expect(loan.reasons.join(" ")).toContain("Ô Loan");

    const song = matchArticle(
      article({
        title: "Cháy rừng ở xã Sông Hinh, Đắk Lắk",
        publishedAt: "2026-08-26T07:00:00.000Z",
      }),
      [dated("song", "66", 12.712, 108.8807, "2026-08-25")],
      places,
    );
    expect(song.accepted).toBe(true);
    expect(song.reasons.join(" ")).toContain("Sông Hinh");

    const hai = matchArticle(
      article({
        title: "Cháy rừng ở xã Hải Lộc, Nghệ An",
        publishedAt: "2026-06-22T08:00:00.000Z",
      }),
      [dated("hai", "40", 18.853, 105.693, "2026-06-22")],
      places,
    );
    expect(hai.accepted).toBe(true);
    expect(hai.reasons.join(" ")).toContain("Hải Lộc");

    const english = matchArticle(
      article({
        title: "Forest fire at Thien Nhan commune, Nghe An",
        publishedAt: "2026-07-06T02:00:00.000Z",
      }),
      [dated("tn", "40", 18.6168, 105.5882, "2026-07-06")],
      places,
    );
    expect(english.accepted).toBe(true);
    expect(english.reasons.join(" ")).toContain("Thiên Nhẫn");
  });

  it("does not accept the Đà Nẵng warning-device article", () => {
    const decision = matchArticle(
      article({
        title: "Đà Nẵng điều chỉnh vị trí lắp đặt thiết bị giám sát",
        publishedAt: "2026-09-16T07:00:00.000Z",
        description:
          "Đà Nẵng điều chỉnh vị trí lắp đặt thiết bị giám sát ngập lụt ở rốn ngập Hòa Châu và địa điểm cảnh báo cháy rừng trên đỉnh Bàn Cờ, thuộc bán đảo Sơn Trà.",
      }),
      [dated("dn", "48", 16.12, 108.25, "2026-09-16")],
      places,
    );
    expect(decision.accepted).toBe(false);
  });
});

describe("article urls", () => {
  it("allows only http and https", () => {
    expect(isPublicArticleUrl("https://vnexpress.net/a")).toBe(true);
    expect(isPublicArticleUrl("http://tuoitre.vn/a")).toBe(true);
    expect(isPublicArticleUrl("javascript:alert(1)")).toBe(false);
    expect(isPublicArticleUrl("data:text/html,hi")).toBe(false);
    expect(isPublicArticleUrl("https://ok.example/a b")).toBe(false);
  });
});

describe("rss", () => {
  it("reads CDATA, a https link, and an RFC822 date", () => {
    const xml = `<?xml version="1.0"?><rss><channel><item>
      <title><![CDATA[Cháy rừng ở Sơn La]]></title>
      <link>https://vnexpress.net/chay-rung-son-la</link>
      <pubDate>Sat, 10 Oct 2026 10:00:00 +0700</pubDate>
      <description><![CDATA[Đám cháy tại huyện Mường La]]></description>
    </item></channel></rss>`;
    const articles = parseRss(xml, "VnExpress");
    expect(articles).toHaveLength(1);
    expect(articles[0]).toMatchObject({
      title: "Cháy rừng ở Sơn La",
      source: "VnExpress",
      url: "https://vnexpress.net/chay-rung-son-la",
      description: "Đám cháy tại huyện Mường La",
    });
    expect(articles[0]?.publishedAt).toBe("2026-10-10T03:00:00.000Z");
  });

  it("keeps an http link and drops javascript and data", () => {
    const xml = `<?xml version="1.0"?><rss><channel>
      <item><title>Cháy rừng http</title><link>http://tuoitre.vn/chay</link><pubDate>Sat, 10 Oct 2026 10:00:00 +0700</pubDate><description>x</description></item>
      <item><title>Cháy rừng js</title><link>javascript:alert(1)</link><pubDate>Sat, 10 Oct 2026 10:00:00 +0700</pubDate><description>x</description></item>
      <item><title>Cháy rừng data</title><link>data:text/html,hi</link><pubDate>Sat, 10 Oct 2026 10:00:00 +0700</pubDate><description>x</description></item>
    </channel></rss>`;
    const articles = parseRss(xml, "Tuổi Trẻ");
    expect(articles.map((item) => item.url)).toEqual(["http://tuoitre.vn/chay"]);
  });
});

describe("forest-fire crawl", () => {
  it("treats cháy thực bì as a forest fire and reads the admin unit", () => {
    expect(hasFireKeyword("Cháy thực bì tại xã Chiềng Công")).toBe(true);
    const admin = articleAdmin("Cháy thực bì tại xã Chiềng Công, huyện Mường La, tỉnh Sơn La");
    expect(admin.provinceCode).toBe("14");
    expect(admin.commune?.toLowerCase()).toContain("chiềng công");
    expect(admin.district?.toLowerCase()).toContain("mường la");
  });

  it("reads a site search page and skips a title without the keyword", () => {
    const html = `<h3><a href="https://dantri.com.vn/xa-hoi/chay-rung-muong-la-20261010120000000.htm">Cháy rừng ở xã Chiềng Công</a></h3>
      <h3><a href="https://dantri.com.vn/the-thao/bong-da-20261010120000000.htm">Bóng đá tối nay</a></h3>`;
    const articles = parseSearchHtml(html, "Dân trí", "https://dantri.com.vn/tim-kiem/cháy-rừng.htm");
    expect(articles).toHaveLength(1);
    expect(articles[0]?.url).toContain("chay-rung-muong-la");
    expect(articles[0]?.publishedAt.startsWith("2026-10-10")).toBe(true);
  });

  it("obeys a disallow and does not call a search engine", () => {
    const body = "User-agent: *\nAllow: /\nDisallow: /tim-kiem.htm\n";
    expect(robotsDecision(body, new URL("https://tuoitre.vn/rss/thoi-su.rss"), "FireTrace", 0).allow).toBe(true);
    expect(robotsDecision(body, new URL("https://tuoitre.vn/tim-kiem.htm?keywords=chay"), "FireTrace", 0).allow).toBe(false);
    expect(NEWS_FEEDS.some((feed) => /google|bing|tim-kiem\.htm/i.test(feed.url))).toBe(false);
    expect(NEWS_FEEDS.some((feed) => feed.source === "Dân trí" && feed.kind === "html")).toBe(true);
  });
});
