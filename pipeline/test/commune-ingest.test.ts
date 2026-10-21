import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { communeAt } from "../src/admin/commune-polygons.ts";
import { dropReason } from "../src/filter/public.ts";
import { D1FireStore } from "../src/store/d1.ts";
import { sqliteD1 } from "../src/migrate/sqlite-d1.ts";
import { detection, fixturePath } from "./helpers.ts";

const forest = {
  id: "forest",
  lat: 21.5,
  lon: 104.2,
  frp: 4,
  confidence: "n",
  satellite: "N",
  instrument: "VIIRS",
  acq_datetime_utc: "2026-10-13T00:00:00Z",
  province_code: "48",
  landcover_class: 10,
  type: 0,
};

describe("commune polygons", () => {
  it("names a xã, a phường, and an old thị xã without reading the database", () => {
    const xa = communeAt(18.8993, 105.5344);
    expect(xa).toMatchObject({ vi: "Xã Tân Châu", en: "Tân Châu Commune", kind: "xa", district: null });
    const ward = communeAt(16.07, 108.22);
    expect(ward).toMatchObject({ vi: "Phường Hải Châu", kind: "phuong" });
    const town = communeAt(22.3493, 103.8482);
    expect(town).toMatchObject({
      vi: "Phường Sa Pa",
      kind: "phuong",
      district: { vi: "Thị xã Sa Pa", kind: "thi_xa" },
    });
    expect(communeAt(16.2, 105.2)).toBeNull();
  });

  it("drops an urban unit only when the caller already has the admin kinds", () => {
    expect(dropReason(forest, new Set())).toBeNull();
    expect(dropReason({ ...forest, commune_kind: "phuong" }, new Set())).toBe("urban_unit");
    expect(dropReason({ ...forest, district_kind: "thi_tran" }, new Set())).toBe("urban_unit");
    expect(dropReason({ ...forest, commune_kind: "xa", district_kind: "huyen" }, new Set())).toBeNull();
    expect(dropReason({ ...forest, commune_kind: "phuong", news_verified: true }, new Set())).toBeNull();
    expect(dropReason({ ...forest, commune_kind: "phuong", landcover_class: 40 }, new Set())).toBe("cropland");
  });

  it("writes the commune and urban_unit on insert when the columns exist", async () => {
    const db = new DatabaseSync(":memory:");
    for (const name of ["0001_init.sql", "0002_landcover.sql", "0003_province.sql", "0009_filter_reason.sql", "0012_admin_units.sql"]) {
      db.exec(readFileSync(fixturePath(`migrations/${name}`), "utf8"));
    }
    const store = new D1FireStore(sqliteD1(db));
    await store.upsertDetections(
      [
        detection({ id: "ward", acq_datetime_utc: "2026-10-13T01:00:00Z", lat: 16.07, lon: 108.22, landcover_class: 10, province: "48" }),
        detection({ id: "xa", acq_datetime_utc: "2026-10-13T01:00:00Z", lat: 18.8993, lon: 105.5344, landcover_class: 10, province: "40" }),
        detection({ id: "field", acq_datetime_utc: "2026-10-13T01:05:00Z", lat: 16.07, lon: 108.22, landcover_class: 40, province: "48" }),
      ],
      "2026-10-13T02:00:00.000Z",
    );
    const rows = db.prepare("SELECT id, commune_vi, commune_kind, district_kind, filter_reason FROM detections ORDER BY id").all() as {
      id: string;
      commune_vi: string | null;
      commune_kind: string | null;
      district_kind: string | null;
      filter_reason: string | null;
    }[];
    expect(rows).toEqual([
      { id: "field", commune_vi: "Phường Hải Châu", commune_kind: "phuong", district_kind: null, filter_reason: "cropland" },
      { id: "ward", commune_vi: "Phường Hải Châu", commune_kind: "phuong", district_kind: null, filter_reason: "urban_unit" },
      { id: "xa", commune_vi: "Xã Tân Châu", commune_kind: "xa", district_kind: null, filter_reason: "near_built_up" },
    ]);
  });
});
