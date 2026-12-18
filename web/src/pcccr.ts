import {unpack,vnDay,contains,vt,type Warnings,type PassDay,type Packed,type CrossPoint} from "../../shared/pcccr.ts";
import type {MapViewState,MapFire,SelectedFire} from "./map/adapter.ts";

// A source observation has one vote, even when both feeds return it. A filtered
// FIRMS match never becomes the detail URL for a standalone PCCCR pass.
export function mergePoints(fires:MapFire[],points:CrossPoint[],onlyPcccr=false){
  const unique=new Map(points.map(p=>[p.key,p]));
  const linked=new Map([...unique.values()].filter(p=>p.match).map(p=>[p.match!,p]));
  const seen=new Set<string>();
  const result:MapFire[]=[];
  for(const f of fires){
    if(f.incidentId){result.push(f);continue}
    if(f.id&&seen.has(f.id))continue;
    if(f.id)seen.add(f.id);
    const p=f.id?linked.get(f.id):undefined;
    if(p)result.push({...f,pc:p,lat:p.lat,lon:p.lon,time:p.time,provinceCode:p.province,satellite:p.satellite});
    else if(!onlyPcccr)result.push(f);
  }
  for(const p of unique.values()){
    if(p.match&&seen.has(p.match))continue;
    if(p.match)seen.add(p.match);
    result.push({lat:p.lat,lon:p.lon,provinceCode:p.province,satellite:p.satellite,pc:p,frp:null,time:p.time});
  }
  return result;
}

export function mergeForest(fires:import("./parse.ts").FirePoint[],points:CrossPoint[],onlyPcccr=false){
  return mergePoints(fires,points,onlyPcccr).map(f=>({confidence:"",...f,time:f.time!,satellite:f.satellite??""}));
}

export function regionAt(a:Warnings,lon:number,lat:number){
  const regions=new Map<number,string>();
  for(const f of a.regions.features)if(contains(f.geometry.coordinates,lon,lat)){
    const p=f.properties;
    regions.set(p.id,p.name+" · "+p.province+" · "+p.level);
  }
  return [...regions.values()].join(" / ");
}

export function pointContext(target:HTMLElement,p:SelectedFire,details:{sensor:string;timeUtc:string}|null,a:Warnings|undefined,vi:boolean){
  const code=p.pc?.satellite||p.satellite||details?.sensor.split("·").at(-1)?.trim()||"";
  const sat=vt(code.replace(/\s/g,""));
  const block=document.createElement("div");block.className="pc-evidence";
  const line=(s:string)=>{const el=document.createElement("div");el.textContent=s;block.append(el)};
  const when=p.pc?.time||details?.timeUtc||p.time;
  if(sat&&/^(AQUA|N2[01]|TERRA|NPP|SNPP)$/.test(sat))line("VT "+sat+(p.pc?(p.id?" · FireTrace + PCCCR":" · PCCCR"):" · FireTrace"));
  if(p.pc&&!p.id){
    line((vi?"Phiên ảnh ":"Image pass ")+new Date(p.pc.time).toLocaleString(vi?"vi-VN":"en-GB",{timeZone:"Asia/Ho_Chi_Minh",dateStyle:"medium",timeStyle:"short"})+" (UTC+7)");
    line(p.pc.wgs84?"PCCCR · WGS84 · "+p.pc.lat.toFixed(5)+", "+p.pc.lon.toFixed(5):(vi?"Vị trí xấp xỉ ":"Approx. location ")+p.lat.toFixed(4)+", "+p.lon.toFixed(4));
    line(vi?"PCCCR xếp điểm nhiệt này trong khu vực có rừng. Chưa xác minh cháy rừng.":"PCCCR places this hotspot in a forested area. Wildfire unconfirmed.");
  }
  if(p.pc?.wgs84&&p.id)line("PCCCR · WGS84 · "+p.pc.lat.toFixed(5)+", "+p.pc.lon.toFixed(5));
  if(a&&when&&Number.isFinite(Date.parse(when))&&vnDay(Date.parse(when))===a.day){
    const area=regionAt(a,p.lon,p.lat);
    if(area)line((vi?"Cảnh báo cùng ngày theo vùng · ":"Same-day area warning · ")+area);
  }
  if(p.pc?.nearBuilt)line(vi?"Gần khu dân cư hoặc thuộc địa bàn đô thị. Cần kiểm tra nguồn nhiệt.":"Near a built-up area or in an urban district. Check the heat source.");
  if(p.pc){
    const link=document.createElement("a");link.href="https://v2.pcccr.vn/diem-chay";link.target="_blank";link.rel="noopener noreferrer";
    link.textContent=(vi?"Đối chiếu tại PCCCR":"View PCCCR")+" ↗";block.append(link);
  }
  if(block.childElementCount)target.prepend(block);
}

