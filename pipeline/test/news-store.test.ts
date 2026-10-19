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
    let calls = 0;
    const result = await runNewsMatch({
      db: asD1(db),
      now: new Date("2026-10-11T00:00:00Z"),
      fetch: () => {
        calls += 1;
        const body = calls === 1 ? rss : `<?xml version="1.0"?><rss><channel></channel></rss>`;
        return Promise.resolve(new Response(body, { status: 200 }));
      },
    });
    expect(result.stored).toBe(1);
    const urls = db.prepare("SELECT url FROM news_matches").all() as { url: string }[];
    expect(urls.map((row) => row.url)).toEqual(["http://tuoitre.vn/chay-rung"]);
  });
});
