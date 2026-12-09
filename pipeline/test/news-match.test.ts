import { describe, expect, it } from "vitest";
import { COMMUNES } from "../src/news/communes.ts";
import { NEWS_FEEDS } from "../src/news/feeds.ts";
import { NEWS_MATCH_THRESHOLD } from "../src/config.ts";
import { articleAdmin, articleLede, hasFireKeyword, matchArticle, type MatchCluster, type NewsArticle } from "../src/news/match.ts";
import { robotsDecision } from "../src/news/robots.ts";
import { decodeHtml, parseRss } from "../src/news/rss.ts";
import { descriptionFromHtml, parseSearchHtml } from "../src/news/search.ts";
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

  it("rejects flood headlines even when related RSS text mentions a fire", () => {
    const decision = matchArticle(article({
      title: "Mưa lớn gây sạt lở đường, ngập lụt ở huyện Mường La, Sơn La",
      description: "Cháy rừng tại huyện Mường La; lực lượng đang khống chế đám cháy.",
    }), one);
    expect(decision.accepted).toBe(false);
  });

  it("ignores a headline that is not a forest fire", () => {
    const decision = matchArticle(article({ title: "Mưa lớn tại Sơn La" }), one);
    expect(decision.accepted).toBe(false);
    expect(decision.reasons).toEqual(["no fire keyword"]);
  });

  it("does not treat diễn biến, ha nằm, or a xã name as the province", () => {
    expect(NEWS_MATCH_THRESHOLD).toBe(0.75);
    const dien = matchArticle(
      article({
        title: "WMO cảnh báo El Nino",
        description: "Thời tiết trên cả nước diễn biến bất thường và làm gia tăng nguy cơ cháy rừng.",
      }),
      [cluster({ eventId: "db", provinceCode: "11", district: "Thành phố Điện Biên Phủ", lat: 21.39, lon: 103.02 })],
    );
    expect(dien.accepted).toBe(false);
    expect(dien.provinceCode).toBeNull();
    const hectares = matchArticle(article({ title: "Cháy rừng lan rộng, 160 ha nằm ngoài khu dân cư" }), one);
    expect(hectares.provinceCode).toBeNull();
    const named = matchArticle(article({ title: "Cháy rừng lan rộng, 160 ha nằm ngoài khu dân cư tại Sơn La" }), one);
    expect(named.provinceCode).toBe("14");
    const stolen = articleAdmin("Cháy rừng tại xã Ô Loan, tỉnh Đắk Lắk. Diễn biến đám cháy phức tạp.");
    expect(stolen.provinceCode).toBe("66");
  });

  it("does not link a warning that names Điện Biên Phủ outside the headline", () => {
    const place = [{ name: "Điện Biên Phủ", lat: 21.392, lon: 103.016 }];
    const fires = [
      cluster({
        eventId: "db",
        provinceCode: "11",
        district: "Thành phố Điện Biên Phủ",
        lat: 21.39,
        lon: 103.02,
        start: "2026-10-21T00:00:00.000Z",
        end: "2026-10-21T18:00:00.000Z",
        members: [{ id: "det-db", time: "2026-10-21T06:00:00.000Z" }],
      }),
    ];
    const warning = matchArticle(
      article({
        title: "WMO cảnh báo El Nino có thể mạnh chưa từng thấy",
        description: "Nguy cơ cháy rừng tại Điện Biên Phủ tăng cao trong những ngày tới. Thời tiết trên cả nước diễn biến bất thường.",
        publishedAt: "2026-10-21T12:00:00.000Z",
      }),
      fires,
      place,
    );
    expect(warning.accepted).toBe(false);
    expect(warning.score).toBeGreaterThanOrEqual(NEWS_MATCH_THRESHOLD);
    expect(warning.reasons.join(" ")).toContain("warning article");
    const named = matchArticle(
      article({
        title: "Nguy cơ cháy rừng tại Điện Biên Phủ",
        description: "Cảnh báo cấp 5 trong những ngày tới.",
        publishedAt: "2026-10-21T12:00:00.000Z",
      }),
      fires,
      place,
    );
    expect(named.accepted).toBe(true);
    expect(named.placeName).toContain("dien bien phu");
    const incident = matchArticle(
      article({
        title: "Cháy rừng tại Điện Biên Phủ",
        description: "Lực lượng đang khống chế đám cháy.",
        publishedAt: "2026-10-21T12:00:00.000Z",
      }),
      fires,
      place,
    );
    expect(incident.accepted).toBe(true);
    expect(incident.provinceCode).toBe("11");
  });

  it("links xã Ô Loan to Đắk Lắk when the copy also says diễn biến", () => {
    const decision = matchArticle(
      article({
        title: "Đắk Lắk: Cháy 10ha rừng bạch đàn tại xã Ô Loan",
        description: "Đám cháy tại thôn Phú Tân 2, xã Ô Loan, Đắk Lắk. Diễn biến đám cháy phức tạp.",
        publishedAt: "2026-08-26T12:00:00.000Z",
      }),
      [
        cluster({
          eventId: "ol",
          provinceCode: "66",
          district: null,
          lat: 13.2547,
          lon: 109.2692,
          start: "2026-08-26T00:00:00.000Z",
          end: "2026-08-26T18:00:00.000Z",
          members: [{ id: "det-ol", time: "2026-08-26T06:00:00.000Z" }],
        }),
      ],
      COMMUNES,
    );
    expect(decision.accepted).toBe(true);
    expect(decision.provinceCode).toBe("66");
    expect(decision.score).toBeGreaterThanOrEqual(0.75);
  });

  it("keeps a province-only Đắk Lắk article under 0.75", () => {
    const decision = matchArticle(
      article({
        title: "Liên tiếp xảy ra cháy rừng tại Đắk Lắk",
        description: "Tại khu vực phía Đông tỉnh Đắk Lắk, chỉ trong 3 ngày qua đã xảy ra 3 vụ cháy, với tổng diện tích gần 67 ha.",
        publishedAt: "2026-08-27T00:00:00.000Z",
      }),
      [
        cluster({
          eventId: "dl",
          provinceCode: "66",
          district: null,
          lat: 12.7,
          lon: 108.05,
          start: "2026-08-27T00:00:00.000Z",
          end: "2026-08-27T12:00:00.000Z",
          members: [{ id: "det-dl", time: "2026-08-27T04:00:00.000Z" }],
        }),
      ],
      COMMUNES,
    );
    expect(decision.accepted).toBe(false);
    expect(decision.score).toBeLessThan(0.75);
    expect(decision.reasons.join(" ")).toContain("no named place");
  });

  it("reads Quảng Trị instead of the xã Quảng Ninh inside the same headline", () => {
    const decision = matchArticle(
      article({
        title: "Quảng Trị: Cháy rừng tại giáp ranh hai xã Quảng Ninh và Ninh Châu",
        publishedAt: "2026-05-25T12:00:00.000Z",
      }),
      [
        cluster({
          eventId: "qt",
          provinceCode: "44",
          district: null,
          lat: 17.3538,
          lon: 106.7182,
          start: "2026-05-25T00:00:00.000Z",
          end: "2026-05-25T18:00:00.000Z",
          members: [{ id: "det-qt", time: "2026-05-25T08:00:00.000Z" }],
        }),
        cluster({
          eventId: "qn",
          provinceCode: "22",
          district: null,
          lat: 21.0,
          lon: 107.0,
          start: "2026-05-25T00:00:00.000Z",
          end: "2026-05-25T18:00:00.000Z",
          members: [{ id: "det-qn", time: "2026-05-25T08:00:00.000Z" }],
        }),
      ],
      COMMUNES,
    );
    expect(decision.accepted).toBe(true);
    expect(decision.provinceCode).toBe("44");
    expect(decision.eventId).toBe("qt");
  });

  it("does not link a stats roundup whose xã is only in the related-title tail", () => {
    const lede =
      "Trong 9 tháng đầu năm 2026, số vụ cháy rừng giảm, song diện tích rừng bị ảnh hưởng do cháy rừng tăng mạnh so với cùng kỳ năm trước. Đây vẫn là vấn đề đáng quan tâm trong điều kiện nắng nóng kéo dài và thời tiết cực đoan.";
    const description = `${lede} Đắk Lắk: Cháy 10ha rừng bạch đàn tại xã Ô Loan`;
    expect(articleLede(description)).not.toContain("Ô Loan");
    const decision = matchArticle(
      article({
        title: "Diện tích rừng bị ảnh hưởng do cháy tăng mạnh",
        description,
        publishedAt: "2026-10-15T09:00:00.000Z",
      }),
      [
        cluster({
          eventId: "ol",
          provinceCode: "66",
          district: null,
          lat: 13.2547,
          lon: 109.2692,
          start: "2026-10-15T00:00:00.000Z",
          end: "2026-10-15T12:00:00.000Z",
          members: [{ id: "det-ol", time: "2026-10-15T06:00:00.000Z" }],
        }),
      ],
      COMMUNES,
    );
    expect(decision.accepted).toBe(false);
    expect(decision.score).toBeLessThan(0.75);
  });

  it("rejects chảy đổi, chạy đôi, and cháy đối diện, and still reads cháy đồi", () => {
    expect(hasFireKeyword("Dòng chảy đổi mới tại diễn đàn sáng tạo")).toBe(false);
    expect(hasFireKeyword("Hai đoàn tàu chạy đôi trên cùng một tuyến")).toBe(false);
    expect(hasFireKeyword("Đám cháy đối diện nhà dân đã được dập tắt")).toBe(false);
    expect(hasFireKeyword("Cháy đồi ở huyện Hòa Vang")).toBe(true);
    expect(hasFireKeyword("Cháy 400 ha rừng tràm")).toBe(true);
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

  it("decodes named entities Thanh Niên leaves in the title", () => {
    expect(decodeHtml("Ch&aacute;y r&#7915;ng")).toBe("Cháy rừng");
    expect(decodeHtml("t&igrave;m th&ecirc;m")).toBe("tìm thêm");
    expect(decodeHtml("&amp;igrave;")).toBe("ì");
    const xml = `<?xml version="1.0"?><rss><channel><item>
      <title>Ch&aacute;y r&#7915;ng ở Sơn La</title>
      <link>https://thanhnien.vn/chay-rung</link>
      <pubDate>Sat, 10 Oct 2026 10:00:00 +0700</pubDate>
      <description>t&igrave;m th&ecirc;m</description>
    </item></channel></rss>`;
    const articles = parseRss(xml, "Thanh Niên");
    expect(articles[0]?.title).toBe("Cháy rừng ở Sơn La");
    expect(articles[0]?.description).toBe("tìm thêm");
    expect(hasFireKeyword(articles[0]?.title ?? "")).toBe(true);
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
    expect(NEWS_FEEDS.some((feed) => /google|bing/i.test(feed.url))).toBe(false);
    expect(NEWS_FEEDS.some((feed) => /tuoitre\.vn|thanhnien\.vn|nhandan\.vn/i.test(feed.url) && /tim-kiem|search/i.test(feed.url))).toBe(false);
    expect(NEWS_FEEDS.filter((feed) => feed.source === "VTV" && feed.kind === "html").map((feed) => feed.url)).toEqual([
      "https://vtv.vn/tim-kiem.htm?keywords=ch%C3%A1y%20r%E1%BB%ABng",
      "https://vtv.vn/tim-kiem.htm?keywords=ch%C3%A1y%20th%E1%BB%B1c%20b%C3%AC",
      "https://vtv.vn/tim-kiem.htm?keywords=ch%C3%A1y%20%C4%91%E1%BB%93i",
    ]);
    expect(NEWS_FEEDS.some((feed) => feed.source === "Dân trí" && feed.kind === "html")).toBe(true);
  });

  it("reads a VTV search anchor and drops an id that is not a calendar day", () => {
    const html = `<article>
      <a href="/giai-cuu-hai-nguoi-mac-ket-tren-dinh-nui-trong-vu-chay-rung-o-gia-lai-100260827234520124.htm" title="Giải cứu hai người mắc kẹt trên đỉnh núi trong vụ cháy rừng ở Gia Lai">x</a>
      <a href="/khong-phai-ngay-100265201999.htm" title="Cháy rừng không có ngày">x</a>
    </article>`;
    const articles = parseSearchHtml(html, "VTV", "https://vtv.vn/tim-kiem.htm?keywords=cháy%20rừng");
    expect(articles).toHaveLength(1);
    expect(articles[0]?.publishedAt).toBe("2026-08-27T00:00:00.000Z");
    expect(articles[0]?.url).toContain("100260827234520124");
    expect(articles[0]?.description).toBe("");
  });

  it("reads og:description and ignores a short tag", () => {
    const html = `<meta property="og:description" content="Lực lượng chức năng tỉnh Gia Lai đang khẩn trương chữa cháy rừng phòng hộ tại phường Quy Nhơn Nam.">
      <meta name="description" content="too short">`;
    expect(descriptionFromHtml(html)).toContain("phường Quy Nhơn Nam");
    expect(descriptionFromHtml(`<meta name="description" content="too short">`)).toBe("");
  });
});
