import type {FirePoint} from "./parse.ts";
import type {nearbyFires,UserLocation} from "./nearby.ts";
import {inviteId,history,invitations,pickInvite,saveHistory,type Invite} from "./nearby-invite.ts";
import {categoryIcon} from "./reports/categories.ts";
import {incidentTypes,type IncidentType} from "../../shared/incidents.ts";
import {metric} from "./usage.ts";

export function mountInvitation(alert:HTMLElement, lang:()=>"vi"|"en", view:(point:FirePoint)=>void) {
  const panel=document.createElement("section");
  panel.className="near-invite";panel.hidden=true;panel.dataset.testid="near-invite";
  panel.innerHTML=`<p class="near-prompt"></p><p class="near-meta"></p>
    <div class="near-actions"><button type="button" class="near-share"></button><button type="button" class="near-view"></button></div>
    <section class="near-types" hidden></section>
    <div class="near-dismiss"><button type="button"></button><button type="button"></button></div>`;
  alert.append(panel);
  const ask=panel.querySelector<HTMLElement>(".near-prompt")!,meta=panel.querySelector<HTMLElement>(".near-meta")!;
  const types=panel.querySelector<HTMLElement>(".near-types")!;
  const [share,map,skip,mute]=panel.querySelectorAll("button");
  let current:Invite|undefined, shown=false,expanded=false, lastLang="";
  const label=(vi:string,en:string)=>lang()==="vi"?vi:en;
  function reset(){
    observer.unobserve(panel);
    current=undefined;shown=false;expanded=false;panel.hidden=true;types.replaceChildren();
  }
  function dismiss(){
    reset();
    alert.querySelector<HTMLButtonElement>(":scope > div > button")!.click();
  }
  map.onclick=()=>{if(current){const {fire}=current.hit;dismiss();view(fire)}};
  skip.onclick=dismiss;
  mute.onclick=()=>{
    const data=history(Date.now());
    data.until=Date.now()+86400000;saveHistory(data);dismiss();
  };
  const paint=()=>{
    if(!current)return;
    const {fire,distance}=current.hit;
    const minutes=Math.max(1,Math.floor((Date.now()-Date.parse(fire.time))/60000));
    const age=minutes<60?minutes+label(" phút trước"," min ago"):Math.floor(minutes/60)+label(" giờ trước"," h ago");
    const approx=distance<0.1?label("Dưới 100 m","Under 100 m"):label("Cách khoảng ","About ")+distance.toLocaleString(lang(),{minimumFractionDigits:1,maximumFractionDigits:1})+" km";
    meta.textContent=[approx,age,fire.pc?"PCCCR · VT "+fire.pc.satellite:fire.satellite].filter(Boolean).join(" · ");
    ask.textContent=expanded?label("Bạn đã quan sát thấy gì?","What did you observe?"):label("Bạn có thông tin về điểm nhiệt này?","Do you know about this hotspot?");
    share.textContent=expanded?label("Quay lại","Back"):label("Tôi có thông tin","Share what I know");
    share.setAttribute("aria-expanded",String(expanded));
    map.textContent=label("Xem trên bản đồ","View on map");
    skip.textContent=label("Bỏ qua","Skip");
    mute.textContent=label("Tạm ẩn 24 giờ","Mute requests for 24 h");
    types.hidden=!expanded;
    if(!expanded||lastLang===lang()&&types.childElementCount)return;
    lastLang=lang();
    types.replaceChildren();
    for(const key of Object.keys(categoryIcon) as IncidentType[]){
      const a=document.createElement("a");
      a.textContent=categoryIcon[key]+" "+incidentTypes[key][lang()==="vi"?0:1];
      a.href="/ghi-nhan?"+new URLSearchParams(fire.id?{observation:fire.id}:{pcccr:String(fire.pc!.key)})+"#nearby="+key;
      types.append(a);
    }
  };
  share.onclick=()=>{
    expanded=!expanded;
    if(expanded)metric("near_open");
    paint();types.querySelector("a")?.focus({preventScroll:true});
    alert.scrollTop=0;
  };

  // Count only a visible request, not GPS refreshes, language changes or hidden tabs.
  const observer=new IntersectionObserver(entries=>{
    if(!current||shown||document.hidden||!entries.at(-1)?.isIntersecting)return;
    const now=Date.now(),data=history(now);
    if(!pickInvite([current],data,now)){reset();return}
    data.seen.push({at:now,keys:current.keys});
    if(!saveHistory(data)){reset();return}
    shown=true;metric("near_prompt");
  });
  return (point:UserLocation|null,hits:ReturnType<typeof nearbyFires>,eligible:Map<string,string|null>)=>{
    if(!point||alert.hidden||document.hidden){reset();return}
    const now=Date.now(),data=history(now);
    const groups=invitations(point,hits,eligible,now);
    if(current){
      const same=groups.find(g=>inviteId(g.hit.fire)===inviteId(current!.hit.fire));
      if(!same||data.until>now||data.sent.some(s=>same.keys.includes(s.key)))reset();
      else current=same;
    }
    if(!current){
      current=pickInvite(groups,data,now);
      if(current)observer.observe(panel);
    }
    if(!current)return;
    panel.hidden=false;paint();
  };
}
