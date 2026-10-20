import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { runNewsMatch } from "../src/jobs/news.ts";
import { fixturePath } from "./helpers.ts";

function asD1(db: DatabaseSync): D1Database {
  return {
    prepare(sql: string) {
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
    for (const name of ["0001_init.sql", "0002_landcover.sql", "0003_province.sql", "0009_filter_reason.sql", "0011_verified_fires.sql"]) {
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
    const result = await runNewsMatch({
      db: asD1(db),
      now: new Date("2026-10-11T00:00:00Z"),
      gapMs: 0,
      fetch: (input) => {
        const url = String(input);
        if (url.endsWith("/robots.txt")) return Promise.resolve(new Response("User-agent: *\nAllow: /\n", { status: 200 }));
        const body = url.includes("vnexpress.net/rss") ? rss : `<?xml version="1.0"?><rss><channel></channel></rss>`;
        return Promise.resolve(new Response(body, { status: 200 }));
      },
    });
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
});
