// Input is the private D1 snapshot documented in docs/press-review.md.
// No publication, decisions, coordinates, assignment, alerts or new incidents.
import fs from "node:fs";
import {createHash} from "node:crypto";
import {storyDate} from "../src/news/bulletin.ts";
import {fold} from "../src/news/match.ts";
import {paragraphs} from "../src/news/press.ts";
const dir=process.argv[2]||"../web/output/forest-audit";
const data=JSON.parse(fs.readFileSync(dir+"/lead-review.json","utf8").replace(/^\uFEFF/,""))[0].results;
const grouped=Map.groupBy(data,row=>row.id);
const used=Map.groupBy(data,row=>row.url);
const flags={}, output=[], rows=[], missing=new Set();
for(const [id,sources] of grouped){
 if(!/^press-[a-z0-9-]+$/.test(id))throw Error("Invalid ID "+id);
 const l=sources[0],hosts=new Set(), issues=[];
 let read=0, geo=0, dated=0, fire=0, shared=false;
 for(const s of sources){
   const u=new URL(s.url);hosts.add(u.hostname.replace(/^www\./,""));
   const name=dir+"/"+createHash("sha256").update(s.url).digest("hex").slice(0,24)+".html";
   shared ||= used.get(s.url).length>1;
   if(!fs.existsSync(name)){missing.add(s.url);continue}
   const html=fs.readFileSync(name,"utf8");
   const body=fold(paragraphs(html).join(" "));
   if(body.length<80){missing.add(s.url);continue}
   read++;
   const day=storyDate(html);
   if(day&&Math.abs(Date.parse(day)-Date.parse(l.day))<8*86400000)dated++;
   if(body.includes(fold(l.place).replace(/^(xa|phuong|thi tran|huyen) /,"")))geo++;
   if(/chay.{0,70}rung|rung.{0,60}chay|lua.{0,40}rung/.test(body))fire++;
 }
 if(shared)issues.push("shared");
 if(!read)issues.push("unread");
 else{
   if(!dated)issues.push("date");
   if(!geo)issues.push("place");
   if(!fire)issues.push("topic");
 }
 if(l.detection_id&&(l.province!==l.province_code||!l.acq_datetime_utc||new Date(Date.parse(l.acq_datetime_utc)+25200000).toISOString().slice(0,10)!==l.day))issues.push("time_scope");
 for(const k of issues)flags[k]=(flags[k]||0)+1;
 const priority=(l.detection_id?20:0)+(geo?3:0)+(dated?2:0)+(fire?2:0)+Math.min(3,hosts.size);
 rows.push({id,province:l.province_code,linked:!!l.detection_id,read,hosts:hosts.size,issues,priority});
 output.push("INSERT OR REPLACE INTO press_audits(lead_id,checked_sources,hosts,flags,score) VALUES('"+id+"',"+read+","+hosts.size+",'"+issues.join(",")+"',"+priority+");");
}
fs.writeFileSync(dir+"/press-audits.sql",output.join("\n"));
fs.writeFileSync(dir+"/audit-results.json",JSON.stringify(rows.sort((a,b)=>b.priority-a.priority),null,2));
fs.writeFileSync(dir+"/missing-links.json",JSON.stringify([...missing]));
console.log({leads:rows.length,linked:rows.filter(r=>r.linked).length,links:used.size,missing:missing.size,flags,linkedIssues:rows.filter(r=>r.linked&&r.issues.length).length,giaLai:rows.filter(r=>r.province==="52").map(r=>[r.id,r.linked,r.issues.join()])});
