import {el,field,button,json,shell,time,link} from "../incidents/ui.ts";
import "../incidents/style.css";
type Turnstile={render(node:HTMLElement,options:Record<string,unknown>):string;reset(id:string):void};
declare global {interface Window {turnstile?:Turnstile}}
export async function startReport(root:HTMLElement,id?:string) {
 const {main,message}=shell(root,id?"Ghi nhận đã duyệt":"Gửi ghi nhận hiện trường");
 if(id){
  try{
   const data=await json<{description:string;observed_at:string;lat:number;lon:number;incident_id:string;media:{id:string}[]}>("/api/reports/"+id);
   const card=el("article",undefined,"case-card");card.append(el("p",data.description),el("p",time(data.observed_at)+" · "+data.lat.toFixed(5)+", "+data.lon.toFixed(5)),el("p","Nội dung đã qua duyệt; kết luận có cháy được ghi riêng trong hồ sơ."),link("Xem hồ sơ vụ việc","/vu-viec/"+data.incident_id));
   for(const photo of data.media){const img=el("img");img.src="/api/report-media/"+photo.id;img.alt="Ảnh hiện trường do cộng đồng gửi, đã qua duyệt";img.loading="lazy";card.append(img);}main.append(card);
  }catch(error){message.textContent=(error as Error).message;}return;
 }
 const config=await json<{enabled:boolean;sitekey:string|null}>("/api/reports/config").catch(()=>null);
 if(!config?.enabled||!config.sitekey){message.textContent="Chức năng gửi ghi nhận chưa mở. Vui lòng quay lại sau.";return;}
 main.append(el("p","Chỉ ghi nhận khi bạn đang ở nơi an toàn. Ghi nhận sẽ được duyệt trước khi công khai. Không gửi ảnh chứa mặt người, biển số hoặc thông tin riêng tư nếu chưa được phép.","case-muted"));
 const form=el("form",undefined,"case-card case-form"),lat=field("Vĩ độ","lat","number"),lon=field("Kinh độ","lon","number");
 lat.input.step=lon.input.step="any";lat.input.required=lon.input.required=true;
 const observed=field("Thời gian quan sát (giờ Việt Nam)","observed_at","datetime-local");observed.input.required=true;
 const desc=el("label","Bạn nhìn thấy gì?"),description=el("textarea");description.name="description";description.maxLength=2000;description.required=true;desc.append(description);
 const photo=field("Tối đa 3 ảnh JPEG, PNG hoặc WebP; mỗi ảnh ≤ 5 MB","photos","file");photo.input.accept="image/jpeg,image/png,image/webp";photo.input.multiple=true;
 const turn=el("div"),submit=el("button","Gửi để duyệt");submit.type="submit";submit.disabled=true;
 let token="",widget="",requestId=crypto.randomUUID(),receipt=crypto.randomUUID()+crypto.randomUUID();
 const locate=button("Lấy vị trí hiện tại",()=>{navigator.geolocation?.getCurrentPosition(p=>{lat.input.value=p.coords.latitude.toFixed(6);lon.input.value=p.coords.longitude.toFixed(6);message.textContent="Đã điền vị trí. Bạn có thể chỉnh sửa trước khi gửi.";},()=>message.textContent="Không lấy được vị trí. Hãy nhập tọa độ.",{timeout:10000});});
 form.append(lat.wrap,lon.wrap,locate,observed.wrap,desc,photo.wrap,turn,submit);main.append(form);
 const script=el("script");script.src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";script.async=true;
 script.onload=()=>{widget=window.turnstile!.render(turn,{sitekey:config.sitekey,action:"firetrace_report",callback:(value:string)=>{token=value;submit.disabled=false;},"expired-callback":()=>{token="";submit.disabled=true;}});};
 script.onerror=()=>message.textContent="Không tải được bước xác thực. Vui lòng thử lại.";document.head.append(script);
 form.addEventListener("submit",async event=>{
  event.preventDefault();submit.disabled=true;message.textContent="Đang gửi ghi nhận…";
  try{
   const files=[...(photo.input.files??[])];if(files.length>3||files.some(f=>f.size>5*1024*1024))throw new Error("Chỉ nhận tối đa 3 ảnh, mỗi ảnh không quá 5 MB.");
   const data=new FormData(form);data.set("observed_at",new Date(observed.input.value+":00+07:00").toISOString());
   data.set("cf-turnstile-response",token);data.set("request_id",requestId);data.set("receipt_token",receipt);
   const result=await json<{id:string}>("/api/reports",{method:"POST",body:data});
   localStorage.setItem("firetrace-report-"+result.id,receipt);
   message.textContent="Đã nhận ghi nhận "+result.id+". Đang chờ duyệt, chưa công khai.";
   const status=button("Kiểm tra trạng thái ghi nhận",async()=>{try{const latest=await json<{state:string}>("/api/reports/"+result.id+"/status",{headers:{"X-Receipt-Token":receipt}});message.textContent=({pending:"Đang chờ duyệt",approved:"Đã duyệt nội dung",rejected:"Không được duyệt",withdrawn:"Đã thu hồi công khai"} as Record<string,string>)[latest.state]??latest.state;}catch(error){message.textContent=(error as Error).message;}});
   main.append(status);form.hidden=true;
  }catch(error){message.textContent=(error as Error).message;token="";if(widget)window.turnstile?.reset(widget);}
  finally{submit.disabled=!token;}
 });
}
