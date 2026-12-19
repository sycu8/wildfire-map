import {button,el,field,json,link,select,time} from "../incidents/ui.ts";
type Visit={id:string;lat:number;lon:number;note:string;accuracy:number;recorded_at:string;actor:string;status:string};
export function visits(id:string,version:number,editable:boolean,reload:()=>Promise<void>){
 const box=el("section",undefined,"case-card"),path="/api/ops/incidents/"+encodeURIComponent(id)+"/visits";
 box.append(el("h3","Kiểm tra hiện trường"),el("p","Chỉ cán bộ và người duyệt trong địa bàn xem được ảnh và GPS. Đóng công việc không thay đổi kết luận cháy.","case-muted"));
 if(editable){
  const form=el("form",undefined,"case-form"),photo=field("Ảnh hiện trường · tối đa 5 MB","photo","file");
  photo.input.accept="image/jpeg,image/png,image/webp";photo.input.required=true;
  const note=field("Kết quả kiểm tra","note");note.input.required=true;note.input.maxLength=1000;
  const status=select("Tiến độ",[["in_progress","Đang xử lý"],["closed","Đã xử lý"]],"in_progress");
  const gps=el("p","Chưa lấy vị trí"),submit=el("button","Lưu kiểm tra"),message=el("p");
  message.setAttribute("role","status");submit.type="submit";submit.disabled=true;
  let position:GeolocationPosition|undefined;
  const locate=button("Lấy GPS hiện tại",()=>{
   if(!navigator.geolocation){gps.textContent="Thiết bị không hỗ trợ định vị.";return}
   position=undefined;submit.disabled=true;locate.disabled=true;gps.textContent="Đang định vị…";
   navigator.geolocation.getCurrentPosition(p=>{
    position=p;locate.disabled=false;submit.disabled=false;
    gps.textContent=p.coords.latitude.toFixed(5)+", "+p.coords.longitude.toFixed(5)+" · ±"+Math.ceil(p.coords.accuracy)+" m";
   },()=>{locate.disabled=false;gps.textContent="Chưa lấy được GPS. Kiểm tra quyền vị trí và thử lại."},{enableHighAccuracy:true,maximumAge:0,timeout:20000});
  });
  form.append(locate,gps,photo.wrap,note.wrap,status.wrap,submit,message);box.append(form);
  form.onsubmit=async event=>{
   event.preventDefault();
   if(!position||Math.abs(Date.now()-position.timestamp)>600000){gps.textContent="Vui lòng lấy lại GPS.";return}
   const file=photo.input.files?.[0];
   if(!file||file.size>5242880){message.textContent="Chọn ảnh tối đa 5 MB.";return}
   const data=new FormData(form);
   data.set("lat",String(position.coords.latitude));data.set("lon",String(position.coords.longitude));
   data.set("at",String(Math.round(position.timestamp)));data.set("accuracy",String(position.coords.accuracy));data.set("version",String(version));
   submit.disabled=locate.disabled=true;message.textContent="Đang lưu…";
   try{await json(path,{method:"POST",body:data});message.textContent="Đã lưu.";await reload()}
   catch(e){message.textContent=(e as Error).message;submit.disabled=locate.disabled=false}
  };
 }
 void json<Visit[]>(path).then(rows=>{
  for(const v of rows){
   const entry=el("details"),a=link("Xem ảnh nội bộ",path+"/"+v.id);a.target="_blank";a.rel="noopener noreferrer";
   entry.append(el("summary",time(v.recorded_at)+" · "+(v.status==="closed"?"Đã xử lý":"Đang xử lý")),
    el("p",v.actor+" · "+v.note),el("p",v.lat.toFixed(5)+", "+v.lon.toFixed(5)+" · ±"+Math.ceil(v.accuracy)+" m"),a);
   box.append(entry);
  }
 }).catch(()=>box.append(el("p","Chưa tải được lịch sử kiểm tra.")));
 return box;
}
