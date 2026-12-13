import {describe,it,expect} from "vitest";
import {testDb,reviewer,seed} from "./incidents-helpers.ts";
import {extractLeads,paragraphs,parseVov,enqueue,trusted} from "../src/news/press.ts";
import {pressQueue,dismissPress} from "../src/incidents/press.ts";
import {createIncident} from "../src/incidents/create.ts";
import {publicIncidents} from "../src/incidents/public-api.ts";
import type {Actor} from "../src/ops/permissions.ts";

const source={title:"Cháy rừng ở nhiều địa phương",url:"https://vov.vn/xa-hoi/test.vov",source:"VOV",publishedAt:"2025-04-17T08:00:00.000Z",description:""};
const lead={...source,day:"2025-04-14",place:"Xã Chư Sê",province:"52",note:"Cần kiểm tra"};
const req={province_code:"52",reason:"Kiểm tra tài liệu",lead_id:"press-2025-04-14-52-chu-se",title:"Thử hồ sơ",request_id:"test-press",observed_from:"2025-04-14T02:00:00Z",observed_to:"2025-04-14T02:00:00Z",observation_ids:[],lat:14,lon:108};
function setup(){
 const d=testDb();
 d.sqlite.exec("ALTER TABLE detections ADD COLUMN commune_vi TEXT;");
 return d;
}
describe("Press review",()=>{
 it("extracts multiple places with separate dates from the article body, skipping statistics and warnings",()=>{
  const parts=paragraphs('<div class="article-content"><p>Cả nước đã xảy ra 129 vụ cháy rừng, theo số liệu công bố ngày 17/04.</p><p>Ngày 14/4, xảy ra cháy rừng tại xã Chư Sê, tỉnh Gia Lai.</p><p>Ngày 15/4, đám cháy rừng bùng phát tại xã Đạo Trù, huyện Tam Đảo, Vĩnh Phúc.</p><p>Ngày 16/4, cảnh báo nguy cơ cháy rừng tại xã An Lạc, Bắc Giang.</p></div>');
  expect(extractLeads(source,parts).map(x=>[x.province,x.day,x.place])).toEqual([["52","2025-04-14","xã Chư Sê"],["25","2025-04-15","xã Đạo Trù"]]);
  expect(extractLeads(source,["Ngày 15/4/2022 xảy ra cháy rừng tại xã Chư Sê, Gia Lai."])).toEqual([]);
 });
 it("restricts article domains and parses VOV publication dates",()=>{
  expect(trusted("https://vov.vn.bad.example/x")).toBe(false);
  expect(parseVov("<url><loc>https://vov.vn/xa-hoi/test.vov</loc><news:publication_date>2025-04-17T15:00:00+07:00</news:publication_date><news:title>Cháy rừng</news:title></url>")[0].publishedAt).toBe(source.publishedAt);
 });
 it("keeps a near-town candidate for review without making an incident or notification",async()=>{
  const {db,sqlite}=setup();
  sqlite.exec("INSERT INTO detections(id,satellite,instrument,acq_datetime_utc,lat,lon,lat_e4,lon_e4,confidence,daynight,source,ingested_at,province,commune_vi,landcover_class,near_built_up) VALUES('near','N','VIIRS','2025-04-14T07:00:00Z',14,108,140000,1080000,'h','D','test','2025-04-14','52','Xã Chư Sê',10,1)");
  await enqueue(db,lead);await enqueue(db,lead);
  const page=await (await pressQueue(db,reviewer,new URLSearchParams("province=52"))).json<{items:{near_built_up:number;sources:unknown[]}[];total:number}>();
  expect(page.total).toBe(1);expect(page.items[0].sources).toHaveLength(1);expect(page.items[0].near_built_up).toBe(1);
  for(const t of ["incidents","notification_outbox"])expect(sqlite.prepare("SELECT * FROM "+t).all()).toHaveLength(0);
 });
 it("requires scoped permissions, retains source and audit, supports cases without a satellite",async()=>{
  const {db,sqlite}=setup();await enqueue(db,lead);
  const admin:Actor={email:"a@example.test",memberships:[{...reviewer.memberships[0],role:"admin",province_code:"08"}]};
  await expect(pressQueue(db,reviewer,new URLSearchParams("province=08"))).rejects.toThrow("outside_scope");
  await expect(createIncident(db,admin,req)).rejects.toThrow("outside_scope");
  await expect(dismissPress(db,admin,req)).rejects.toThrow("outside_scope");
  const created=await createIncident(db,reviewer,req);
  expect(created.is_public).toBe(0);
  expect((await createIncident(db,reviewer,req)).id).toBe(created.id);
  await expect(createIncident(db,reviewer,{...req,request_id:"another"})).rejects.toThrow("not_pending");
  expect(sqlite.prepare("SELECT * FROM incident_evidence WHERE public=0").all()).toHaveLength(1);
  expect(sqlite.prepare("SELECT * FROM press_decisions").all()).toHaveLength(1);
 });
 it("counts only public confirmed forest incidents, excluding merged records",async()=>{
  const {db,sqlite}=testDb();seed(sqlite,"a");seed(sqlite,"b");seed(sqlite,"c","52",0);
  sqlite.exec("UPDATE incidents SET observed_from='2025-04-17T16:59:00Z',fire_kind='forest',evidence_state='confirmed'; INSERT INTO incident_links VALUES('a','b','merged_into','2025-04-17')");
  const res=await publicIncidents(new Request("https://chayrung.vn/api/incidents/statistics"),db);
  expect(await res.json()).toEqual({verified:1,verified_april:1,verified_2025:1});
 });
});
