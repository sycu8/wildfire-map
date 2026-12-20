import { track } from "../tracking.ts";
import {el,link,field,select,button,json,shell,time} from "../incidents/ui.ts";
import {incidentLabel} from "../incidents/status.ts";
import type {EvidenceState,FireKind} from "../../../shared/incidents.ts";
import "../incidents/style.css";
export async function startNotifications(root:HTMLElement) {
 const {main,message}=shell(root,"Theo dõi địa bàn");
 main.append(el("p","Chọn toàn tỉnh hoặc một xã, phường trong mỗi tỉnh. Đăng ký lại cùng tỉnh sẽ thay lựa chọn trước. Bạn có thể bật thông báo trình duyệt sau khi đăng ký. Cập nhật hồ sơ không thay thế cảnh báo khẩn cấp.","case-muted"));
 try{
  const options=await json<{provinces:{code:string;name:string}[]}>("/api/incidents/options");
  const province=select("Địa bàn",options.provinces.map(p=>[p.code,p.name]),"52"),suspected=select("Nội dung",[["0","Xác minh và thu hồi xác minh"],["1","Thêm hồ sơ nghi vấn"]]);
  const commune=select("Xã, phường",[["","Toàn tỉnh / thành phố"]]);
  async function localities(){
   const code=province.input.value;
   commune.input.replaceChildren(new Option("Toàn tỉnh / thành phố",""));commune.input.disabled=true;
   try{
    const {communes}=await json<{communes:string[]}>("/api/subscriptions?province="+code);
    if(code!==province.input.value)return;
    for(const name of communes)commune.input.add(new Option(name,name));
   }catch{message.textContent="Chưa tải được danh sách xã, phường.";}
   finally{if(code===province.input.value)commune.input.disabled=false;}
  }
  province.input.onchange=()=>void localities();await localities();
  const consent=field("Tôi đồng ý nhận cập nhật địa bàn trên thiết bị này","consent","checkbox");consent.input.style.width="auto";
  const form=el("form",undefined,"case-card case-form"),submit=el("button","Đăng ký theo dõi");submit.type="submit";form.append(province.wrap,commune.wrap,suspected.wrap,consent.wrap,submit);
  const content=el("section");main.append(form,button("Kiểm tra cập nhật",load),content);
  form.addEventListener("submit",async event=>{event.preventDefault();if(submit.disabled)return;submit.disabled=true;try{await save(province.input.value,true,suspected.input.value==="1",consent.input.checked);await load();}catch(error){message.textContent=(error as Error).message;}finally{submit.disabled=false;}});
  async function save(province:string,active:boolean,include_suspected:boolean,consent:boolean) {
   const result=await json<{ok:boolean;activated?:boolean}>("/api/subscriptions",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({province_code:province,commune:active?commune.input.value:null,active,include_suspected,consent})});
   if(active && result?.ok && result.activated===true)track({event:"alert_subscribe"});
  }
  async function load(){
   try{
    const data=await json<{pushKey?:string;push?:boolean;subscriptions:{province_code:string;commune:string|null;include_suspected:number}[];items:{id:string;incident_id:string;title:string;kind:string;evidence_state:EvidenceState;fire_kind:FireKind;created_at:string}[]}>("/api/subscriptions");
    content.replaceChildren();message.textContent=data.subscriptions.length+" địa bàn đang theo dõi.";
    if(data.pushKey&&data.subscriptions.length){
     const supported="serviceWorker" in navigator&&"PushManager" in window&&"Notification" in window;
     const push=button(data.push?"Tắt thông báo trình duyệt":"Bật thông báo trình duyệt",async()=>{
      push.disabled=true;
      try{
       if(!data.push&&(!supported||await Notification.requestPermission()!=="granted"))throw Error("Chưa có quyền thông báo. Bạn vẫn xem được cập nhật tại đây.");
       const post=(body:unknown)=>json("/api/subscriptions",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
       if(data.push){
        await post({push:false});
        // The same browser subscription may still be used for private ranger alerts.
        // The server removes just this public feed's endpoint.
       }else{
        const sw=await navigator.serviceWorker.register("/sw.js");
        const manager=sw.active?sw.pushManager:(await navigator.serviceWorker.ready).pushManager;
        const device=await manager.subscribe({userVisibleOnly:true,applicationServerKey:data.pushKey!});
        await post({push:true,consent:true,device:device.toJSON()});
       }
       await load();
      }catch(error){message.textContent=error instanceof Error&&error.name==="Error"?error.message:"Không đổi được thông báo. Hãy kiểm tra quyền trình duyệt và thử lại.";}
      finally{push.disabled=false;}
     });
     const box=el("section",undefined,"case-card");
     box.append(el("h2","Thông báo trên thiết bị"),el("p","Áp dụng cho các địa bàn đang theo dõi trên trình duyệt này. Phiên theo dõi kéo dài tối đa 90 ngày."));
     if(supported||data.push)box.append(push);else box.append(el("p","Trình duyệt này chưa hỗ trợ nhận thông báo nền."));
     content.append(box);
    }
    for(const s of data.subscriptions){const p=el("p",options.provinces.find(o=>o.code===s.province_code)?.name??s.province_code);p.append((s.commune?" · "+s.commune:"")+" · "+(s.include_suspected?"Gồm nghi vấn":"Xác minh và thu hồi")+" ",button("Hủy theo dõi",async()=>{try{await save(s.province_code,false,!!s.include_suspected,false);await load();}catch(error){message.textContent=(error as Error).message;}}));content.append(p);}
    if(!data.items.length)content.append(el("p","Chưa có cập nhật mới kể từ khi đăng ký."));
    for(const item of data.items){const card=el("article",undefined,"case-card");card.append(link(item.title,"/vu-viec/"+item.incident_id),el("p",(item.kind==="revoked"?"Thu hồi xác minh · ":"")+incidentLabel(item.evidence_state,item.fire_kind)),el("p",time(item.created_at)));content.append(card);}
   }catch(error){message.textContent=(error as Error).message;}
  }
  await load();
 }catch(error){message.textContent=(error as Error).message;}
}
