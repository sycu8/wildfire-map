import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it, vi } from "vitest";
import { addDays, stepCell } from "../src/fwi/series.ts";
import { runFwiForecast } from "../src/jobs/fwi.ts";
import { sqliteD1 } from "../src/migrate/sqlite-d1.ts";
import { D1FireStore } from "../src/store/d1.ts";
import { MemoryFireStore, MemoryObjectStore } from "../src/store/memory.ts";
import { noonGridFile } from "../src/weather/opendata.ts";
import { fixturePath } from "./helpers.ts";

const cell = { id: "c16.00_108.00", lat: 16, lon: 108 };
const noon = (date: string, rain = 0) => ({ cell_id: cell.id, lat: cell.lat, lon: cell.lon, date, temp_c: 32, rh_pct: 45, wind_kmh: 12, precip_mm: rain });
async function inputs(objects: MemoryObjectStore, start: string, rain = 0) {
  for (let i = 0; i < 7; i++) {
    const day = addDays(start, i);
    await objects.putJson(`weather/noon/${day}.json`, noonGridFile(day, "ecmwf_ifs", [noon(day, rain)]));
  }
}
const run = (store: MemoryFireStore, objects: MemoryObjectStore, date = "2026-10-18") => runFwiForecast({
  store, objects, cells: [cell], now: new Date(`${date}T01:00:00Z`),
});

describe("forecast refresh and recovery", () => {
  it("recomputes overlapping days after weather changes, including the next issue", async () => {
    const store = new MemoryFireStore(), objects = new MemoryObjectStore();
    const seed = stepCell(null, [noon("2026-10-17")], "era5");
    await store.saveFwi(seed.rows, [seed.state], "2026-10-17T12:00:00Z");
    await inputs(objects, "2026-10-18");
    expect((await run(store, objects)).days).toBe(7);
    const dry = store.fwiDaily.get(`${cell.id}|2026-10-18|forecast`)!.fwi;
    await inputs(objects, "2026-10-18", 20);
    expect((await run(store, objects)).days).toBe(7);
    expect(store.fwiDaily.get(`${cell.id}|2026-10-18|forecast`)!.fwi).toBeLessThan(dry);
    expect(store.fwiState.get(cell.id)?.day).toBe("2026-10-17");
    await inputs(objects, "2026-10-19", 5);
    expect((await run(store, objects, "2026-10-19")).days).toBe(7);
    expect(store.fwiState.get(cell.id)?.day).toBe("2026-10-18");
    expect(objects.objects.has("fwi/forecast/2026-10-19/2026-10-19.json")).toBe(true);
  });
  it("repairs failed object publication on retry and preserves source weather", async () => {
    const store = new MemoryFireStore(), objects = new MemoryObjectStore();
    await inputs(objects, "2026-10-18");
    const weather = objects.objects.get("weather/noon/2026-10-18.json");
    const put = objects.putJson.bind(objects);
    let failed = false;
    const spy = vi.spyOn(objects, "putJson").mockImplementation(async (key, value) => {
      if (!failed && key.startsWith("fwi/")) { failed = true; throw new Error("R2 unavailable"); }
      await put(key, value);
    });
    await expect(run(store, objects)).rejects.toThrow("R2 unavailable");
    expect(store.fwiDaily.size).toBe(7);
    expect((await run(store, objects)).days).toBe(7);
    expect(objects.objects.has("fwi/forecast/2026-10-18/2026-10-24.json")).toBe(true);
    expect(objects.objects.get("weather/noon/2026-10-18.json")).toBe(weather);
    spy.mockRestore();
  });
  it("does not silently remove the startup warning on the next day", async () => {
    const store = new MemoryFireStore(), objects = new MemoryObjectStore();
    await inputs(objects, "2026-10-18"); await run(store, objects);
    await inputs(objects, "2026-10-19");
    expect((await run(store, objects, "2026-10-19")).spin_up_cells).toBe(1);
  });
  it("rejects a grid stored under the wrong day before changing the database", async () => {
    const store = new MemoryFireStore(), objects = new MemoryObjectStore();
    await objects.putJson("weather/noon/2026-10-18.json", noonGridFile("2026-10-19", "ecmwf_ifs", [noon("2026-10-19")]));
    await expect(run(store, objects)).rejects.toThrow("invalid weather grid");
    expect(store.fwiDaily.size).toBe(0);
  });
  it("restarts with a spin-up warning after missing weeks without inventing history",async()=>{
    const store=new MemoryFireStore(), objects=new MemoryObjectStore();
    const previous=stepCell(null,[noon("2026-08-01")],"era5");
    await store.saveFwi(previous.rows,[previous.state],"2026-08-01T12:00:00Z");
    await inputs(objects,"2026-10-18");
    expect(await run(store,objects)).toMatchObject({spin_up_cells:1,days:7,skipped_gap:0});
    expect(store.fwiDaily.size).toBe(8);
    expect(await objects.getJson("fwi/grids/2026-10-18.json")).toMatchObject({spin_up:true});
  });
  it("marks a run with no computable cells as skipped", async () => {
    const store = new MemoryFireStore(), objects = new MemoryObjectStore();
    await objects.putJson("weather/noon/2026-10-18.json", noonGridFile("2026-10-18", "ecmwf_ifs", []));
    expect(await run(store, objects)).toMatchObject({ skipped: true, reason: "no_usable_weather", days: 0 });
  });
});

describe("D1 forecast seed selection", () => {
  it("ignores legacy future checkpoints and prefers same-day ERA5 to forecast", async () => {
    const db = new DatabaseSync(":memory:");
    try {
      db.exec(readFileSync(fixturePath("migrations/0001_init.sql"), "utf8"));
      const store = new D1FireStore(sqliteD1(db));
      const history = stepCell(null, [noon("2026-10-17")], "era5");
      const forecast = stepCell(null, [noon("2026-10-17", 30)], "forecast");
      const future = { ...forecast.state, day: "2026-10-24" };
      await store.saveFwi([...history.rows, ...forecast.rows], [future], "2026-10-18T00:00:00Z");
      const seeds = await store.getFwiStates("2026-10-18");
      expect(seeds).toHaveLength(1);
      expect(seeds[0]).toMatchObject({ day: "2026-10-17", ffmc: history.state.ffmc });
      expect((await store.getFwiStates())[0].day).toBe("2026-10-24");
      expect(await store.getFwiStates("2026-10-17")).toEqual([]);
      db.exec("DELETE FROM fwi_daily WHERE kind = 'era5'");
      await store.saveFwi([], [history.state], "2026-10-18T00:00:00Z");
      expect((await store.getFwiStates("2026-10-18"))[0].ffmc).toBe(forecast.state.ffmc);
    } finally { db.close(); }
  });
});
