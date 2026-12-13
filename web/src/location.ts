import {forestLayer} from "../../shared/incidents.ts";
import {mapCases} from "./api.ts";
import {mergePoints,regionAt,type mountPcccr} from "./pcccr.ts";
import {vnDay} from "../../shared/pcccr.ts";
import { distanceKm, nearbyFires, readNearby, type UserLocation } from "./nearby.ts";

export function mountLocation(root: HTMLElement, lang:()=> "vi"|"en", onPosition:(point:UserLocation|null, center:boolean)=>void, source?:()=>ReturnType<typeof mountPcccr>|undefined) {
  const card=root.querySelector<HTMLDetailsElement>(".local-card");
  let localCases:Awaited<ReturnType<typeof mapCases>>|null=null;
  const button=root.querySelector<HTMLButtonElement>('[data-testid="locate-me"]')!;
  const clear=root.querySelector<HTMLButtonElement>('[data-testid="clear-location"]')!;
  const status=root.querySelector<HTMLElement>('[data-testid="location-status"]')!;
  const alert=root.querySelector<HTMLElement>('[data-testid="nearby-alert"]')!;
  const title=alert.querySelector<HTMLElement>("h2")!;
  const message=alert.querySelector<HTMLElement>("p")!;
  const close=alert.querySelector<HTMLButtonElement>("button")!;
  const call=alert.querySelector<HTMLAnchorElement>("a")!;
  let position:UserLocation|null=null, watch:number|null=null, timer:number|null=null, abort:AbortController|null=null;
  let feed:Awaited<ReturnType<typeof readNearby>>|null=null;
  let state="idle", dismissed="", active=0;
  const vi=()=>lang()==="vi";
  const label=(v:string,e:string)=>vi()?v:e;
  function render() {
    const enabled = position !== null;
    if(card){
      card.hidden=!position;
      if(position){
        const point=position,now=Date.now(),pc=source?.(),warning=pc?.current();
        const within=(p:{lat:number;lon:number})=>distanceKm(point,p)<=10;
        const recent=(t:string)=>Date.parse(t)>=now-86400000&&Date.parse(t)<=now;
        const days=pc?.passes()??[],complete=[vnDay(now),vnDay(now-86400000)].every(day=>days.some(d=>d.day===day));
        const spots=days.flatMap(d=>d.points).filter(p=>recent(p.time));
        const count=mergePoints(feed?.fires.filter(p=>recent(p.time))??[],spots).filter(within).length;
        const cases=localCases?.filter(within);
        const level=warning?regionAt(warning,point.lon,point.lat):"";
        card.querySelector("summary")!.textContent=label("Quanh tôi · 10 km · 24 giờ","Near me · 10 km · 24 hours");
        card.querySelector("p")!.textContent=[
          "FIRMS + PCCCR · "+(feed||spots.length?count:"—")+label(" điểm nhiệt"," hotspots"),
          label("Hồ sơ nghi vấn","Suspected cases")+" · "+(cases?.filter(c=>forestLayer(c)==="suspected").length??"—"),
          label("Cháy rừng theo nguồn","Source-reviewed cases")+" · "+(cases?.filter(c=>forestLayer(c)==="source").length??"—"),
          label("Cháy rừng đã xác minh thực địa","Field verified")+" · "+(cases?.filter(c=>forestLayer(c)==="verified").length??"—"),
          "PCCCR · "+vnDay(now)+" · "+(level||label("Chưa có cấp tại vị trí này","No level available here")),
          feed&&Number.isFinite(feed.latest)?label("Quan sát FIRMS mới nhất toàn quốc · ","Latest national FIRMS observation · ")+new Date(feed.latest).toLocaleString(vi()?"vi-VN":"en-GB",{timeZone:"Asia/Ho_Chi_Minh"})+" ICT":"",
          !complete||!cases||!feed||feed.incomplete||point.accuracy>1000?label("Thiếu dữ liệu hoặc vị trí chưa chính xác.","Partial data or uncertain location."):"",
          label("Chỉ tính hồ sơ công khai. Không có điểm chưa đảm bảo an toàn.","Only public cases counted. No detections does not guarantee safety.")
        ].filter(Boolean).join("\n");
        const [follow,report]=card.querySelectorAll("a");
        follow.textContent=label("Theo dõi địa bàn","Follow area");report.textContent=label("Gửi ghi nhận","Report");
      }else{
        card.open=false;card.querySelector("p")!.textContent="";
        status.replaceChildren();
      }
    }
    button.innerHTML='<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="6"/><path d="M12 2v4m0 12v4M2 12h4m12 0h4"/>'+(enabled?'<circle cx="12" cy="12" r="2" fill="currentColor"/>':'<path d="M3 3l18 18"/>')+'</svg>';
    button.setAttribute('aria-label',label(enabled?"Tắt định vị":"Bật định vị",enabled?"Stop location":"Enable location"));
    button.title=button.getAttribute('aria-label')!;
    button.dataset.active=String(enabled);
    button.setAttribute('aria-pressed',String(enabled));
    button.setAttribute('aria-busy',String(state==='asking'));
    clear.textContent=label("Tắt định vị","Stop location");
    clear.hidden=true;
    close.textContent=label("Đóng","Close");
    call.textContent=label("Gọi 114","Call 114");
    const hits=position && feed ? nearbyFires(position,feed.fires):[];
    const hit=hits[0];
    const key=hit ? (hit.fire.id||[hit.fire.lat,hit.fire.lon,hit.fire.time].join(":")):"";
    status.hidden=state==="idle";
    if(state==="asking") status.textContent=label("Đang xác định vị trí…","Locating…");
    else if(state==="error") status.textContent=label("Không lấy được vị trí. Kiểm tra quyền GPS.","Location unavailable. Check GPS permissions.");
    else if(position) {
      const accuracy=Math.round(position.accuracy);
      status.textContent=label(`GPS ±${accuracy} m · ${hit?"Có điểm nhiệt gần bạn":!feed||feed.incomplete||position.lat<6.5||position.lat>23.5||position.lon<102||position.lon>117.5||accuracy>1000?"Dữ liệu cảnh báo chưa đầy đủ":"Chưa phát hiện điểm nhiệt trong phạm vi 5 km (24 giờ qua)"}`,`GPS ±${accuracy} m · ${hit?"Nearby heat detection":!feed||feed.incomplete||position.lat<6.5||position.lat>23.5||position.lon<102||position.lon>117.5||accuracy>1000?"Alert data incomplete":"No detected heat within 5 km (past 24 hours)"}`);
      if(card){
        const open=document.createElement("button");
        open.type="button";open.className="open-local";open.textContent=label("Quanh tôi · 10 km","Near me · 10 km");
        status.append(" ",open);
      }
    }
    if(!hit || !position) {
      alert.hidden=true;
      dismissed="";
      return;
    }
    title.textContent=label("Điểm nhiệt gần bạn","Nearby heat detection");
    const km=hit.distance.toFixed(1);
    const uncertain=hit.distance>5 || hit.distance+position.accuracy/1000>5;
    const detection=hit.fire.verified?label("Điểm nhiệt có tin liên quan, chưa xác minh","Hotspot with related news, unconfirmed"):label("Điểm nhiệt vệ tinh (chưa xác nhận cháy)","Satellite heat detection (unconfirmed fire)");
    message.textContent=label(`${detection}, cách khoảng ${km} km${uncertain?" (có sai số GPS)":""}. Nếu có khói, lửa hoặc lệnh sơ tán, hãy di dời đến nơi an toàn theo hướng dẫn của cơ quan chức năng. Gọi 114 nếu khẩn cấp. Không chờ cảnh báo trên bản đồ.${feed?.incomplete?" Dữ liệu chưa đầy đủ.":""}`,`${detection}, about ${km} km away${uncertain?" (GPS uncertainty)":""}. If there is smoke, fire or an evacuation order, move to safety following official instructions. Call 114 in an emergency. Do not wait for map alerts.${feed?.incomplete?" Data incomplete.":""}`);
    alert.hidden=dismissed===key;
    close.onclick=()=>{dismissed=key;alert.hidden=true;};
  }
  async function refresh() {
    abort?.abort();
    const controller=new AbortController();abort=controller;
    void mapCases("24h",true,true,controller.signal).then(items=>{if(!controller.signal.aborted){localCases=items;render()}}).catch(()=>{if(!controller.signal.aborted){localCases=null;render()}});
    try { const result=await readNearby(controller.signal); if(!controller.signal.aborted)feed=result; }
    catch {if(!controller.signal.aborted)feed=null;}
    if(!controller.signal.aborted)render();
  }
  function stop() {
    active++;
    if(watch!==null)navigator.geolocation.clearWatch(watch);
    if(timer!==null)window.clearInterval(timer);
    abort?.abort();watch=null;timer=null;position=null;feed=null;localCases=null;dismissed="";state="idle";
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
      if(first){void refresh();timer=window.setInterval(()=>void refresh(),300000);}
    },()=>{
      if(token!==active)return;
      stop();state=automatic?"idle":"error";render();
    },{enableHighAccuracy:true,maximumAge:0,timeout:15000});
    render();
  }
  button.onclick=()=>{if(watch!==null){remember("off");stop();}else start();};
  window.addEventListener("pagehide",stop);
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
