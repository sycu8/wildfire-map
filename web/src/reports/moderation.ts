import {el,field,button,json,select,time} from "../incidents/ui.ts";
import {categoryLabel} from "./categories.ts";
import {post} from "../ops/page.ts";
export async function moderationPanel(container:HTMLElement,province:string) {
 const filter=select("Trạng thái",[["pending","Chờ duyệt"],["approved","Đã duyệt"],["rejected","Đã từ chối"],["withdrawn","Đã thu hồi"]]);
 const params=new URLSearchParams(location.search);
 const source=select("Nguồn ghi nhận",[["all","Tất cả ghi nhận"],["hotspots","Từ điểm nhiệt"]],params.get("hotspots")==="1"?"hotspots":"all");
 let focus=params.get("province")===province?params.get("report"):null;
 const status=el("p"),body=el("div");status.setAttribute("role","status");
 const panel=el("section",undefined,"case-card");
 container.append(el("p","Chỉ duyệt nội dung và quyền riêng tư. Xác minh có cháy là quyết định riêng trong hồ sơ vụ việc."),filter.wrap,source.wrap,button("Tải lại",()=>show(0)),status,body);
 let sequence=0;
 filter.input.onchange=source.input.onchange=()=>{focus=null;void show(0);};
 async function show(offset:number){
 const current=++sequence;
 try{
 body.replaceChildren();status.textContent="Đang tải…";
 const targetReport=focus;
 const rows=await json<{items:{id:string;description:string;observed_at:string;lat:number;lon:number;reported_type:string;state:string}[];more:boolean}>("/api/ops/reports?province="+province+"&state="+filter.input.value+"&offset="+offset+(source.input.value==="hotspots"?"&hotspots=1":"")+(targetReport?"&report="+encodeURIComponent(targetReport):""));
 if(sequence!==current)return;
 panel.replaceChildren();body.append(panel);status.textContent="";
 if(targetReport){
  focus=null;
  panel.append(button("Xem danh sách chờ duyệt",()=>show(0)));
  if(!rows.items.length)status.textContent="Ghi nhận này đã được xử lý hoặc không còn trong hàng chờ.";
 }
 if(offset)panel.append(button("Trang trước",()=>show(offset-50)));
 if(rows.more)panel.append(button("Trang tiếp",()=>show(offset+50)));
 if(!rows.items.length)panel.append(el("p","Chưa có ghi nhận."));
 for(const row of rows.items){
  const item=el("article",undefined,"review-item"),info=el("strong",time(row.observed_at)+" · "+row.lat+", "+row.lon);const category=el("p","Người gửi đề xuất · "+categoryLabel(row.reported_type));item.append(info,category,el("p",row.description),button("Xem và duyệt",async()=>{
   try{
    const report=await json<{id:string;version:number;description:string;state:string;observation_id:string|null;pcccr_id?:number;pcccr_satellite?:string;observation_incident:string|null;observation_time:string|null;incident_id:string|null;media:{id:string}[];possible_duplicates:{id:string}[]}>("/api/ops/reports/"+row.id);
    item.replaceChildren(info,category,el("p",report.description),el("p",report.possible_duplicates.length+" ghi nhận gần vị trí/thời gian: "+report.possible_duplicates.map(p=>p.id).join(", ")));
    if(report.pcccr_id)item.append(el("p","PCCCR · VT "+report.pcccr_satellite+" · #"+report.pcccr_id+" · "+time(report.observation_time!)));
    if(report.observation_id){
      const a=el("a","Xem điểm vệ tinh · "+(report.observation_time?time(report.observation_time):report.observation_id));
      a.href="/fire/"+encodeURIComponent(report.observation_id);a.target="_blank";a.rel="noopener";item.append(a);
    }
    for(const p of report.media){const image=el("img");image.src="/api/ops/reports/"+row.id+"/media/"+p.id;image.alt="Ảnh chờ duyệt";item.append(image);}
    const target=field("Mã hồ sơ có sẵn (để trống để tạo mới)","target","text",report.observation_incident??report.incident_id??""),title=field("Tên hồ sơ mới","title"),description=field("Nội dung cho phép công khai","public_description","text",report.description),reason=field("Lý do duyệt/từ chối/thu hồi","reason");
    const privacy=el("label","Tôi đã kiểm tra ảnh và nội dung, loại thông tin riêng tư không được phép công khai."),check=el("input");check.type="checkbox";privacy.append(check);
    if(report.state==="pending"){
      if(report.observation_id||report.pcccr_id&&report.observation_incident){
        if(report.observation_incident)item.append(el("p","Gắn vào hồ sơ của điểm nhiệt · "+report.observation_incident));
        else item.append(title.wrap);
      }else item.append(target.wrap,title.wrap);
      item.append(description.wrap,privacy);
    }
    if(["approved","pending"].includes(report.state))item.append(reason.wrap);
    if(report.incident_id)item.append(el("p","Mã hồ sơ "+report.incident_id));
    for(const [action,label] of [["approve","Duyệt nội dung"],["reject","Từ chối"],["withdraw","Thu hồi công khai"]]){
      if(action==="withdraw"?report.state!=="approved":report.state!=="pending")continue;
      const btn=button(label,async()=>{btn.disabled=true;try{
       const dest=action==="approve"&&target.input.value?await json<{version:number}>("/api/ops/incidents/"+encodeURIComponent(target.input.value)):null;
       await post("/api/ops/reports/"+row.id,{action,version:report.version,reason:reason.input.value,title:title.input.value,incident_id:target.input.value||null,incident_version:dest?.version,public_description:description.input.value,privacy_reviewed:check.checked});
       window.dispatchEvent(new Event("review-refresh"));
       await show(0);status.textContent="Đã lưu quyết định và ghi nhật ký.";
      }catch(error){status.textContent=(error as Error).message;}finally{btn.disabled=false;}});
      item.append(btn);
    }
   }catch(error){status.textContent=(error as Error).message;}
  }));panel.append(item);
  if(row.id===targetReport)item.querySelector("button")?.click();
 }
 }catch(error){status.textContent=(error as Error).message;}
 }
 await show(0);
}
