import {describe,it,expect} from "vitest";
import {testDb,seed,detection} from "./incidents-helpers.ts";
import {IncidentStore} from "../src/incidents/store.ts";
import {publicIncidents} from "../src/incidents/public-api.ts";
describe("case public contract",()=>{
  it("does not expose unpublished cases or internal evidence, notes and actors",async()=>{
    const {db,sqlite}=testDb();seed(sqlite);seed(sqlite,"private","52",0);
    sqlite.exec("INSERT INTO incident_evidence VALUES('secret','case-a','field','Private contact',NULL,NULL,'secret@example.test',0,'2026-12-01')");
    detection(sqlite,"a","case-a");
    const store=new IncidentStore(db),page=await store.list(new URLSearchParams());
    expect(page.items).toHaveLength(1);expect(page.items[0].observation_count).toBe(1);
    expect(await store.detail("private")).toBeNull();
    const detail=await store.detail("case-a");expect(detail?.evidence).toEqual([]);expect(JSON.stringify(detail)).not.toContain("secret");
    sqlite.exec("DELETE FROM fire_events");expect((await store.detail("case-a"))?.observation_count).toBe(1);
  });
  it("paginates equal timestamps without duplication and rejects invalid filters",async()=>{
    const {db,sqlite}=testDb();seed(sqlite,"a");seed(sqlite,"b");seed(sqlite,"c","48");
    const store=new IncidentStore(db),first=await store.list(new URLSearchParams("limit=1&province=52"));
    const second=await store.list(new URLSearchParams({limit:"1",province:"52",cursor:first.next_cursor!}));
    expect([first.items[0].id,second.items[0].id]).toEqual(["b","a"]);expect(second.next_cursor).toBeNull();
    expect((await publicIncidents(new Request("https://test/api/incidents?limit=10001"),db)).status).toBe(400);
  });
});
