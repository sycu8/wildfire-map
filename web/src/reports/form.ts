import {el,field,button,json,shell,time,link} from "../incidents/ui.ts";
import {validIncidentType} from "../../../shared/incidents.ts";
import {rememberReport} from "../nearby-invite.ts";
import {categoryPicker} from "./categories.ts";
import "../incidents/style.css";
type Turnstile={render(node:HTMLElement,options:Record<string,unknown>):string;reset(id:string):void};
declare global {interface Window {turnstile?:Turnstile}}
export async function startReport(root:HTMLElement,id?:string) {
 const caseId=id?null:new URLSearchParams(location.search).get("case");
 const params=new URLSearchParams(location.search);
 const pcccr=id?null:params.get("pcccr");
 const observation=id?null:pcccr!==null?"pcccr:"+pcccr:params.get("observation");
 const {main,message}=shell(root,id?"Ghi nhận đã duyệt":observation!==null?"Xác minh điểm nhiệt":"Gửi ghi nhận hiện trường");
 if(id){
  try{
   const data=await json<{description:string;observed_at:string;lat:number;lon:number;incident_id:string;media:{id:string}[]}>("/api/reports/"+id);
   const card=el("article",undefined,"case-card");card.append(el("p",data.description),el("p",time(data.observed_at)+" · "+data.lat.toFixed(5)+", "+data.lon.toFixed(5)),el("p","Nội dung đã qua duyệt; kết luận có cháy được ghi riêng trong hồ sơ."),link("Xem hồ sơ vụ việc","/vu-viec/"+data.incident_id));
   for(const photo of data.media){const img=el("img");img.src="/api/report-media/"+photo.id;img.alt="Ảnh hiện trường do cộng đồng gửi, đã qua duyệt";img.loading="lazy";card.append(img);}main.append(card);
  }catch(error){message.textContent=(error as Error).message;}return;
 }
 main.classList.add("report-page");
 const history=el("details",undefined,"case-card"),list=el("div");
 history.append(el("summary","Ghi nhận của tôi trên trình duyệt này"),el("p","Xóa dữ liệu trình duyệt sẽ làm mất quyền tra cứu các ghi nhận chưa công khai.","case-muted"),list);
 main.append(history);
 function receipts(){
  list.replaceChildren();
  try{
   for(const key of Object.keys(localStorage).filter(k=>/^firetrace-report-[a-f0-9-]{36}$/.test(k)).reverse()){
    const code=key.slice("firetrace-report-".length),secret=localStorage.getItem(key);
    if(!secret)continue;
    const row=el("p","Mã "+code.slice(0,8)+" · "),state=el("span");
    row.append(state,button("Xem trạng thái",async()=>{
     try{
      const data=await json<{state:string;observed_at:string}>("/api/reports/"+code+"/status",{headers:{"X-Receipt-Token":secret}});
      state.textContent=time(data.observed_at)+" · "+({pending:"Chờ duyệt",approved:"Đã duyệt nội dung",rejected:"Không được duyệt",withdrawn:"Đã thu hồi"} as Record<string,string>)[data.state]+" ";
     }catch{state.textContent="Chưa thể tra cứu. ";}
    }));list.append(row);
   }
   if(!list.childElementCount)list.append(el("p","Chưa có mã ghi nhận trên thiết bị này."));
  }catch{list.textContent="Trình duyệt đang chặn lưu mã tra cứu.";}
 }
 receipts();
 const config=await json<{enabled:boolean;sitekey:string|null}>("/api/reports/config").catch(()=>null);
 if(!config?.enabled||!config.sitekey){message.textContent="Chức năng gửi ghi nhận chưa mở. Vui lòng quay lại sau.";return;}
 main.insertBefore(el("p","Chỉ gửi khi bạn đang ở nơi an toàn. Ghi nhận sẽ được kiểm duyệt trước khi công khai. Việc duyệt nội dung chưa xác nhận có cháy. Hiện nhóm duyệt đang thí điểm ở Gia Lai. Ghi nhận ngoài tỉnh có thể chờ lâu hơn.","case-muted"),history);
 const form=el("form",undefined,"case-card report-form"),lat=field("Vĩ độ","lat","number"),lon=field("Kinh độ","lon","number");
 lat.input.step=lon.input.step="any";lat.input.required=lon.input.required=true;
 const observed=field("Thời gian quan sát (giờ Việt Nam)","observed_at","datetime-local");observed.input.required=true;
 const desc=el("label","Bạn nhìn thấy gì?"),description=el("textarea");description.name="description";description.maxLength=2000;description.required=true;desc.append(description);
 const photo=field("Tối đa 3 ảnh JPEG, PNG hoặc WebP; mỗi ảnh ≤ 5 MB","photos","file");photo.input.accept="image/jpeg,image/png,image/webp";photo.input.multiple=true;
 const turn=el("div"),submit=el("button","Gửi để duyệt");submit.type="submit";submit.disabled=true;
 let token="",widget="",requestId=crypto.randomUUID(),receipt=crypto.randomUUID()+crypto.randomUUID();
 function section(number:string,title:string){
  const group=el("section"),h=el("h2");h.append(el("span",number),title);group.append(h);form.append(group);return group;
 }
 const place=section("1","Vị trí và thời gian"),pair=el("div",undefined,"report-pair"),feedback=el("p",undefined,"case-muted");
 feedback.setAttribute("role","status");
 lat.input.placeholder="Ví dụ 13.9833";lon.input.placeholder="Ví dụ 108.0000";
 if(observation===null)observed.input.value=new Date(Date.now()+7*3600000).toISOString().slice(0,16);
 const locate=button("Dùng vị trí hiện tại",()=>{
  const failed=()=>{feedback.textContent="Không lấy được vị trí. Bạn có thể nhập tọa độ bên dưới.";locate.disabled=false;};
  if(!navigator.geolocation)return failed();
  locate.disabled=true;feedback.textContent="Đang lấy vị trí…";
  navigator.geolocation.getCurrentPosition(p=>{
   lat.input.value=p.coords.latitude.toFixed(6);lon.input.value=p.coords.longitude.toFixed(6);
   feedback.textContent="Độ chính xác khoảng "+Math.round(p.coords.accuracy)+" m. Hãy sửa nếu đây không phải nơi bạn quan sát.";locate.disabled=false;
  },failed,{timeout:10000});
 });
 pair.append(lat.wrap,lon.wrap);
 if(observation!==null){
  message.textContent="Đang lấy tọa độ điểm nhiệt…";
  try{
   if(pcccr!==null?(!/^[1-9][0-9]{0,15}$/.test(pcccr)||caseId!==null||params.has("observation")):!/^[a-zA-Z0-9_-]{1,160}$/.test(observation))throw Error();
   if(caseId&&!/^[a-zA-Z0-9_-]{1,96}$/.test(caseId))throw Error();
   const selected=caseId?(await json<import("../../../shared/incidents.ts").IncidentDetail>("/api/incidents/"+caseId)).observations.find(p=>p.id===observation):null;
   if(caseId&&!selected)throw Error();
   const source=pcccr?(await json<{pcccr:import("../../../shared/pcccr.ts").CrossPoint[]}>("/api/incidents/reportable")).pcccr.find(p=>String(p.key)===pcccr):null;
   if(pcccr&&!source)throw Error();
   const point=source?{...source,id:"pcccr:"+source.key,time_utc:source.time}:selected?{...selected,time_utc:selected.time}:await json<{id:string;lat:number;lon:number;time_utc:string}>("/api/fire/"+encodeURIComponent(observation));
   if(point.id!==observation||!Number.isFinite(point.lat)||!Number.isFinite(point.lon))throw Error();
   lat.input.value=String(point.lat);lon.input.value=String(point.lon);
   lat.input.readOnly=lon.input.readOnly=true;
   message.textContent="";
   place.append(el("p",(source?"PCCCR · VT "+source.satellite+" · "+(source.wgs84?"Tọa độ WGS84":"Vị trí xấp xỉ")+" · ":"Tọa độ lấy từ điểm bạn đã chọn. ")+"Vệ tinh ghi nhận lúc "+time(point.time_utc)+".","case-muted"),
     pair,link("Ghi nhận tại vị trí khác","/ghi-nhan"),observed.wrap);
   observed.wrap.firstChild!.textContent="Bạn quan sát lúc nào? (giờ Việt Nam)";
  }catch{
   message.textContent=pcccr!==null?"Điểm PCCCR đã quá 24 giờ hoặc không còn khả dụng. Hãy chọn lại trên bản đồ.":"Không lấy được tọa độ điểm nhiệt. Hãy chọn lại điểm trên bản đồ hoặc gửi ghi nhận riêng.";
   main.insertBefore(link("Gửi ghi nhận riêng","/ghi-nhan"),history);return;
  }
 }else place.append(el("p","Nhập tọa độ nơi xảy ra sự việc hoặc dùng GPS nếu bạn đang ở đó.","case-muted"),locate,feedback,pair,observed.wrap);
 const details=section("2","Thông tin hiện trường"),count=el("small","0 / 2.000","case-muted");
 description.placeholder="Ví dụ, có khói xám phía sau đồi, gần đường vào làng…";
 description.oninput=()=>count.textContent=description.value.length+" / 2.000";
 photo.wrap.firstChild!.textContent="Ảnh hiện trường (không bắt buộc)";
 const previews=el("div",undefined,"report-previews"),warn=el("p");
 warn.setAttribute("role","alert");let files:File[]=[],urls:string[]=[];
 function preview(){
  urls.forEach(url=>URL.revokeObjectURL(url));urls=[];previews.replaceChildren();
  files.forEach((f,i)=>{
   const card=el("div"),img=el("img");img.src=URL.createObjectURL(f);urls.push(img.src);img.alt=f.name;
   card.append(img,button("Bỏ ảnh "+(i+1),()=>{files.splice(i,1);warn.textContent="";preview();}));previews.append(card);
  });
 }
 photo.input.onchange=()=>{
  const next=files.concat(Array.from(photo.input.files??[]));photo.input.value="";
  if(next.length>3||next.some(f=>!["image/jpeg","image/png","image/webp"].includes(f.type)||!f.size||f.size>5*1024*1024)){
   warn.textContent="Chưa thêm ảnh. Chọn tối đa 3 ảnh JPEG, PNG hoặc WebP, mỗi ảnh không quá 5 MB.";return;
  }
  files=next;warn.textContent="";preview();
 };
 const nearbyType=observation?new URLSearchParams(location.hash.slice(1)).get("nearby"):null;
 const fromInvitation=validIncidentType(nearbyType);
 details.append(categoryPicker(fromInvitation?nearbyType:"unknown"),desc,count,photo.wrap,el("p","Tối đa 3 ảnh JPEG, PNG hoặc WebP, mỗi ảnh tối đa 5 MB. Tránh để lộ khuôn mặt, biển số và thông tin cá nhân.","case-muted"),warn,previews);
 const footer=section("3","Kiểm tra và gửi");footer.className="report-footer";
 const hint=el("p","Hoàn tất xác thực để mở nút gửi.","case-muted");
 footer.append(el("p","Sau khi duyệt và công khai hồ sơ, người khác có thể xem vị trí, thời gian, mô tả và ảnh đã duyệt."),turn,hint,message,submit);
 form.append(footer);main.insertBefore(form,history);
 const script=el("script");script.src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";script.async=true;
 script.onload=()=>{widget=window.turnstile!.render(turn,{sitekey:config.sitekey,action:"firetrace_report",size:turn.clientWidth<300||Math.min(innerWidth,innerHeight)<370?"compact":"flexible","error-callback":()=>{token="";submit.disabled=true;hint.textContent="Không thể xác thực. Hãy thử lại.";},callback:(value:string)=>{hint.textContent="Đã xác thực.";token=value;submit.disabled=false;},"expired-callback":()=>{hint.textContent="Vui lòng xác thực lại.";token="";submit.disabled=true;}});};
 script.onerror=()=>message.textContent="Không tải được bước xác thực. Vui lòng thử lại.";document.head.append(script);
 form.addEventListener("submit",async event=>{
  event.preventDefault();submit.disabled=true;message.textContent="Đang gửi ghi nhận…";
  try{
   const data=new FormData(form);if(pcccr)data.set("pcccr_id",pcccr);else if(observation)data.set("observation_id",observation);if(observation&&caseId)data.set("case_id",caseId);data.delete("photos");files.forEach(f=>data.append("photos",f));data.set("observed_at",new Date(observed.input.value+":00+07:00").toISOString());
   data.set("cf-turnstile-response",token);data.set("request_id",requestId);data.set("receipt_token",receipt);
   const result=await json<{id:string}>("/api/reports",{method:"POST",body:data});
   metric("submitted");
   if(observation)rememberReport(observation);
   if(fromInvitation)metric("near_sent");
   let saved=true;
   try{localStorage.setItem("firetrace-report-"+result.id,receipt);}catch{saved=false;}
   message.textContent="Đã nhận ghi nhận "+result.id.slice(0,8)+". Đang chờ duyệt, chưa công khai."+(saved?"":" Trình duyệt không lưu được mã tra cứu.");
   form.replaceWith(message);files=[];preview();receipts();history.open=true;main.append(link("Gửi ghi nhận khác","/ghi-nhan"));message.scrollIntoView();
  }catch(error){message.textContent=(error as Error).message;token="";if(widget)window.turnstile?.reset(widget);}
  finally{submit.disabled=!token;}
 });
}

import {metric} from "../usage.ts";
