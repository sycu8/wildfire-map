import { nearbyFires, readNearby, type UserLocation } from "./nearby.ts";

export function mountLocation(root: HTMLElement, lang:()=> "vi"|"en", onPosition:(point:UserLocation|null, center:boolean)=>void) {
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
    }
    if(!hit || !position) {
      alert.hidden=true;
      dismissed="";
      return;
    }
    title.textContent=label("Cảnh báo cháy gần bạn","Nearby fire warning");
    const km=hit.distance.toFixed(1);
    const uncertain=hit.distance>5 || hit.distance+position.accuracy/1000>5;
    const detection=hit.fire.verified?label("Điểm cháy có báo cáo xác nhận","Reported fire"):label("Điểm nhiệt vệ tinh (chưa xác nhận cháy)","Satellite heat detection (unconfirmed fire)");
    message.textContent=label(`${detection}, cách khoảng ${km} km${uncertain?" (có sai số GPS)":""}. Nếu có khói, lửa hoặc lệnh sơ tán, hãy di dời đến nơi an toàn theo hướng dẫn của cơ quan chức năng. Gọi 114 nếu khẩn cấp. Không chờ cảnh báo trên bản đồ.${feed?.incomplete?" Dữ liệu chưa đầy đủ.":""}`,`${detection}, about ${km} km away${uncertain?" (GPS uncertainty)":""}. If there is smoke, fire or an evacuation order, move to safety following official instructions. Call 114 in an emergency. Do not wait for map alerts.${feed?.incomplete?" Data incomplete.":""}`);
    alert.hidden=dismissed===key;
    close.onclick=()=>{dismissed=key;alert.hidden=true;};
  }
  async function refresh() {
    abort?.abort();
    const controller=new AbortController();abort=controller;
    try { const result=await readNearby(controller.signal); if(!controller.signal.aborted)feed=result; }
    catch {if(!controller.signal.aborted)feed=null;}
    if(!controller.signal.aborted)render();
  }
  function stop() {
    active++;
    if(watch!==null)navigator.geolocation.clearWatch(watch);
    if(timer!==null)window.clearInterval(timer);
    abort?.abort();watch=null;timer=null;position=null;feed=null;dismissed="";state="idle";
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
