import {mountInvitation} from "./invite-panel.ts";
import type {FirePoint} from "./parse.ts";
import type {mountPcccr} from "./pcccr.ts";
import {inviteId,nearbyPoints} from "./nearby-invite.ts";
import {vnDay,type CrossPoint} from "../../shared/pcccr.ts";
import { ALERT_RADIUS_KM, nearbyFires, readNearby, type UserLocation } from "./nearby.ts";

export function mountLocation(root: HTMLElement, lang:()=> "vi"|"en", onPosition:(point:UserLocation|null, center:boolean)=>void, source:()=>ReturnType<typeof mountPcccr>|undefined, view:(point:FirePoint)=>void, demo:boolean, onLocal:(fires:FirePoint[])=>void) {
  const button=root.querySelector<HTMLButtonElement>('[data-testid="locate-me"]')!;
  const clear=root.querySelector<HTMLButtonElement>('[data-testid="clear-location"]')!;
  const status=root.querySelector<HTMLElement>('[data-testid="location-status"]')!;
  const focus=status.querySelector<HTMLButtonElement>(".near-focus")!;
  const exit=status.querySelector<HTMLButtonElement>(".near-exit")!;
  const caption=focus.querySelector("span")!,total=focus.querySelector("strong")!;
  const alert=root.querySelector<HTMLElement>('[data-testid="nearby-alert"]')!;
  const title=alert.querySelector<HTMLElement>("h2")!;
  const message=alert.querySelector<HTMLElement>("p")!;
  const close=alert.querySelector<HTMLButtonElement>("button")!;
  const call=alert.querySelector<HTMLAnchorElement>("a")!;
  root.querySelector(".stage")!.append(alert);
  const invite=mountInvitation(alert,lang,view);
  let passes:CrossPoint[]=[];
  let eligible=new Map<string,string|null>();
  let position:UserLocation|null=null, watch:number|null=null, timer:number|null=null, abort:AbortController|null=null;
  let feed:Awaited<ReturnType<typeof readNearby>>|null=null;
  let waiting=true;
  let state="idle", dismissed="", active=0;
  const vi=()=>lang()==="vi";
  const label=(v:string,e:string)=>vi()?v:e;
  function render() {
    const enabled = position !== null;
    const now=Date.now(),days=source()?.passes()??[];
    const recent=(t:string)=>Date.parse(t)>=now-86400000&&Date.parse(t)<=now;
    const spots=demo?[]:(feed?.passes??[...days.flatMap(d=>d.points),...passes]).filter(p=>recent(p.time));
    const complete=!!feed?.passes||[vnDay(now),vnDay(now-86400000)].every(day=>days.some(d=>d.day===day));
    const nearby=position?nearbyPoints(feed?.fires.filter(p=>recent(p.time))??[],spots):[];
    const reliable=!!position&&complete&&!!feed&&!feed.incomplete&&position.lat>=6.5&&position.lat<=23.5&&position.lon>=102&&position.lon<=117.5&&position.accuracy<=1000;
    button.innerHTML='<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="6"/><path d="M12 2v4m0 12v4M2 12h4m12 0h4"/>'+(enabled?'<circle cx="12" cy="12" r="2" fill="currentColor"/>':'<path d="M3 3l18 18"/>')+'</svg>';
    button.setAttribute('aria-label',label(enabled?"Tắt định vị":"Bật định vị",enabled?"Stop location":"Enable location"));
    button.title=button.getAttribute('aria-label')!+(position?" · GPS ±"+Math.round(position.accuracy)+" m":"");
    if(position)button.setAttribute("aria-description","GPS ±"+Math.round(position.accuracy)+" m");
    else button.removeAttribute("aria-description");
    button.dataset.active=String(enabled);
    button.setAttribute('aria-pressed',String(enabled));
    button.setAttribute('aria-busy',String(state==='asking'));
    clear.textContent=label("Tắt định vị","Stop location");
    clear.hidden=true;
    close.textContent=label("Đóng","Close");
    call.textContent=label("Gọi 114","Call 114");
    const hits=position ? nearbyFires(position,nearby,now):[];
    const inside=hits.filter(h=>h.distance<=ALERT_RADIUS_KM).map(h=>h.fire);
    onLocal(inside);
    const hit=hits[0];
    const key=hit ? (inviteId(hit.fire)||[hit.fire.lat,hit.fire.lon,hit.fire.time].join(":")):"";
    status.hidden=state==="idle";
    focus.disabled=!position;
    focus.title=position?label("Xem các điểm nhiệt quanh tôi trên bản đồ","Show nearby hotspots on the map"):"";
    exit.setAttribute("aria-label",label("Thoát chế độ Quanh tôi","Exit nearby view"));
    let heading="",value="";
    if(state==="asking")heading=label("Đang định vị…","Locating…");
    else if(state==="error")heading=label("Không lấy được vị trí. Kiểm tra GPS.","Location unavailable. Check GPS.");
    else if(position){
      heading=label("Quanh tôi","Near me")+" · "+ALERT_RADIUS_KM+" km · "+label("24 giờ","24 h");
      // The alert also covers GPS uncertainty. Never count a point outside the radius.
      const count=inside.length;
      if(waiting)value=label("Đang tải…","Loading…");
      else if(position.accuracy>1000||(!count&&hit))value=label("GPS chưa rõ","Low GPS accuracy");
      else if(!reliable)value=label("Chưa đủ dữ liệu","Data incomplete");
      else value=count+label(" điểm nhiệt",count===1?" hotspot":" hotspots");
    }
    if(caption.textContent!==heading)caption.textContent=heading;
    if(total.textContent!==value)total.textContent=value;
    if(!hit || !position) {
      alert.hidden=true;
      invite(null,[],eligible);
      dismissed="";
      return;
    }
    title.textContent=label("Điểm nhiệt gần bạn","Nearby heat detection");
    const km=hit.distance.toFixed(1);
    const uncertain=hit.distance+position.accuracy/1000>ALERT_RADIUS_KM;
    const detection=hit.fire.verified?label("Điểm nhiệt có tin liên quan, chưa xác minh","Hotspot with related news, unconfirmed"):label("Điểm nhiệt vệ tinh (chưa xác nhận cháy)","Satellite heat detection (unconfirmed fire)");
    message.textContent=label(`${detection}, cách khoảng ${km} km${uncertain?" (có sai số GPS)":""}. Nếu có khói, lửa hoặc lệnh sơ tán, hãy di dời đến nơi an toàn theo hướng dẫn của cơ quan chức năng. Gọi 114 nếu khẩn cấp. Không chờ cảnh báo trên bản đồ.${!feed||feed.incomplete?" Dữ liệu chưa đầy đủ.":""}`,`${detection}, about ${km} km away${uncertain?" (GPS uncertainty)":""}. If there is smoke, fire or an evacuation order, move to safety following official instructions. Call 114 in an emergency. Do not wait for map alerts.${!feed||feed.incomplete?" Data incomplete.":""}`);
    alert.hidden=dismissed===key;
    close.onclick=()=>{dismissed=key;alert.hidden=true;invite(null,[],eligible);};
    invite(position,hits,eligible);
    if(!alert.querySelector<HTMLElement>(".near-invite")!.hidden){
      message.textContent=label("Chưa xác nhận cháy. Không đến gần để kiểm tra. Nếu khẩn cấp, gọi 114.","Fire unconfirmed. Do not approach. In an emergency call 114.")+
        (!feed||feed.incomplete?label(" Dữ liệu chưa đầy đủ."," Data incomplete."):"");
    }
  }
  async function refresh() {
    abort?.abort();
    const controller=new AbortController();abort=controller;
    const candidates=demo?null:fetch("/api/incidents/reportable",{cache:"no-store",signal:controller.signal})
      .then(async r=>{
        if(!r.ok)throw Error();
        const data=await r.json() as {items:{id:string;incident:string|null}[];pcccr?:CrossPoint[]};
        const ids=new Map(data.items.map(row=>[row.id,row.incident]));
        const points=data.pcccr??[];
        for(const p of points)ids.set("pcccr:"+p.key,p.incident??null);
        return {ids,points};
      }).catch(()=>null);
    try { const result=await readNearby(controller.signal); if(!controller.signal.aborted)feed=result; }
    catch {if(!controller.signal.aborted)feed=null;}
    if(!controller.signal.aborted)waiting=false;
    // Show the safety notice immediately, without waiting for moderation eligibility.
    if(!controller.signal.aborted&&!eligible.size)render();
    const result=await candidates;
    if(!controller.signal.aborted){
      eligible=result?.ids??new Map();passes=result?.points??[];render();
    }
  }
  function stop() {
    active++;eligible.clear();passes=[];
    if(watch!==null)navigator.geolocation.clearWatch(watch);
    if(timer!==null)window.clearInterval(timer);
    abort?.abort();watch=null;timer=null;position=null;feed=null;waiting=true;dismissed="";state="idle";
    onPosition(null,false);render();
  }
  const preferenceKey="firetrace-location-preference";
  function preference() { try { return localStorage.getItem(preferenceKey); } catch { return null; } }
  function remember(value:string) { try { localStorage.setItem(preferenceKey,value); } catch { /* storage restricted */ } }
  clear.onclick=()=>{ remember("off"); stop(); };
  function start(automatic=false) {
    if(position){onPosition(position,true);void refresh();return;}
    if(watch!==null)return;
    if(!navigator.geolocation){state=automatic?"idle":"error";render();return;}
    remember("asked");
    state="asking";render();
    const token=++active;
    watch=navigator.geolocation.watchPosition(p=>{
      if(token!==active)return;
      const first=!position;
      position={lat:p.coords.latitude,lon:p.coords.longitude,accuracy:p.coords.accuracy};
      remember("on");
      state="active";onPosition(position,first);render();
      if(first){void refresh();timer=window.setInterval(()=>{if(!document.hidden)void refresh()},300000);}
    },()=>{
      if(token!==active)return;
      stop();state=automatic?"idle":"error";render();
    },{enableHighAccuracy:true,maximumAge:10000,timeout:15000});
    render();
  }
  button.onclick=()=>{if(watch!==null){remember("off");stop();}else start();};
  window.addEventListener("pagehide",stop);
  window.addEventListener("pageshow",event=>{if(event.persisted&&preference()==="on"&&watch===null)start(true)});
  document.addEventListener("visibilitychange",()=>{if(position&&!document.hidden)void refresh()});
  render();
  const saved=preference();
  if(saved===null) start(true);
  else if(saved==="on" && navigator.permissions) {
    // Resume only an existing browser grant; never reprompt after a denial or explicit stop.
    void navigator.permissions.query({name:"geolocation"}).then(result=>{
      if(result.state==="granted" && preference()==="on" && watch===null) start(true);
    }).catch(()=>{});
  }
  return render;
}
