import {el,link,field,select,button,json,shell,time} from "../incidents/ui.ts";
import {incidentLabel} from "../incidents/status.ts";
import type {EvidenceState,FireKind} from "../../../shared/incidents.ts";
import "../incidents/style.css";
export async function startNotifications(root:HTMLElement) {
 const {main,message}=shell(root,"Theo dõi địa bàn");
 main.append(el("p","Thông báo hiện trong ứng dụng trên thiết bị này khi bạn mở trang. Đây là cập nhật hồ sơ, không thay thế cảnh báo khẩn cấp. Chưa gửi email hoặc thông báo nền.","case-muted"));
 try{
  const options=await json<{provinces:{code:string;name:string}[]}>("/api/incidents/options");
  const province=select("Địa bàn",options.provinces.map(p=>[p.code,p.name]),"52"),suspected=select("Nội dung",[["0","Xác minh và thu hồi xác minh"],["1","Thêm hồ sơ nghi vấn"]]);
  const consent=field("Tôi đồng ý nhận cập nhật địa bàn trên thiết bị này","consent","checkbox");consent.input.style.width="auto";
  const form=el("form",undefined,"case-card case-form"),submit=el("button","Đăng ký theo dõi");submit.type="submit";form.append(province.wrap,suspected.wrap,consent.wrap,submit);
  const content=el("section");main.append(form,button("Kiểm tra cập nhật",load),content);
  form.addEventListener("submit",async event=>{event.preventDefault();submit.disabled=true;try{await save(province.input.value,true,suspected.input.value==="1",consent.input.checked);await load();}catch(error){message.textContent=(error as Error).message;}finally{submit.disabled=false;}});
  async function save(province:string,active:boolean,include_suspected:boolean,consent:boolean) {
   await json("/api/subscriptions",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({province_code:province,active,include_suspected,consent})});
  }
  async function load(){
   try{
    const data=await json<{subscriptions:{province_code:string;include_suspected:number}[];items:{id:string;incident_id:string;title:string;kind:string;evidence_state:EvidenceState;fire_kind:FireKind;created_at:string}[]}>("/api/subscriptions");
    content.replaceChildren();message.textContent=data.subscriptions.length+" địa bàn đang theo dõi.";
    for(const s of data.subscriptions){const p=el("p",options.provinces.find(o=>o.code===s.province_code)?.name??s.province_code);p.append(button("Hủy theo dõi",async()=>{try{await save(s.province_code,false,!!s.include_suspected,false);await load();}catch(error){message.textContent=(error as Error).message;}}));content.append(p);}
    if(!data.items.length)content.append(el("p","Chưa có cập nhật mới kể từ khi đăng ký."));
    for(const item of data.items){const card=el("article",undefined,"case-card");card.append(link(item.title,"/vu-viec/"+item.incident_id),el("p",(item.kind==="revoked"?"Thu hồi xác minh · ":"")+incidentLabel(item.evidence_state,item.fire_kind)),el("p",time(item.created_at)));content.append(card);}
   }catch(error){message.textContent=(error as Error).message;}
  }
  await load();
 }catch(error){message.textContent=(error as Error).message;}
}
