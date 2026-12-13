// node --import tsx scripts/build-follow-areas.mjs
// Derived from the same OSM commune polygons as ingestion (ODbL).
import { readFileSync,writeFileSync } from "node:fs";
import { provinceCodeAt } from "../src/admin/provinces.ts";
import { bundledProvinceIndex } from "../src/boundaries/bundled.ts";
const rows=JSON.parse(readFileSync("src/admin/commune-polygons.json","utf8"));
const areas={};
for(const [name,,,,,,polygons] of rows){
 const [ring]=polygons.sort((a,b)=>b[0].length-a[0].length)[0];
 const n=ring.length/2,votes=new Map();
 let x=0,y=0;
 for(let i=0;i<ring.length;i+=2){x+=ring[i]/n;y+=ring[i+1]/n;}
 for(let i=0;i<ring.length;i+=2*Math.ceil(n/9)){
  const p=provinceCodeAt(bundledProvinceIndex,0.55*ring[i]+0.45*x,0.55*ring[i+1]+0.45*y);
  if(p)votes.set(p,(votes.get(p)??0)+1);
 }
 const code=[...votes].sort((a,b)=>b[1]-a[1])[0]?.[0];
 if(code)(areas[code]??=new Set()).add(name);
}
const result=Object.fromEntries(Object.entries(areas).map(([code,names])=>[code,[...names].sort((a,b)=>a.localeCompare(b,"vi"))]));
console.log(Object.keys(result).length,Object.values(result).flat().length,rows.length,result["52"]?.length);
writeFileSync("src/notifications/areas.json",JSON.stringify(result,null,2)+"\n");
