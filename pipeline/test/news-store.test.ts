import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { runNewsMatch } from "../src/jobs/news.ts";
import { fixturePath } from "./helpers.ts";

function asD1(db: DatabaseSync, inspect?: (sql: string) => void): D1Database {
  return {
    prepare(sql: string) {
      inspect?.(sql);
      const exec = (args: unknown[]) => {
        const values: unknown[] = [];
        const rewritten = sql.replace(/\?(\d+)/g, (_match, index: string) => {
          values.push(args[Number(index) - 1]);
          return "?";
        });
        const statement = db.prepare(rewritten);
        if (/^\s*(select|pragma|with)\b/i.test(sql)) {
          return { results: statement.all(...(values as never[])) as Record<string, unknown>[] };
        }
        statement.run(...(values as never[]));
        return { results: [] };
      };
      return {
        bind(...args: unknown[]) {
          return { all: () => Promise.resolve(exec(args)), run: () => Promise.resolve(exec(args)) };
        },
        all: () => Promise.resolve(exec([])),
        run: () => Promise.resolve(exec([])),
      };
    },
  } as unknown as D1Database;
}

describe("news store", () => {
  it("stores an http article and skips javascript and data", async () => {
    const db = new DatabaseSync(":memory:");
    for (const name of ["0001_init.sql", "0002_landcover.sql", "0003_province.sql", "0009_filter_reason.sql", "0011_verified_fires.sql", "0035_news_event_window.sql"]) {
      db.exec(readFileSync(fixturePath(`migrations/${name}`), "utf8"));
    }
    db.prepare(
      `INSERT INTO detections (
        id, satellite, instrument, acq_datetime_utc, lat, lon, lat_e4, lon_e4, frp, confidence,
        daynight, source, type, province, landcover_class, filter_reason, ingested_at
      ) VALUES ('yes', 'N', 'VIIRS', '2026-10-10T02:00:00Z', 21.52, 104.03, 215200, 1040300, 8, 'n', 'D', 'VIIRS_SNPP_NRT', 0, '14', 10, NULL, '2026-10-10T03:00:00Z')`,
    ).run();
    db.prepare(
      `INSERT INTO fire_events (
        id, start, end, centroid_lat, centroid_lon, bbox_west, bbox_south, bbox_east, bbox_north,
        detection_count, max_frp, sum_frp, est_area_ha, province, cluster_eps_km, cluster_eps_hours, updated_at
      ) VALUES ('e1', '2026-10-10T00:00:00Z', '2026-10-10T06:00:00Z', 21.52, 104.03, 104, 21, 105, 22, 1, 8, 8, 1, '14', 1.5, 36, '2026-10-10T03:00:00Z')`,
    ).run();
    db.exec(`INSERT INTO event_detections (event_id, detection_id) VALUES ('e1', 'yes')`);
    db.prepare(
      `INSERT INTO event_detail (event_id, province, district, updated_at) VALUES ('e1', 'Sơn La', 'Huyện Mường La', '2026-10-10T03:00:00Z')`,
    ).run();
    const rss = `<?xml version="1.0"?><rss><channel>
      <item><title>Cháy rừng ở huyện Mường La, Sơn La</title><link>http://tuoitre.vn/chay-rung</link><pubDate>Sat, 10 Oct 2026 10:00:00 +0700</pubDate><description>Đám cháy</description></item>
      <item><title>Cháy rừng ở huyện Mường La, Sơn La</title><link>javascript:alert(1)</link><pubDate>Sat, 10 Oct 2026 10:00:00 +0700</pubDate><description>Đám cháy</description></item>
      <item><title>Cháy rừng ở huyện Mường La, Sơn La</title><link>data:text/html,hi</link><pubDate>Sat, 10 Oct 2026 10:00:00 +0700</pubDate><description>Đám cháy</description></item>
    </channel></rss>`;
    let clusterPlan: string[] = [];
    const result = await runNewsMatch({
      db: asD1(db, sql => {
        if (!sql.includes("FROM fire_events e")) return;
        clusterPlan = db.prepare("EXPLAIN QUERY PLAN " + sql).all().map(row => String(row.detail));
      }),
      now: new Date("2026-10-11T00:00:00Z"),
      gapMs: 0,
      fetch: (input) => {
        const url = String(input);
        if (url.endsWith("/robots.txt")) return Promise.resolve(new Response("User-agent: *\nAllow: /\n", { status: 200 }));
        const body = url.includes("vnexpress.net/rss") ? rss : `<?xml version="1.0"?><rss><channel></channel></rss>`;
        return Promise.resolve(new Response(body, { status: 200 }));
      },
    });
    expect(clusterPlan[0]).toMatch(/SEARCH e USING INDEX news_event_end/);
    expect(clusterPlan[1]).toMatch(/SEARCH ed .*event_id=/);
    expect(clusterPlan[2]).toMatch(/SEARCH d .*id=/);
    expect(result.stored).toBe(1);
    const urls = db.prepare("SELECT url FROM news_matches").all() as { url: string }[];
    expect(urls.map((row) => row.url)).toEqual(["http://tuoitre.vn/chay-rung"]);
  });

  it("stores a placed article with no detection as a ground-truth incident and dedups the url", async () => {
    const db = new DatabaseSync(":memory:");
    for (const name of ["0001_init.sql", "0011_verified_fires.sql", "0014_ground_truth_incidents.sql"]) {
      db.exec(readFileSync(fixturePath(`migrations/${name}`), "utf8"));
    }
    const rss = `<?xml version="1.0"?><rss><channel>
      <item><title>Cháy thực bì ở xã Chiềng Công, huyện Mường La, Sơn La</title><link>https://dantri.com.vn/xa-hoi/chay-thuc-bi.htm</link><pubDate>Sat, 10 Oct 2026 10:00:00 +0700</pubDate><description>Đám cháy</description></item>
      <item><title>Cháy thực bì ở xã Chiềng Công, huyện Mường La, Sơn La</title><link>https://dantri.com.vn/xa-hoi/chay-thuc-bi.htm</link><pubDate>Sat, 10 Oct 2026 10:00:00 +0700</pubDate><description>Đám cháy</description></item>
    </channel></rss>`;
    const result = await runNewsMatch({
      db: asD1(db),
      now: new Date("2026-10-11T00:00:00Z"),
      gapMs: 0,
      polite: false,
      sources: [{ source: "Dân trí", kind: "rss", url: "https://dantri.com.vn/rss/xa-hoi.rss" }],
      fetch: () => Promise.resolve(new Response(rss, { status: 200 })),
    });
    expect(result.stored).toBe(0);
    expect(result.incidents).toBe(1);
    expect(result.deduped).toBe(0);
    const again = await runNewsMatch({
      db: asD1(db),
      now: new Date("2026-10-11T00:00:00Z"),
      gapMs: 0,
      polite: false,
      sources: [{ source: "Dân trí", kind: "rss", url: "https://dantri.com.vn/rss/xa-hoi.rss" }],
      fetch: () => Promise.resolve(new Response(rss, { status: 200 })),
    });
    expect(again.incidents).toBe(0);
    expect(again.deduped).toBe(1);
    const rows = db.prepare("SELECT url, province_code, commune_vi FROM ground_truth_incidents").all() as {
      url: string;
      province_code: string;
      commune_vi: string;
    }[];
    expect(rows).toEqual([
      expect.objectContaining({ url: "https://dantri.com.vn/xa-hoi/chay-thuc-bi.htm", province_code: "14" }),
    ]);
    expect(rows[0]?.commune_vi.toLowerCase()).toContain("chiềng công");
  });

  it("does not store a roundup whose only xã sits in the related-link tail", async () => {
    const db = new DatabaseSync(":memory:");
    for (const name of ["0001_init.sql", "0011_verified_fires.sql", "0014_ground_truth_incidents.sql"]) {
      db.exec(readFileSync(fixturePath(`migrations/${name}`), "utf8"));
    }
    const lede =
      "Trong 9 tháng đầu năm 2026, số vụ cháy rừng giảm, song diện tích rừng bị ảnh hưởng do cháy rừng tăng mạnh so với cùng kỳ năm trước. Đây vẫn là vấn đề đáng quan tâm trong điều kiện nắng nóng kéo dài và thời tiết cực đoan.";
    const tail = " Đắk Lắk: Cháy 10ha rừng bạch đàn tại xã Ô Loan";
    const rss = `<?xml version="1.0"?><rss><channel>
      <item><title>Diện tích rừng bị ảnh hưởng do cháy tăng mạnh</title><link>https://nhandan.vn/dien-tich-rung.htm</link><pubDate>Wed, 15 Oct 2026 16:00:00 +0700</pubDate><description>${lede}${tail}</description></item>
    </channel></rss>`;
    const result = await runNewsMatch({
      db: asD1(db),
      now: new Date("2026-10-16T00:00:00Z"),
      gapMs: 0,
      polite: false,
      sources: [{ source: "Nhân Dân", kind: "rss", url: "https://nhandan.vn/rss/moi-truong.rss" }],
      fetch: () => Promise.resolve(new Response(rss, { status: 200 })),
    });
    expect(result.incidents).toBe(0);
    const rows = db.prepare("SELECT url FROM ground_truth_incidents").all() as { url: string }[];
    expect(rows).toEqual([]);
  });

  it("does not store a warning that names a xã only in the body", async () => {
    const db = new DatabaseSync(":memory:");
    for (const name of ["0001_init.sql", "0011_verified_fires.sql", "0014_ground_truth_incidents.sql"]) {
      db.exec(readFileSync(fixturePath(`migrations/${name}`), "utf8"));
    }
    const rss = `<?xml version="1.0"?><rss><channel>
      <item><title>WMO cảnh báo El Nino có thể mạnh chưa từng thấy</title><link>https://www.vietnamplus.vn/wmo-el-nino.htm</link><pubDate>Wed, 21 Oct 2026 19:00:00 +0700</pubDate><description>Nguy cơ cháy rừng tại xã Mường Phăng, tỉnh Điện Biên tăng cao.</description></item>
    </channel></rss>`;
    const result = await runNewsMatch({
      db: asD1(db),
      now: new Date("2026-10-21T19:00:00Z"),
      gapMs: 0,
      polite: false,
      sources: [{ source: "VietnamPlus", kind: "rss", url: "https://www.vietnamplus.vn/rss/thoi-su.rss" }],
      fetch: () => Promise.resolve(new Response(rss, { status: 200 })),
    });
    expect(result.matched).toBe(0);
    expect(result.stored).toBe(0);
    expect(result.incidents).toBe(0);
    const rows = db.prepare("SELECT url FROM ground_truth_incidents").all() as { url: string }[];
    expect(rows).toEqual([]);
  });

  it("stores a Gia Lai search hit once the page names the phường, and skips an Indonesia page", async () => {
    const db = new DatabaseSync(":memory:");
    for (const name of ["0001_init.sql", "0002_landcover.sql", "0003_province.sql", "0009_filter_reason.sql", "0011_verified_fires.sql"]) {
      db.exec(readFileSync(fixturePath(`migrations/${name}`), "utf8"));
    }
    db.prepare(
      `INSERT INTO detections (
        id, satellite, instrument, acq_datetime_utc, lat, lon, lat_e4, lon_e4, frp, confidence,
        daynight, source, type, province, landcover_class, filter_reason, ingested_at
      ) VALUES ('yes', 'N', 'VIIRS', '2026-08-27T04:00:00Z', 13.7246, 109.2183, 137246, 1092183, 8, 'n', 'D', 'VIIRS_SNPP_NRT', 0, '52', 10, NULL, '2026-08-27T05:00:00Z')`,
    ).run();
    db.prepare(
      `INSERT INTO fire_events (
        id, start, end, centroid_lat, centroid_lon, bbox_west, bbox_south, bbox_east, bbox_north,
        detection_count, max_frp, sum_frp, est_area_ha, province, cluster_eps_km, cluster_eps_hours, updated_at
      ) VALUES ('e1', '2026-08-27T00:00:00Z', '2026-08-27T12:00:00Z', 13.7246, 109.2183, 109.2, 13.7, 109.3, 13.8, 1, 8, 8, 1, '52', 1.5, 36, '2026-08-27T05:00:00Z')`,
    ).run();
    db.exec(`INSERT INTO event_detections (event_id, detection_id) VALUES ('e1', 'yes')`);
    const giaLai = "https://vtv.vn/giai-cuu-hai-nguoi-mac-ket-tren-dinh-nui-trong-vu-chay-rung-o-gia-lai-100260827234520124.htm";
    const indonesia = "https://vtv.vn/khoi-mu-chay-rung-bao-trum-indonesia-va-singapore-100261016202301568.htm";
    const search = `<article>
      <a href="${giaLai}" title="Giải cứu hai người mắc kẹt trên đỉnh núi trong vụ cháy rừng ở Gia Lai">x</a>
      <a href="${indonesia}" title="Khói mù cháy rừng bao trùm Indonesia và Singapore">x</a>
    </article>`;
    const result = await runNewsMatch({
      db: asD1(db),
      now: new Date("2026-08-28T00:00:00Z"),
      gapMs: 0,
      polite: false,
      sources: [{ source: "VTV", kind: "html", url: "https://vtv.vn/tim-kiem.htm?keywords=ch%C3%A1y%20r%E1%BB%ABng" }],
      fetch: (input) => {
        const url = String(input);
        if (url === giaLai) {
          const html = `<meta property="og:description" content="Lực lượng chức năng tỉnh Gia Lai đang khẩn trương chữa cháy rừng phòng hộ tại phường Quy Nhơn Nam, đồng thời giải cứu hai người dân mắc kẹt trên đỉnh núi.">`;
          return Promise.resolve(new Response(html, { status: 200 }));
        }
        if (url === indonesia) {
          const html = `<meta property="og:description" content="Khói từ các đám cháy rừng tại Indonesia và Singapore đã bao trùm nhiều thành phố và chưa được khống chế.">`;
          return Promise.resolve(new Response(html, { status: 200 }));
        }
        return Promise.resolve(new Response(search, { status: 200 }));
      },
    });
    expect(result.clusters).toBe(1);
    expect(result.stored).toBe(1);
    expect(result.incidents).toBe(0);
    const urls = db.prepare("SELECT url, province_code FROM news_matches").all() as { url: string; province_code: string }[];
    expect(urls).toEqual([{ url: giaLai, province_code: "52" }]);
  });
});
