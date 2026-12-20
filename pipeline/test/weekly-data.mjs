import {test} from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {period,collect,report,summarize} from "../src/weekly/report.mjs";
const now=Date.parse("2026-12-20T00:00Z"),range=period("2026-12-19",now);
const geo={type:"Polygon",coordinates:[[[107,13],[109,13],[109,15],[107,15],[107,13]]]};
test("completed ICT days, geographic scope, public filters and three forecast noons",async()=>{
  assert.equal(period("2026-12-20",now),null);
  assert.equal(period("2026-02-29",now),null);
  assert.equal(period("2026-12-19",now+5*3600000).noons[0],"2026-12-21");
  const s=new DatabaseSync(":memory:");
  s.exec(`CREATE TABLE detections(id,province,lat,lon,acq_datetime_utc,commune_vi,filter_reason);
    CREATE TABLE incidents(province_code,is_public,fire_kind,evidence_state,observed_from);
    CREATE TABLE fwi_daily(cell_id,kind,day,lat REAL,lon REAL,fwi,class);
    INSERT INTO detections VALUES(1,'52',14,108,'2026-12-12T16:59:59Z','Xã A',null),
      (2,'52',14,108,'2026-12-12T17:00:00Z','Xã A',''),
      (3,'01',14,108,'2026-12-14T14:00:00Z','Xã B',null),
      (4,'52',14,108,'2026-12-14T12:00:00Z','Xã C','hidden'),
      (5,'52',14,108,'2026-12-19T17:00:00Z','Xã D',null);
    INSERT INTO incidents VALUES('52',1,'forest','confirmed','2026-12-13T01:00:00Z'),
      ('52',0,'forest','confirmed','2026-12-13T01:00:00Z');`);
  for(const d of range.noons)s.prepare("INSERT INTO fwi_daily VALUES('a','forecast',?,14,108,18,'very_high')").run(d);
  const db={prepare:q=>({bind:(...args)=>({all:()=>({results:s.prepare(q).all(...args)})})}),batch:arr=>arr.map(x=>x.all())};
  const data=await collect(db,"52",range);
  assert.equal(data.prior[6],1);
  assert.equal(data.points.length,1);
  assert.equal(data.cases,1);
  assert.equal(data.forecast.length,3);
  assert.deepEqual(data.current,[1,0,0,0,0,0,0]);
  const pdf=Buffer.from(report("Gia Lai",geo,data)).toString("latin1");
  assert.match(pdf,/\/Count 2 /);
  const offset=Number(pdf.match(/startxref\n(\d+)/)[1]);
  assert.equal(pdf.slice(offset,offset+4),"xref");
  s.close();
});
test("large locality tables paginate, including a partial last page",()=>{
  const points=Array.from({length:42},(_,i)=>({day:range.dates[7],lat:14,lon:108,name:"Xã "+i}));
  const data=summarize(range,Array(7).fill(0),points,0);
  assert.match(Buffer.from(report("Gia Lai",geo,data)).toString("latin1"),/\/Count 4 /);
});
