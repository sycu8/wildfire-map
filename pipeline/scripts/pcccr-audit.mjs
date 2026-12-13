import fs from 'node:fs';
import {linkPoints,publishable,separatePasses} from '../src/pcccr.ts';
import {contains,pack} from '../../shared/pcccr.ts';
const root='../web/output/forest-audit/';
const read=name=>JSON.parse(fs.readFileSync(root+name+'.json','utf8').replace(/^\uFEFF/,''));
const rows=read('pc-d1')[0].results.map(x=>{const [id,province,time,lat,lon,commune,d,l,r,n,lb,cf,satellite]=JSON.parse(x.row);return {id,province,time,lat,lon,satellite,commune,l,r,n}});
const risk=read('pcccr-risk');
const dump=(k,d)=>fs.writeFileSync(root+k+'.json',JSON.stringify(d));
dump('warnings-'+risk.day,pack(risk));
const lookup=new Map(rows.map(x=>[x.id,x]));
const areas=risk.regions.features.map(f=>{const xy=f.geometry.coordinates[0],x=xy.map(p=>p[0]),y=xy.map(p=>p[1]);return {...f,w:Math.min(...x),s:Math.min(...y),e:Math.max(...x),n:Math.max(...y)}});
let lines=[['Ngày VN','Mã điểm PCCCR','Giờ phiên VN','Vệ tinh','Mã tỉnh','Vĩ độ xấp xỉ','Kinh độ xấp xỉ','Mã đối chiếu FireTrace','Xã FireTrace','Cấp PCCCR cùng ngày','Vùng cảnh báo cùng ngày','Lớp phủ','Bộ lọc','Gần khu xây dựng']];
const summary=[];
for(let i=7;i<=13;i++){
 const a=read('pcccr-'+String(i).padStart(2,'0'));
 linkPoints(a.points,rows);
 await separatePasses(a);
 linkPoints(a.points,rows);
 const d=publishable(a);
 dump('passes-'+a.day,d);
 let warnings=0,near=0,different=0;
 for(const p of a.points){
  const f=lookup.get(p.match);
  const g=a.day===risk.day?areas.find(({w,s,e,n,geometry})=>p.lon>=w&&p.lon<=e&&p.lat>=s&&p.lat<=n&&contains(geometry.coordinates,p.lon,p.lat))?.properties:null;
  if(g)warnings++;
  if(f?.n)near++;
  if(f&&f.l!=null&&![10,95].includes(f.l))different++;
  lines.push([a.day,p.key,p.alternatives?'Chưa tách được phiên':p.time.slice(11,16),p.alternatives?'':p.satellite,p.alternatives?'':p.province,p.lat,p.lon,p.match,f?.commune,g?.level,g?.name,f?.l,f?.r,f?.n]);
 }
 summary.push({day:d.day,total:d.total,forest:d.forest,located:d.points.length,matching:d.points.filter(x=>x.match).length,different,near,warnings:a.day===risk.day?warnings:null});
}
console.table(summary);
console.log('press in period',read('review').filter(l=>l.day>='2026-12-07').map(l=>l.id));
fs.writeFileSync(root+'pcccr-cross.csv','\ufeff'+lines.map(l=>l.map(s=>'"'+String(s??'').replace(/^[=+@-]/,"'$&").replaceAll('"','""')+'"').join(',')).join('\r\n'));
dump('pcccr-summary',summary);
