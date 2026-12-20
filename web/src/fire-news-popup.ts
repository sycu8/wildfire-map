import { track } from "./tracking.ts";
import {hotspotDistance, rankHotspots, type UserLocation} from "./nearby.ts";
import {vt} from "../../shared/pcccr.ts";
import {pointContext} from "./pcccr.ts";
import { fetchFire } from "./api.ts";
import {plainSatellite} from "./parse.ts";
import {forestLayer,decisionLabel} from "../../shared/incidents.ts";
import {statusSymbol} from "./incidents/status.ts";
import type { FireDetail } from "./parse.ts";
import type { FireHover, MapFire, SelectedFire } from "./map/adapter.ts";
import { renderFireEvidence, renderHotspotDistance, type EvidencePoint, type EvidenceState } from "./fire-evidence.ts";

/** Every detection is inspectable. News matching never confirms a forest fire. */
export function mountFireNewsPopup(map: HTMLElement, lang: () => "vi" | "en", demo: () => boolean = () => false,warning:()=>import("../../shared/pcccr.ts").Warnings|undefined=()=>undefined) {
  const box = document.createElement("section");
  box.className = "map-news-popup"; box.dataset.testid = "map-news-popup"; box.hidden = true;
  box.setAttribute("role", "dialog"); box.setAttribute("aria-label", "Chi tiết điểm nhiệt / Hotspot details");
  const heading = document.createElement("strong"), close = document.createElement("button"), head = document.createElement("div");
  close.type = "button"; close.className = "chip"; close.textContent = "×"; close.setAttribute("aria-label", "Đóng / Close");
  head.className = "map-news-head"; head.append(heading, close);
  const back=document.createElement("button");
  back.type="button";back.className="chip overlap-back";
  const body = document.createElement("div");
  const status = document.createElement("p"); status.setAttribute("role", "status");
  const retry = document.createElement("button"); retry.type = "button"; retry.className = "chip"; retry.hidden = true;
  const distance=document.createElement("span");
  distance.className="hotspot-distance";
  distance.hidden=true;
  box.append(head, distance, status, retry, body); map.append(box);
  let current: SelectedFire | null = null, token = 0, pinned = false, timer = 0;
  let detail: FireDetail | null = null, state: EvidenceState = "loading", lastLang = lang();
  const cache = new Map<string, FireDetail>();
  let previousFocus: HTMLElement | null = null;
  let choices:MapFire[] = [];
  let position:UserLocation|null=null;
  let index = -1;
  const identity=(p:SelectedFire)=>JSON.stringify([p.id,p.pc?.key,p.time,p.lat,p.lon,p.satellite]);
  function renderChoices() {
    // Keep the same observation focused if a later GPS fix changes its rank.
    const focused=choices[index] ?? choices[Array.from(body.querySelectorAll("button")).findIndex(row=>row===document.activeElement)];
    const scroll=box.scrollTop;
    const ranked=rankHotspots(choices,position);
    choices=ranked.map(row=>row.item);
    token++;
    current=null;
    distance.hidden=true;
    index=-1;
    const vi=lang()==="vi";
    lastLang=lang();
    heading.textContent=choices.length+(vi?" điểm nhiệt gần nhau":" nearby hotspots");
    box.setAttribute("aria-label",heading.textContent);
    status.textContent=position?"":vi?"Bật định vị để xem khoảng cách.":"Enable location to see distances.";
    back.remove();
    retry.hidden=true;
    body.replaceChildren();
    const list=document.createElement("div");
    list.className="overlap-list";
    const format=new Intl.DateTimeFormat(vi?"vi-VN":"en-GB",{
      timeZone:"Asia/Ho_Chi_Minh",day:"2-digit",month:"2-digit",year:"numeric",hour:"2-digit",minute:"2-digit",hourCycle:"h23"
    });
    ranked.forEach(({item,km},i)=>{
      const row=document.createElement("button");
      row.type="button";
      const num=document.createElement("b"),info=document.createElement("span");
      num.textContent=String(i+1);
      const name=document.createElement("strong"),when=document.createElement("span"),coords=document.createElement("span");
      const code=vt(item.pc?.satellite||item.satellite||"");
      const source=item.pc?(item.id?"PCCCR + FIRMS":"PCCCR"):"FIRMS";
      name.textContent=code?"VT "+code+" · "+source:source;
      const time=Date.parse(item.pc?.time||item.time||"");
      when.textContent=Number.isFinite(time)?format.format(time)+" (UTC+7)":"";
      coords.textContent=item.lat.toFixed(5)+", "+item.lon.toFixed(5);
      const top=document.createElement("span");
      top.className="overlap-title";
      top.append(name);
      if(km!==null){
        const distance=document.createElement("span");
        distance.className="overlap-distance";
        distance.textContent=hotspotDistance(km,lang());
        distance.title=vi?"Khoảng cách đường chim bay từ vị trí của bạn":"Straight-line distance from your location";
        distance.setAttribute("aria-label",distance.title+" "+distance.textContent);
        top.append(distance);
      }
      info.append(top,when,coords);
      row.append(num,info);
      row.onclick=()=>{
        if (!item.incidentId) track({ event: "hotspot_click", click_source: "group" });
        current=item;
        index=i;
        box.scrollTop=0;
        void load();
        back.focus({preventScroll:true});
      };
      list.append(row);
    });
    body.append(list);
    box.hidden=false;
    const target=focused ? list.querySelectorAll("button")[choices.indexOf(focused)] : null;
    box.scrollTop=target ? scroll : 0;
    target?.focus({preventScroll:true});
    target?.scrollIntoView({block:"nearest"});
  }
  back.onclick=renderChoices;
  function hide() {
    choices=[];index=-1;back.remove();
    distance.hidden=true;
    window.clearTimeout(timer); token++; current = null; pinned = false; box.hidden = true;
    if (box.contains(document.activeElement)) previousFocus?.focus();
    body.replaceChildren();
  }
  function render() {
    if (choices.length && !current) { renderChoices(); return; }
    if (!current) return;
    if(current.incidentId){void load();return;}
    renderHotspotDistance(distance,position,current,lang());
    const vi=lang()==="vi";
    if(choices.length && !back.isConnected)head.prepend(back);
    back.textContent=vi?"‹ Danh sách":"‹ List";
    heading.textContent=choices.length?(vi?"Điểm ":"Hotspot ")+(index+1)+"/"+choices.length:vi?"Chi tiết điểm nhiệt":"Hotspot details";
    box.setAttribute("aria-label",heading.textContent);
    status.textContent = state === "loading" ? (lang() === "vi" ? "Đang tải bằng chứng…" : "Loading evidence…") : state === "missing" ? (lang() === "vi" ? "Không tải được hồ sơ chi tiết." : "Detailed record unavailable.") : "";
    retry.hidden = state !== "missing" || !current.id;
    retry.textContent = lang() === "vi" ? "Thử lại" : "Retry";
    if(current.pc&&!current.id){
      body.replaceChildren();status.textContent="";retry.hidden=true;
      const age=Date.now()-Date.parse(current.pc.time);
      if(!demo()&&age>=0&&age<=86400000){
        const add=document.createElement("a");add.className="observation-action";
        add.href="/ghi-nhan?pcccr="+current.pc.key;
        add.textContent=lang()==="vi"?"Gửi thông tin xác minh":"Submit information";
        body.append(add);
      }
    }else renderFireEvidence(body, current as EvidencePoint, detail, lang(), state);
    if(!demo())pointContext(body,current,detail,warning(),lang()==="vi");
    lastLang = lang(); box.hidden = false;
  }
  async function load() {
    if (!current) return;
    const id = current.id, request = ++token;
    if(current.incidentId){
      distance.hidden=true;
      const caseId=current.incidentId,vi=lang()==="vi";
      box.hidden=false;heading.textContent=vi?"Hồ sơ vụ việc":"Case details";
      status.textContent=vi?"Đang tải hồ sơ…":"Loading case…";body.replaceChildren();retry.hidden=true;
      try{
        const response=await fetch("/api/incidents/"+caseId,{cache:"no-store"});
        if(!response.ok)throw new Error();
        const item=await response.json() as import("../../shared/incidents.ts").IncidentDetail;
        if(request!==token || item.id!==caseId)return;
        lastLang=lang();heading.textContent=item.title;
        const layer=forestLayer(item);
        status.textContent=layer==="verified"?(vi?"✓ Cháy rừng đã xác minh thực địa":"✓ Field-verified forest fire"):
          (layer==="source"?"◆ ":statusSymbol(item.evidence_state)+" ")+decisionLabel(item,lang());
        const point=item.observations.find(p=>p.lat===item.lat&&p.lon===item.lon)??item.observations[0];
        const note=document.createElement("p");
        note.textContent=[item.lat.toFixed(5)+", "+item.lon.toFixed(5),
          point&&plainSatellite(point.satellite),
          point&&new Date(point.time).toLocaleString(vi?"vi-VN":"en-GB",{timeZone:"Asia/Ho_Chi_Minh"})+" ICT"].filter(Boolean).join(" · ");
        body.append(note);
        const summary=item.history.find(a=>a.action==="create")?.summary;
        if(layer==="source"&&vi&&summary){
          const p=document.createElement("p");
          const text=summary.replace(/^Duyệt theo nguồn, chưa xác minh thực địa\. /,"");
          p.textContent=text.match(/^.{80,180}[.!?](?=\s|$)/u)?.[0]??text;
          body.append(p);
        }
        const refs=document.createElement("div");refs.className="case-refs";
        for(const e of item.evidence){
          if(!e.url?.startsWith("https://"))continue;
          const a=document.createElement("a");a.href=e.url;a.target="_blank";a.rel="noopener noreferrer";a.title=e.title;
          const host=a.hostname.replace(/^www\./,"");
          const names:Record<string,string>={"vov.vn":"VOV","nhandan.vn":"Nhân Dân","baogialai.com.vn":"Báo Gia Lai","new.baogialai.com.vn":"Báo Gia Lai","mps.gov.vn":"Bộ Công an","vietnamplus.vn":"VietnamPlus","tuoitre.vn":"Tuổi Trẻ"};
          const name=names[host]??host;
          const related=[...refs.querySelectorAll("a")].filter(r=>r.dataset.name===name);
          if(related.length===1)related[0].textContent=name+" (1)";
          a.dataset.name=name;a.textContent=related.length?name+" ("+(related.length+1)+")":name;
          refs.append(a);
        }
        const nav=document.createElement("div");nav.className="case-nav";
        const link=document.createElement("a");link.href="/vu-viec/"+caseId;link.textContent=vi?"Xem hồ sơ":"View case";nav.append(link);
        if(point){
          const add=document.createElement("a");
          add.href="/ghi-nhan?"+new URLSearchParams({observation:point.id,case:caseId});
          add.textContent=vi?"Bổ sung thông tin":"Add information";nav.append(add);
        }
        body.append(refs,nav);
      }catch{if(request===token){status.textContent=vi?"Không tải được hồ sơ.":"Could not load the case.";retry.hidden=false;retry.textContent=vi?"Thử lại":"Retry";}}
      return;
    }
    detail = null; state = demo() ? "demo" : id ? "loading" : "missing";
    render();
    if (demo() || !id) return;
    try {
      const result = cache.get(id) ?? await fetchFire(id);
      if (request !== token || current?.id !== id) return;
      detail = result?.id === id ? result : null; state = detail ? "ready" : "missing";
      if (detail) { if (cache.size >= 100) cache.delete(cache.keys().next().value!); cache.set(id, detail); }
    } catch { if (request !== token) return; state = "missing"; }
    render();
  }
  close.onclick = hide; retry.onclick = () => void load();
  box.addEventListener("pointerenter", () => window.clearTimeout(timer));
  box.addEventListener("pointerleave", () => { if (!pinned) timer = window.setTimeout(hide, 400); });
  document.addEventListener("keydown", event => { if (!box.hidden && event.key === "Escape") { event.stopPropagation(); hide(); } });
  map.addEventListener("pointerdown", event => { if (!box.contains(event.target as Node)) hide(); });
  const show: FireHover = (fire, _point, lock = false, group) => {
    if (pinned && !lock) return;
    if (!fire || (!lock && !fire.verified && !fire.incidentId)) { if (!pinned) { window.clearTimeout(timer); timer = window.setTimeout(hide, 400); } return; }
    window.clearTimeout(timer);
    if (group && group.length>1) {
      previousFocus=document.activeElement instanceof HTMLElement ? document.activeElement : null;
      pinned=true;
      choices=group;
      renderChoices();
      body.querySelector("button")?.focus({preventScroll:true});
      return;
    }
    if(choices.length)hide();
    box.setAttribute("aria-label","Chi tiết điểm nhiệt / Hotspot details");
    if (current && current.id === fire.id && current.pc?.key === fire.pc?.key && current.lat === fire.lat && current.lon === fire.lon) {
      if (lock) { pinned = true; close.focus({preventScroll: true}); }
      return;
    }
    previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    current = fire; pinned = lock; box.scrollTop = 0;
    void load();
    if (lock) close.focus({preventScroll: true});
  };
  return {show, hide, reconcile(fires: MapFire[], gps:UserLocation|null) {
    const moved=position?.lat!==gps?.lat || position?.lon!==gps?.lon;
    position=gps;
    if (choices.length) {
      const active=new Set(fires.map(identity));
      if (choices.some(p=>!active.has(identity(p)))) { hide(); return; }
      if (moved && !current) { renderChoices(); return; }
    }
    if (current && !fires.some(fire => current?.id ? fire.id === current.id : current?.pc ? fire.pc?.key===current.pc.key : fire.lat === current?.lat && fire.lon === current?.lon)) hide();
    else if (lastLang !== lang()) render();
    else if (moved && current && !current.incidentId) renderHotspotDistance(distance,position,current,lang());
  }};
}
