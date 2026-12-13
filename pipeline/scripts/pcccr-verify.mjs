// Historical imports are manual, separate from the Worker schedule. Fail closed on incomplete records.
import fs from "node:fs";
import {DatabaseSync} from "node:sqlite";
import {excelPoints,applyWgs} from "../src/pcccr-excel.ts";
import {values,upsert} from "../src/pcccr-archive.ts";
import {linkPoints} from "../src/pcccr.ts";
const root="../web/output/forest-audit/",base=root+"pcccr-weeks/";
const load=name=>JSON.parse(fs.readFileSync(root+name+".json","utf8").replace(/^\uFEFF/,""));
const weekly=[...new Map(fs.readFileSync(base+"runs.ndjson","utf8").trim().split("\n").map(l=>{const r=JSON.parse(l);return [r.from,r]})).values()].sort((a,b)=>a.from.localeCompare(b.from));
const csv=(file,rows)=>fs.writeFileSync(root+file,"\ufeff"+rows.map(row=>row.map(v=>'"'+String(v??"").replace(/^[+=@-]/,"'$&").replaceAll('"','""')+'"').join(",")).join("\r\n"));
const matrix=[["Từ ngày (VN)","Đến ngày (VN)","HTTP","Số điểm trong tệp","Kết quả","Lúc truy vấn UTC"]];
let last=null;const reports=[];
for(const w of weekly){
 if(last&&Date.parse(w.from)!==last+86400000)throw Error("Gap "+w.from);
 last=Date.parse(w.to);
 if(w.status===200){
  const rows=excelPoints(fs.readFileSync(base+w.file));
  if(rows.some(p=>p.time.slice(0,10)<w.from||p.time.slice(0,10)>w.to))throw Error("Outside requested window");
  reports.push(...rows);
  matrix.push([w.from,w.to,w.status,rows.length,"Đã đọc tọa độ WGS84",w.at]);
 }else matrix.push([w.from,w.to,w.status,null,w.status===204?"Nguồn không trả dữ liệu, chưa thể kết luận số điểm":"Cần kiểm tra lại",w.at]);
}
const daily=load('ft-daily-history')[0];
if(!daily.success||!daily.results.length)throw Error("FireTrace history unavailable");
matrix[0].push("FireTrace có mã tỉnh","Trong đó lớp phủ 10 hoặc 95","Ngày có quan sát FireTrace");
for(const row of matrix.slice(1)){
 const observed=daily.results.filter(d=>d.day>=row[0]&&d.day<=row[1]);
 row.push(observed.reduce((n,d)=>n+d.n,0),observed.reduce((n,d)=>n+d.forest,0),observed.length);
}
csv("pcccr-windows.csv",matrix);
console.log(weekly.length,weekly[0].from,weekly.at(-1).to,weekly.filter(w=>w.status===204).length,"empty",reports.length,"points");
const d=load("pc-d1-live")[0];
if(!d.success)throw Error("Bad D1 snapshot");
const rows=d.results.map(x=>{let [id,province,time,lat,lon,commune,d,lc,r,n,label,confidence,satellite]=JSON.parse(x.row);return {id,province,time,lat,lon,commune,lc,r,n,satellite}});
const byId=new Map(rows.map(r=>[r.id,r]));
const data=[...new Set(reports.map(r=>r.time.slice(0,10)))].map(day=>load("passes-"+day));
const points=data.flatMap(d=>d.points);
if(points.length!==reports.length||applyWgs(points,reports)!==points.length||new Set(points.map(p=>p.key)).size!==points.length)throw Error("Workbook ↔ map mismatch");
linkPoints(points,rows);
const latest=weekly.at(-1).at;
const sql=[fs.readFileSync("migrations/0029_pcccr.sql","utf8")];
for(const d of data){
 d.fetched=latest;
 fs.writeFileSync(base+"passes-"+d.day+".json",JSON.stringify(d));
 for(let i=0;i<d.points.length;i+=100){
  const payload=JSON.stringify(values(d.day,d.points.slice(i,i+100))).replaceAll("'","''");
  sql.push(upsert.replace("?","'"+payload+"'")+";");
 }
}
const db=new DatabaseSync(":memory:");
const run=sql.join("\n");db.exec(run);db.exec(run);
const summary=db.prepare("SELECT count(*) n,count(detection_id) matched,count(distinct detection_id) unique_matches,sum(wgs84) accurate FROM pcccr_observations").get();
if(summary.n!==reports.length||summary.unique_matches!==summary.matched||summary.accurate!==reports.length||db.prepare("SELECT changes() n").get().n!==0)throw Error("Invalid replay");
console.log(summary);
fs.writeFileSync(base+"archive.sql",run);
const header=["Mã PCCCR","Ngày giờ VN","Vệ tinh","Vĩ độ WGS84","Kinh độ WGS84","Mã tỉnh","Mã điểm FireTrace","Xã FireTrace","Kết quả đối chiếu","Nguồn"];
const output=points.map(p=>[p.key,p.time,p.satellite,p.lat,p.lon,p.province,p.match,byId.get(p.match)?.commune,p.match?"Đã khớp":"PCCCR bổ sung, chưa khớp FIRMS","https://v2.pcccr.vn/diem-chay"]);
csv("pcccr-reconciled.csv",[header,...output]);
csv("pcccr-extra.csv",[header,...output.filter(a=>!a[6])]);
