import { describe, expect, it } from "vitest";
import { matchArticle, type MatchCluster, type NewsArticle } from "../src/news/match.ts";
import { parseRss } from "../src/news/rss.ts";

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

  it("ignores a headline that is not a forest fire", () => {
    const decision = matchArticle(article({ title: "Mưa lớn tại Sơn La" }), one);
    expect(decision.accepted).toBe(false);
    expect(decision.reasons).toEqual(["no fire keyword"]);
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
});
