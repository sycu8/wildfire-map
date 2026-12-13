import {unpack,vnDay,contains,vt,type Warnings,type PassDay,type Packed,type CrossPoint} from "../../shared/pcccr.ts";
import type {MapViewState,MapFire,SelectedFire} from "./map/adapter.ts";

export function mergePoints(fires:MapFire[],points:CrossPoint[]){
  const linked=new Map(points.filter(p=>p.match).map(p=>[p.match!,p]));
  const seen=new Set<number>();
  const result=fires.map(f=>{
    const p=f.id?linked.get(f.id):undefined;
    if(!p||f.incidentId)return f;
    seen.add(p.key);
    return {...f,pc:p,satellite:p.satellite};
  });
  for(const p of points)if(!seen.has(p.key)){
    result.push({lat:p.lat,lon:p.lon,provinceCode:p.province,satellite:p.satellite,pc:p,frp:null,time:p.time});
    seen.add(p.key);
  }
  return result;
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
  const labels=block.querySelectorAll("span"),status=block.querySelector("small")!;
  risk.onchange=spots.onchange=firms.onchange=update;
  const key=document.createElement("button");key.type="button";key.className="pc-legend";
  key.hidden=true;key.onclick=()=>{if(panel.hidden)panel.parentElement?.querySelector<HTMLButtonElement>(".layers-toggle")?.click();risk.focus()};
  map.append(key);
  let warning:Warnings|undefined,days:PassDay[]=[],loading=true;
  async function refresh(){
    const now=Date.now();
    const jobs=Array.from({length:8},(_,i)=>read<PassDay>("passes",vnDay(now-i*86400000)));
    const alert=read<Packed>("warnings",vnDay(now)).then(unpack).catch(()=>undefined);
    void alert.then(a=>{warning=a;update()});
    const data=await Promise.allSettled(jobs);
    days=data.flatMap(r=>r.status==="fulfilled"?[r.value]:[]);
    loading=false;update();

  }
  document.addEventListener("visibilitychange",()=>{if(!document.hidden&&warning?.day!==vnDay(Date.now()))void refresh()});
  void refresh().catch(()=>{loading=false;update()});
  window.setInterval(()=>{if(!document.hidden)void refresh()},15*60000);
  function apply(view:MapViewState,recent:boolean,all:boolean,from:number,to:number){
    const vi=view.lang==="vi";
    const active=recent&&!!warning&&warning.day===vnDay(Date.now())&&!view.forecast?.length&&!view.risk?.length;
    const show=recent&&all&&view.layers.hotspots;
    risk.disabled=!active;spots.disabled=firms.disabled=!show;
    labels[2].textContent=vi?"Điểm trong rừng FIRMS":"FIRMS forest hotspots";
    labels[0].textContent=vi?"Cấp cảnh báo PCCCR":"PCCCR warnings";
    labels[1].textContent=vi?"Điểm trong rừng PCCCR":"PCCCR forest hotspots";
    const points=[...new Map(days.flatMap(d=>d.points).filter(p=>Date.parse(p.time)>=from&&Date.parse(p.time)<=to).map(p=>[p.key,p])).values()];
    const required=Array.from({length:Math.max(1,Math.round((Date.parse(vnDay(to))-Date.parse(vnDay(from)))/86400000)+1)},(_,i)=>vnDay(to-i*86400000));
    const missing=required.filter(day=>!days.some(d=>d.day===day));
    const today=days.find(x=>x.day===vnDay(Date.now()));
    const message=vi?"Chọn 24h hoặc 7 ngày và tất cả điểm nhiệt.":"Select 24h or 7 days and all hotspots.";
    status.textContent=!recent?message:loading?"…":[
      !warning?(vi?"Chưa có cảnh báo hôm nay.":"Today's warnings unavailable."):!active?(vi?"Tắt dự báo mô hình để xem cảnh báo.":"Disable model overlays to see warnings."):"",
      active?(vi?"Số xã theo cấp · III cao, IV nguy hiểm, V cực kỳ nguy hiểm.":"Areas · III high, IV dangerous, V extremely dangerous."):"",
      today?(vi?"Hôm nay · "+today.forest+"/"+today.total+" điểm trong rừng.":"Today · "+today.forest+"/"+today.total+" forest points."):(vi?"Chưa có điểm PCCCR hôm nay.":"Today's points unavailable."),
      show?(vi?"Viền tím · "+points.length+" điểm ghép được phiên ảnh trong khoảng chọn.":"Purple outline · "+points.length+" points with image passes."):message,
      missing.length?(vi?"Thiếu ngày ":"Missing ")+missing.join(", "):"",
      today?(vi?"Cập nhật ":"Updated ")+today.day+" "+new Date(today.fetched).toLocaleTimeString("en-GB",{timeZone:"Asia/Ho_Chi_Minh",hour:"2-digit",minute:"2-digit"})+" ICT":""
    ].filter(Boolean).join(" ");
    stats.hidden=!show;
    if(!stats.hidden){
      const incidents=view.fires.filter(f=>f.incidentId);
      const base=view.fires.length-incidents.length;
      const merged=mergePoints(view.fires,points);
      const extra=merged.length-view.fires.length;
      const unmatched=points.filter(p=>!p.match).length;
      if(!firms.checked)view.fires=spots.checked?mergePoints(incidents,points):incidents;
      else if(spots.checked)view.fires=merged;
      const names=[...new Set(points.map(x=>"VT "+x.satellite))].sort().join(" · ");
      const shown=view.fires.length-incidents.length;
      stats.textContent=(vi?"Đang hiển thị · ":"Visible · ")+shown+(vi?" điểm nhiệt.\n":" hotspots.\n")+
        (loading?"…":(vi?"Theo nguồn":"By source")+" · FIRMS "+base+" · PCCCR "+points.length+
        (vi?" · Trùng ":" · In both ")+(points.length-extra)+
        (vi?". PCCCR bổ sung ":". Additional PCCCR ")+extra+
        (vi?" (đã ghép ngoài bộ lọc ":" (linked outside filter ")+(extra-unmatched)+(vi?", chưa ghép ":", unlinked ")+unmatched+").\n"+names);
      if(warning&&active)stats.textContent+="\n"+warning.day+" · "+(warning.counts.III+warning.counts.IV+warning.counts.V)+(vi?" xã cảnh báo III–V":" areas at levels III–V");
      if(!loading && missing.length)stats.textContent+=(vi?" · Thiếu PCCCR ngày ":" · Missing PCCCR ")+missing.join(", ");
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
  return {apply,passes:()=>days,current:()=>warning?.day===vnDay(Date.now())?warning:undefined};
}
