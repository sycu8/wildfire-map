import {unzipSync,strFromU8} from "fflate";
import {vt,type CrossPoint} from "../../shared/pcccr.ts";

type CellPoint={lat:number;lon:number;time:string;satellite:string};
// Read only the public WGS84 and pass fields. No owners, notes, styles, links or formulas.
export function excelPoints(bytes:Uint8Array):CellPoint[]{
  if(bytes.length>4_000_000)throw Error("PCCCR export too large");
  const sheet="xl/worksheets/sheet1.xml",strings="xl/sharedStrings.xml";
  const zip=unzipSync(bytes,{filter:f=>(f.name===sheet||f.name===strings)&&f.originalSize<=12_000_000});
  if(!zip[sheet]||!zip[strings])throw Error("Missing PCCCR workbook data");
  const text=[...strFromU8(zip[strings]).matchAll(/<si>([\s\S]*?)<\/si>/g)].map(x=>x[1].replace(/<[^>]*>/g,""));
  const out:CellPoint[]=[];
  let header=false;
  for(const row of strFromU8(zip[sheet]).matchAll(/<row r="(\d+)"[^>]*>([\s\S]*?)<\/row>/g)){
    if(Number(row[1])<2)continue;
    const values:Record<string,string>={};
    for(const c of row[2].matchAll(/<c r="([CDGH])\d+"([^>]*)><v>([^<]+)<\/v><\/c>/g)){
      values[c[1]]=c[2].includes('t="s"')?text[Number(c[3])]:c[3];
    }
    if(row[1]==="2"){
      header=values.C==="Kinh độ (WGS84)"&&values.D==="Vĩ độ (WGS84)"&&values.G==="Vệ tinh ghi nhận"&&values.H==="Thời gian thu nhận";
      if(!header)throw Error("Unexpected PCCCR columns");
      continue;
    }
    const m=/^(\d\d)\/(\d\d)\/(\d{4}) (\d\d:\d\d:\d\d)$/.exec(values.H);
    const lat=Number(values.D),lon=Number(values.C);
    if(!m||!values.G||!(lat>7&&lat<25&&lon>100&&lon<112))throw Error("Invalid PCCCR point");
    const time=m[3]+"-"+m[2]+"-"+m[1]+"T"+m[4]+"+07:00";
    if(!Number.isFinite(Date.parse(time)))throw Error("Invalid pass time");
    out.push({time,satellite:vt(values.G),lat,lon});
  }
  if(!header||!out.length)throw Error("Empty PCCCR sheet");
  return out;
}

export function applyWgs(points:CrossPoint[],rows:CellPoint[]){
  const batches=new Map<string,CellPoint[]>();
  for(const r of rows){
    const k=r.satellite+Date.parse(r.time);
    if(!batches.has(k))batches.set(k,[]);
    batches.get(k)!.push(r);
  }
  const matches=new Map<CellPoint,CrossPoint[]>();
  for(const p of points){
    const rows=(p.alternatives??[p]).flatMap(a=>batches.get(a.satellite+Date.parse(a.time))??[]);
    const unique=[...new Set(rows.filter(r=>Math.hypot(r.lon-p.lon,r.lat-p.lat)<.00065))];
    if(unique.length!==1)continue;
    const [r]=unique;
    if(!matches.has(r))matches.set(r,[]);
    matches.get(r)!.push(p);
  }
  let n=0;
  for(const [r,ps] of matches){
    if(ps.length!==1)continue;
    const p=ps[0];
    if(p.alternatives){
      const group=p.alternatives.filter(a=>a.satellite===r.satellite&&Date.parse(a.time)===Date.parse(r.time));
      if(group.length!==1)continue;
      p.province=group[0].province;
      delete p.alternatives;
    }
    Object.assign(p,r,{wgs84:true});
    n++;
  }
  return n;
}
export async function exportWgs(start:number,end:number){
  const local=(ms:number)=>new Date(ms+7*3600000).toISOString().slice(0,19);
  const res=await fetch("https://v2.pcccr.vn/watch-api/api/firepoints/export",{
    method:"POST",headers:{"content-type":"application/json"},signal:AbortSignal.timeout(40000),redirect:"manual",
    body:JSON.stringify({pid:"",cid:"",date:local(start),dateTo:local(end-1),inForest:true})
  });
  if(res.status!==200)throw Error("PCCCR Excel "+res.status);
  const rows=excelPoints(new Uint8Array(await res.arrayBuffer()));
  if(rows.some(r=>Date.parse(r.time)<start||Date.parse(r.time)>=end))throw Error("Export window");
  return rows;
}