async function read<T>(kind:string,day:string):Promise<T>{
  const r=await fetch("/api/pcccr/"+kind+"/"+day);
  if(!r.ok)throw Error("Unavailable");
  const a=await r.json();
  if(a.day!==day)throw Error("Wrong date");
  return a;
}
export function mountPcccr(map:HTMLElement,panel:HTMLElement,stats:HTMLElement,update:()=>void){
  const block=document.createElement("div");block.className="pc-controls";
  block.innerHTML='<label><input type="checkbox" checked> <span></span></label><label><input type="checkbox" checked> <span></span></label><label><input type="checkbox" checked> <span></span></label><small></small><a href="https://v2.pcccr.vn/" target="_blank" rel="noopener noreferrer">PCCCR ↗</a>';
  panel.append(block);
  const [risk,spots,firms]=Array.from(block.querySelectorAll("input"));
  for(const source of [spots,firms])source.dataset.hotspotSource="";
  const labels=block.querySelectorAll("span"),status=block.querySelector("small")!;
  risk.onchange=spots.onchange=firms.onchange=update;
  const key=document.createElement("button");key.type="button";key.className="pc-legend";
  key.hidden=true;key.onclick=()=>{if(panel.hidden)panel.parentElement?.querySelector<HTMLButtonElement>(".layers-toggle")?.click();risk.focus()};
  map.append(key);
  let warning:Warnings|undefined,days:PassDay[]=[],loading=true;
  let refreshing=false;
  async function refresh(){
    if(refreshing)return;
    refreshing=true;
    const day=vnDay(Date.now());
    try{
      const data=await read<Packed>("warnings",day);
      if(day!==vnDay(Date.now())||(warning?.day===day&&warning.fetched===data.fetched))return;
      warning=unpack(data);
    }catch{
      // A brief network failure must not erase the day's valid overlay.
      if(warning?.day===vnDay(Date.now()))return;
      warning=undefined;
    }finally{refreshing=false}
    update();
  }
  // Older responses may lack the combined archive. Only fetch daily files on
  // that fallback path, never in parallel with the normal national query.
  let fallbackStarted=false;
  async function fallback(from:number,to:number){
    if(fallbackStarted)return;
    fallbackStarted=true;
    const count=Math.min(31,1+Math.round((Date.parse(vnDay(to))-Date.parse(vnDay(from)))/86400000));
    const jobs=Array.from({length:count},(_,i)=>read<PassDay>("passes",vnDay(to-i*86400000)));
    const data=await Promise.allSettled(jobs);
    days=data.flatMap(r=>r.status==="fulfilled"?[r.value]:[]);
    loading=false;update();

  }
  document.addEventListener("visibilitychange",()=>{if(!document.hidden&&warning?.day!==vnDay(Date.now()))void refresh()});
  void refresh().catch(()=>{loading=false;update()});
  window.setInterval(()=>{if(!document.hidden)void refresh()},15*60000);
  let selected:CrossPoint|undefined;
  function showNearby(point?:CrossPoint){
    if(!point){firms.checked=true;return}
    spots.checked=true;
    selected=point;
  }
  function windowPoints(from:number,to:number,archive?:CrossPoint[]){
    const values=archive??days.flatMap(d=>d.points);
    const points=values.filter(p=>Date.parse(p.time)>=from&&Date.parse(p.time)<=to);
    if(selected&&Date.parse(selected.time)>=from&&Date.parse(selected.time)<=to&&!points.some(p=>p.key===selected!.key))points.push(selected);
    return points;
  }
  function union(fires:import("./parse.ts").FirePoint[],from:number,to:number,archive?:CrossPoint[]){
    if(!spots.checked)return firms.checked?fires:[];
    return mergeForest(fires,windowPoints(from,to,archive),!firms.checked);
  }
  function apply(view:MapViewState,recent:boolean,all:boolean,from:number,to:number,base:number,archive?:CrossPoint[],published=false){
    const vi=view.lang==="vi";
    block.hidden=published;
    if(published){
      key.hidden=true;
      spots.checked=false;firms.checked=true;
      stats.hidden=!recent;
      stats.textContent=vi?"FireTrace · Vị trí xấp xỉ 1 km, thời gian theo giờ. Dữ liệu có thể chưa đầy đủ.":"FireTrace · Approximate 1 km cells and hourly observations. Coverage may be partial.";
      return;
    }
    const active=recent&&!!warning&&warning.day===vnDay(Date.now())&&!view.forecast?.length&&!view.risk?.length;
    const show=recent&&all&&view.layers.hotspots;
    risk.disabled=!active;spots.disabled=firms.disabled=!show;
    labels[2].textContent=vi?"Điểm trong rừng FIRMS":"FIRMS forest hotspots";
    labels[0].textContent=vi?"Cấp cảnh báo PCCCR":"PCCCR warnings";
    labels[1].textContent=vi?"Điểm trong rừng PCCCR":"PCCCR forest hotspots";
    if(show&&!archive)void fallback(from,to);
    const points=windowPoints(from,to,archive);
    const required=Array.from({length:Math.max(1,Math.round((Date.parse(vnDay(to))-Date.parse(vnDay(from)))/86400000)+1)},(_,i)=>vnDay(to-i*86400000));
    const missing=required.filter(day=>!days.some(d=>d.day===day));
    const today=days.find(x=>x.day===vnDay(Date.now()));
    const message=vi?"Chọn tất cả điểm nhiệt trong 24 giờ, 7 ngày hoặc 30 ngày.":"Select all hotspots for 24 hours, 7 or 30 days.";
    status.textContent=!recent||!all?message:[
      !warning?(vi?"Chưa có cảnh báo hôm nay.":"Today's warnings unavailable."):"",
      today?(vi?"Hôm nay · "+today.forest+"/"+today.total+" điểm trong rừng.":"Today · "+today.forest+"/"+today.total+" forest points."):"",
      vi?"Viền tím · PCCCR. Hai nguồn trùng nhau chỉ tính một lần.":"Purple outline · PCCCR. Shared detections count once."
    ].filter(Boolean).join(" ");
    stats.hidden=!show;
    if(show){
      const shown=view.fires.filter(f=>!f.incidentId);
      const pcCount=shown.filter(f=>f.pc).length;
      const overlap=shown.filter(f=>f.pc&&f.id).length;
      const both=spots.checked&&firms.checked;
      stats.textContent=both
        ? "PCCCR "+pcCount+" + FIRMS "+base+(vi?" − trùng ":" − shared ")+overlap
        : spots.checked?(vi?"Chỉ PCCCR":"PCCCR only"):firms.checked?(vi?"Chỉ FIRMS":"FIRMS only"):(vi?"Đã tắt cả hai nguồn":"Both sources off");
      if(spots.checked&&!archive)stats.textContent+=loading?(vi?" · Đang tải PCCCR…":" · Loading PCCCR…"):missing.length?(vi?" · Thiếu ngày PCCCR":" · Partial PCCCR data"):"";
      if(spots.checked&&archive&&to-from>8*86400000&&points.length){
        const first=vnDay(points.reduce((min,p)=>Math.min(min,Date.parse(p.time)),to));
        if(first>vnDay(from))stats.textContent+="\n"+(vi?"Điểm PCCCR sớm nhất trong kỳ · "+first.split("-").reverse().join("/"):"Earliest PCCCR point in range · "+first);
      }
      if(spots.checked&&points.length)stats.textContent+="\n"+[...new Set(points.map(x=>"VT "+x.satellite))].sort().join(" · ");
      if(warning&&active)stats.textContent+="\n"+warning.day+" · "+(warning.counts.III+warning.counts.IV+warning.counts.V)+(vi?" xã cảnh báo III–V":" areas at levels III–V");
    }
    key.hidden=!(active&&risk.checked);
    if(active&&risk.checked&&warning){
      view.warnings=warning;
      const {III,IV,V}=warning.counts;
      const text=(vi?"Nguy cơ":"Risk")+" · "+warning.day.slice(8)+"/"+warning.day.slice(5,7);
      key.innerHTML='<b>'+text+'</b><span>III · '+III+'</span><span>IV · '+IV+'</span><span>V · '+V+'</span>';
      key.title=vi?"PCCCR · Số xã theo cấp nguy cơ cháy rừng · III cao, IV nguy hiểm, V cực kỳ nguy hiểm":"PCCCR · Areas by fire danger · III high, IV dangerous, V extremely dangerous";
      key.setAttribute("aria-label",key.title);
    }
  }
  function enableBoth(){spots.checked=firms.checked=true;selected=undefined}
  return {apply,union,showNearby,enableBoth,disabled:()=>!firms.checked&&!spots.checked,passes:()=>days,current:()=>warning?.day===vnDay(Date.now())?warning:undefined};
}
