import {el,field,button,json,select,time} from "../incidents/ui.ts";
import {post} from "../ops/page.ts";
export async function moderationPanel(container:HTMLElement,province:string) {
 const filter=select("Trạng thái",[["pending","Chờ duyệt"],["approved","Đã duyệt"],["rejected","Đã từ chối"],["withdrawn","Đã thu hồi"]]);
 const status=el("p"),body=el("div");status.setAttribute("role","status");
 const panel=el("section",undefined,"case-card");
 container.append(el("p","Chỉ duyệt nội dung và quyền riêng tư. Xác minh có cháy là quyết định riêng trong hồ sơ vụ việc."),filter.wrap,button("Tải lại",()=>show(0)),status,body);
 let sequence=0;
 filter.input.onchange=()=>void show(0);
 async function show(offset:number){
 const current=++sequence;
 try{
 body.replaceChildren();status.textContent="Đang tải…";
 const rows=await json<{items:{id:string;description:string;observed_at:string;lat:number;lon:number;state:string}[];more:boolean}>("/api/ops/reports?province="+province+"&state="+filter.input.value+"&offset="+offset);
 if(sequence!==current)return;
 panel.replaceChildren();body.append(panel);status.textContent="";
 if(offset)panel.append(button("Trang trước",()=>show(offset-50)));
 if(rows.more)panel.append(button("Trang tiếp",()=>show(offset+50)));
 if(!rows.items.length)panel.append(el("p","Chưa có ghi nhận."));
 for(const row of rows.items){
  const item=el("article",undefined,"review-item"),info=el("strong",time(row.observed_at)+" · "+row.lat+", "+row.lon);item.append(info,el("p",row.description),button("Xem và duyệt",async()=>{
   try{
    const report=await json<{id:string;version:number;description:string;state:string;incident_id:string|null;media:{id:string}[];possible_duplicates:{id:string}[]}>("/api/ops/reports/"+row.id);
    item.replaceChildren(info,el("p",report.description),el("p",report.possible_duplicates.length+" ghi nhận gần vị trí/thời gian: "+report.possible_duplicates.map(p=>p.id).join(", ")));
    for(const p of report.media){const image=el("img");image.src="/api/ops/reports/"+row.id+"/media/"+p.id;image.alt="Ảnh chờ duyệt";item.append(image);}
    const target=field("Mã hồ sơ có sẵn (để trống để tạo mới)","target","text",report.incident_id??""),title=field("Tên hồ sơ mới","title"),description=field("Nội dung cho phép công khai","public_description","text",report.description),reason=field("Lý do duyệt/từ chối/thu hồi","reason");
    const privacy=el("label","Tôi đã kiểm tra ảnh và nội dung, loại thông tin riêng tư không được phép công khai."),check=el("input");check.type="checkbox";privacy.append(check);
    if(report.state==="pending")item.append(target.wrap,title.wrap,description.wrap,privacy);
    if(["approved","pending"].includes(report.state))item.append(reason.wrap);
    if(report.incident_id)item.append(el("p","Mã hồ sơ "+report.incident_id));
    for(const [action,label] of [["approve","Duyệt nội dung"],["reject","Từ chối"],["withdraw","Thu hồi công khai"]]){
      if(action==="withdraw"?report.state!=="approved":report.state!=="pending")continue;
      const btn=button(label,async()=>{btn.disabled=true;try{
       const dest=action==="approve"&&target.input.value?await json<{version:number}>("/api/ops/incidents/"+encodeURIComponent(target.input.value)):null;
       await post("/api/ops/reports/"+row.id,{action,version:report.version,reason:reason.input.value,title:title.input.value,incident_id:target.input.value||null,incident_version:dest?.version,public_description:description.input.value,privacy_reviewed:check.checked});
       await show(0);status.textContent="Đã lưu quyết định và ghi nhật ký.";
      }catch(error){status.textContent=(error as Error).message;}finally{btn.disabled=false;}});
      item.append(btn);
    }
   }catch(error){status.textContent=(error as Error).message;}
  }));panel.append(item);
 }
 }catch(error){status.textContent=(error as Error).message;}
 }
 await show(0);
}
