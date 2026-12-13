import {el,button,json,link,time} from "../incidents/ui.ts";
import "./bell.css";

type Alert={province_code:string;name:string;n:number;latest:string;review:boolean};
type Feed={items:Alert[];pushKey:string|null};
const url="/api/ops/notifications";
const supported=()=>"serviceWorker" in navigator&&"PushManager" in window&&"Notification" in window;
async function configure(action:"status"|"enable"|"disable",device:PushSubscription){
  return json<{active:boolean}>(url,{method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({action,device:device.toJSON(),consent:action==="enable"})});
}

export function mountReviewBell(main:HTMLElement){
  const title=main.querySelector("h1")!,header=el("div",undefined,"ops-title");
  const box=el("section",undefined,"case-card ops-inbox"),items=el("div"),badge=el("span"),feedback=el("p",undefined,"case-muted");
  const bell=button("",()=>{
    box.hidden=!box.hidden;
    bell.setAttribute("aria-expanded",String(!box.hidden));
    if(!box.hidden)void refresh();
  });
  bell.className="ops-bell";
  bell.innerHTML='<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 9a6 6 0 0 0-12 0c0 5-2 6-3 8h18c-1-2-3-3-3-8M10 20a2.5 2.5 0 0 0 4 0M12 2v1"/></svg>';
  badge.hidden=true;badge.setAttribute("aria-hidden","true");bell.append(badge);
  box.id="review-inbox";box.hidden=new URLSearchParams(location.search).get("alerts")!=="1";
  bell.setAttribute("aria-controls",box.id);bell.setAttribute("aria-expanded",String(!box.hidden));
  bell.setAttribute("aria-label","Thông báo kiểm lâm");bell.title="Ghi nhận điểm nhiệt chờ duyệt";
  feedback.setAttribute("role","status");
  const level=el("h2","Ghi nhận điểm nhiệt chờ duyệt");
  level.setAttribute("aria-live","polite");
  title.before(header);header.append(title,bell);header.after(box);
  box.addEventListener("keydown",e=>{if(e.key==="Escape"){box.hidden=true;bell.setAttribute("aria-expanded","false");bell.focus();}});
  let key:string|null=null,active=false,checked=false,busy=false,seq=0;
  const toggle=button("Bật thông báo trình duyệt",async()=>{
    if(!key||busy)return;
    busy=true;toggle.disabled=true;
    try{
      if(!active&&await Notification.requestPermission()!=="granted"){
        feedback.textContent="Trình duyệt chưa cho phép thông báo. Bạn vẫn xem được chuông tại đây.";return;
      }
      await navigator.serviceWorker.register("/sw.js");
      const manager=(await navigator.serviceWorker.ready).pushManager;
      let device=await manager.getSubscription();
      if(!active&&!device)device=await manager.subscribe({userVisibleOnly:true,applicationServerKey:key});
      // One browser subscription can serve both public and ranger channels.
      active=device?(await configure(active?"disable":"enable",device)).active:false;
      feedback.textContent=active?"Đã bật trên thiết bị này.":"Đã tắt thông báo kiểm lâm trên thiết bị này.";
    }catch{feedback.textContent="Chưa thay đổi được thông báo. Kiểm tra quyền trình duyệt và thử lại.";}
    finally{busy=false;drawToggle();}
  });
  function drawToggle(){
    toggle.textContent=active?"Tắt thông báo trình duyệt":"Bật thông báo trình duyệt";
    toggle.hidden=!supported()||!key;
    toggle.disabled=busy||!checked;
  }
  toggle.hidden=true;box.append(level,items,toggle,feedback);
  async function refresh(){
    const revision=++seq;
    try{
      const feed=await json<Feed>(url,{redirect:"error"});
      if(revision!==seq)return;
      const n=feed.items.reduce((sum,r)=>sum+r.n,0);
      bell.setAttribute("aria-label","Thông báo kiểm lâm · "+n+" ghi nhận chờ duyệt");
      badge.textContent=n>99?"99+":String(n);badge.hidden=!n;
      level.textContent="Ghi nhận điểm nhiệt chờ duyệt · "+n;
      items.replaceChildren();
      if(!n)items.append(el("p","Chưa có ghi nhận điểm nhiệt cần xử lý.","case-muted"));
      for(const row of feed.items){
        const line=el("div",undefined,"ops-alert-row"),summary=el("div");
        summary.append(el("strong",row.name+" · "+row.n+" ghi nhận"),el("small","Mới nhất lúc "+time(row.latest),"case-muted"));
        line.append(summary,row.review?link("Vào duyệt →","/kiem-lam/duyet?hotspots=1&province="+row.province_code):el("small","Cần người có quyền duyệt tại địa bàn","case-muted"));
        items.append(line);
      }
      key=feed.pushKey;drawToggle();
      if(!key||!supported()){
        feedback.textContent="Chưa hỗ trợ thông báo trình duyệt trên thiết bị này. Chuông vẫn được cập nhật.";return;
      }
      if(!box.hidden&&!checked&&!busy){
        const sw=await navigator.serviceWorker.getRegistration();
        const device=await sw?.pushManager.getSubscription();
        const enabled=device?(await configure("status",device)).active:false;
        if(revision!==seq)return;
        active=enabled;checked=true;drawToggle();
      }
    }catch{
      if(revision!==seq)return;
      items.replaceChildren(el("p","Chưa tải được thông báo. Vui lòng thử lại."));
      level.textContent="Ghi nhận điểm nhiệt chờ duyệt";
      badge.hidden=true;bell.setAttribute("aria-label","Không tải được thông báo kiểm lâm");
    }
  }
  window.addEventListener("review-refresh",refresh);
  navigator.serviceWorker?.addEventListener("message",event=>{if(event.data?.kind==="review-refresh")void refresh();});
  document.addEventListener("visibilitychange",()=>{if(!document.hidden)void refresh();});
  window.setInterval(()=>{if(!document.hidden)void refresh();},30000);
  void refresh();
}
