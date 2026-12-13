// Read-only snapshots → dry-run on SQLite → review → explicitly import via Wrangler.
import fs from "node:fs";
import {DatabaseSync} from "node:sqlite";
import {extractLeads,paragraphs,plain,localDay,leadId} from "../src/news/press.ts";
import {storyDate} from "../src/news/bulletin.ts";
import {fold} from "../src/news/match.ts";
import {provinceCodeAt} from "../src/admin/provinces.ts";
import {bundledProvinceIndex} from "../src/boundaries/bundled.ts";
import {COMMUNES} from "../src/news/communes.ts";
import {haversineKm} from "../src/cluster/geo.ts";
const root="../web/output/forest-audit/", read=f=>fs.readFileSync(f,"utf8").replace(/^\uFEFF/,""),json=f=>JSON.parse(read(f));
const groups=new Map(), years={}, buckets=new Map();
const normalize=s=>fold((s||"").replace(/^(xã|phường|thị trấn|đặc khu)\s+/iu,""));
const db=new DatabaseSync(":memory:");
db.exec("CREATE TABLE detections(id TEXT PRIMARY KEY); CREATE TABLE incidents(id TEXT PRIMARY KEY);"+read("migrations/0028_press_review.sql"));
const insert=db.prepare("INSERT INTO detections VALUES(?)");
db.exec("BEGIN");
for(let y=2021;y<=Number(localDay(new Date().toISOString()).slice(0,4));y++){
 const stats=years[y]={observations:0,forest:0,near:0,leads:0,candidates:0};
 for(let m=1;m<=12;m+=y>=2026?1:4){
  const file=root+"d-"+y+"-"+m+".json";
  if(!fs.existsSync(file)&&m>Number(localDay(new Date().toISOString()).slice(5,7))&&y===new Date().getUTCFullYear())continue;
  const chunks=json(file);
  if(!chunks[0]?.success)throw Error(file);
  for(const {row} of chunks[0].results){
   const [id,code,t,lat,lon,commune,district,lc,reason,near,label]=JSON.parse(row);
   insert.run(id);stats.observations++;
   const day=localDay(t),key=code+day;
   if(!buckets.has(key))buckets.set(key,[]);
   const forest=[10,95].includes(lc);
   if(forest){stats.forest++;if(near)stats.near++;}
   buckets.get(key).push({id,lat,lon,commune,district,forest,near,reason,label,day});
  }
 }
}
db.exec("COMMIT");
const remote=json(root+"counts.json")[0].results;
if(remote.length!==Object.keys(years).length||remote.some(({year,n})=>years[year]?.observations!==n))throw Error("Incomplete snapshot. Refresh before import.");
const seeds=json("data/ground-truth/press-reviewed.json");
function add(l,curated=false){
 const id=leadId(l);
 if(!years[+l.day.slice(0,4)]||l.day>localDay(new Date().toISOString())||!l.url.startsWith("https://"))return;
 let item=groups.get(id);
 if(!item){item={...l,id,links:new Map(),curated};groups.set(id,item)}
 if(l.lat!=null)Object.assign(item,{lat:l.lat,lon:l.lon});
 item.links.set(l.url,l.title.slice(0,300));
}
for(const l of seeds)add(l,true);
for(const f of json("data/ground-truth/fires-v1.json").fires){
 if(f.id.endsWith("son-dong"))continue; // split by commune using the government source
 for(const s of f.sources)if(s.evidence==="fetched")add({day:f.fire_date,province:f.province_code,place:f.commune||f.coord_name,note:"Đối chiếu vị trí theo địa danh cũ. Tâm địa danh không phải vị trí cháy.",url:s.url,title:s.title,lat:f.lat,lon:f.lon},true);
}
let pages=0,urls=new Set(),maps=0;
const candidates=[];
for(const file of fs.readdirSync(root).filter(n=>n.endsWith("vn.json"))){
 const state=json(root+file);
 for(const l of Object.values(state.lists)){for(const u of l.links)urls.add(u);maps++}
 for(const [url,f] of Object.entries(state.pages)){
   const html=read(root+f);pages++;
   const title=plain(html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1]||"");
   const publishedAt=storyDate(html)||url.match(/20\d\d\/\d\d\/\d\d/)?.[0]?.replaceAll("/","-");
   if(!title||!publishedAt||!/(cháy|lửa|thiêu)/iu.test(title)||!/rừng|đồi thông/iu.test(title))continue;
   const parts=paragraphs(html);
   for(const l of extractLeads({title,publishedAt,url},parts))candidates.push(l);
 }
}
const rejected=new Set(json("data/ground-truth/press-exclusions.json"));
// Group consecutive updates of the same place into one review lead, never an automatic incident merge.
const aliases=new Map([
  ["press-2024-04-26-08-lao-chai","press-2024-04-26-08-phuong-tien-lao-chai-xin-chai"],
  ["press-2023-06-05-01-hien-ninh","press-2023-06-05-01-hien-ninh-nam-son"],
  ["press-2025-04-16-25-ba-sao","press-2025-04-16-25-chi-ne-ba-sao"],
  ["press-2026-06-22-40-van-an","press-2026-06-21-40-thien-nhan"],
  ["press-2024-04-26-08-phuong-tien","press-2024-04-26-08-phuong-tien-lao-chai-xin-chai"],
  ["press-2023-07-12-40-tan-thuong-loc","press-2023-07-12-40-thuong-tan-loc"],
  ["press-2025-04-16-37-ba-sao","press-2025-04-16-25-chi-ne-ba-sao"],
  ["press-2025-04-16-37-kim-bang","press-2025-04-16-25-chi-ne-ba-sao"]
]);
for(const l of candidates.sort((a,b)=>a.day.localeCompare(b.day))){
 if(rejected.has(leadId(l))||rejected.has(l.url))continue;
 const prev=groups.get(aliases.get(leadId(l)))??[...groups.values()].find(g=>g.province===l.province&&normalize(g.place)===normalize(l.place)&&Math.abs(Date.parse(g.day)-Date.parse(l.day))<=3*86400000);
 if(prev){
   prev.links.set(l.url,l.title.slice(0,300));
   if(prev.day!==l.day&&!prev.note.includes("khác ngày"))prev.note+=" Có bản tin khác ngày, kiểm tra khả năng cháy lại hoặc nhiều vụ.";
 }else add(l);
}
const esc=x=>x==null?"NULL":"'"+String(x).replaceAll("'","''")+"'";
const sql=[],report=[],linked=new Set();
const centersByName=new Map();
for(const center of COMMUNES){
 const name=normalize(center.name);
 if(!centersByName.has(name))centersByName.set(name,[]);
 centersByName.get(name).push(center);
}
for(const g of groups.values()){
 const pts=[];
 const name=normalize(g.place);
 const centers=(centersByName.get(name)??[]).filter(c=>provinceCodeAt(bundledProvinceIndex,c.lon,c.lat)===g.province);
 const anchor=g.lat!=null?g:centers.length===1?centers[0]:null;
 for(let delta=-1;delta<=1;delta++){
   const day=new Date(Date.parse(g.day)+delta*86400000).toISOString().slice(0,10);
   for(const p of buckets.get(g.province+day)??[]){
     if(!p.forest||p.reason&&p.reason!=="urban_unit")continue;
     const exact=g.point===p.lat+","+p.lon;
     const km=anchor?haversineKm(anchor.lat,anchor.lon,p.lat,p.lon):Infinity;
     const same=normalize(p.commune)===normalize(g.place);
     if(!exact&&(delta!==0||!same&&km>5||anchor&&km>12))continue;
     const score=exact?100:(same?40:0)+(km<=5?30-km:0)+(p.label==="likely_fire"?4:0)-(p.near?6:0);
     pts.push({...p,score});
   }
 }
 pts.sort((a,b)=>b.score-a.score||a.id.localeCompare(b.id));
 let p=pts[0];
 if(p&&(linked.has(p.id)||pts[1]&&p.score-pts[1].score<3))p=null;
 if(p)linked.add(p.id);
 const y=years[+g.day.slice(0,4)];y.leads++;if(p)y.candidates++;
 const priority=(g.curated?2:0)+(p?p.near?2:3:0)+Math.min(g.links.size,3);
 const note=g.note+(p&&!g.point?" Gợi ý theo ngày và địa danh, chưa xác nhận tọa độ.":"");
 const row=[g.id,g.province,g.day,g.place,note,p?.id,priority];
 sql.push("INSERT OR IGNORE INTO press_leads(id,province_code,day,place,note,detection_id,priority) VALUES("+row.map(esc).join(",")+");");
 for(const [url,title] of g.links)sql.push("INSERT OR IGNORE INTO press_sources(lead_id,url,title) VALUES("+[g.id,url,title].map(esc).join(",")+");");
 report.push({id:g.id,curated:g.curated,place:g.place,day:g.day,province:g.province,point:p?.id,near:p?.near,lat:p?.lat,lon:p?.lon,note,links:[...g.links]});
}
const run=sql.join("\n")+"\n";
db.exec(run);db.exec(run);
if(db.prepare("SELECT count(*) n FROM press_leads").get().n!==report.length||db.prepare("PRAGMA foreign_key_check").all().length)throw Error("invalid replay");
const summary={years,maps,pages,urls:urls.size,leads:groups.size,near:report.filter(x=>x.near).length,links:sql.length-report.length,stories:new Set(report.flatMap(x=>x.links.map(l=>l[0]))).size};
console.log(summary);
const header=["Mã đầu mối","Ngày cần đối chiếu (VN)","Mã tỉnh hiện hành","Địa danh trong tin","Trạng thái","Mã quan sát gợi ý","Vĩ độ ứng viên","Kinh độ ứng viên","Gần khu xây dựng","Lưu ý","Số liên kết","Nguồn"];
const rows=report.sort((a,b)=>a.day.localeCompare(b.day)).map(x=>[x.id,x.day,x.province,x.place,"Chờ duyệt",x.point,x.lat,x.lon,x.point?(x.near?"Có":"Không"):"",x.note,x.links.length,x.links.map(([url])=>url).join(" | ")]);
fs.writeFileSync(root+"leads.csv","\ufeff"+[header,...rows].map(row=>row.map(x=>'"'+String(x??"").replace(/^(?=[=+@-])/,"'").replaceAll('"','""')+'"').join(",")).join("\r\n"));
fs.writeFileSync(root+"press.sql",run);
fs.writeFileSync(root+"review.json",JSON.stringify(report,null,2));
fs.writeFileSync(root+"summary.json",JSON.stringify(summary,null,2));
