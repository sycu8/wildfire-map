import {it,expect} from "vitest";
import {testDb,seed,detection} from "./incidents-helpers.ts";
import {publicIncidents} from "../src/incidents/public-api.ts";

it("national eligibility has no reporter location, private case IDs, resolved or filtered points",async()=>{
  const {sqlite,db}=testDb();
  if(!sqlite.prepare("PRAGMA table_info(detections)").all().some(r=>r.name==="near_built_up"))
    sqlite.exec("ALTER TABLE detections ADD COLUMN near_built_up INTEGER");
  seed(sqlite);seed(sqlite,"case-b","52",0);
  detection(sqlite,"alpha","case-a");detection(sqlite,"beta","case-b");
  sqlite.prepare("UPDATE detections SET acq_datetime_utc=?,landcover_class=10").run(new Date(Date.now()-60000).toISOString());
  async function get(){const r=await publicIncidents(new Request("https://chayrung.vn/api/incidents/reportable"),db);
    expect(r.status).toBe(200);return (await r.json() as {items:unknown[]}).items;}
  expect(await get()).toEqual(expect.arrayContaining([{id:"alpha",incident:"case-a"},{id:"beta",incident:null}]));
  sqlite.exec("UPDATE incidents SET evidence_state='confirmed', fire_kind='forest' WHERE id='case-b'; UPDATE detections SET near_built_up=1 WHERE id='alpha'");
  expect(await get()).toEqual([]);
  sqlite.exec("UPDATE detections SET near_built_up=0; UPDATE incidents SET evidence_state='not_fire' WHERE id='case-a'");
  expect(await get()).toEqual([]);
});