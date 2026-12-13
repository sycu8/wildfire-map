import {button,el,field,json,link,select,time} from "../incidents/ui.ts";
import {post} from "./page.ts";
const flags:Record<string,string>={place:"rà địa danh",unread:"chưa đọc được bài",topic:"rà chủ đề",shared:"cùng bài với đầu mối khác",date:"rà ngày đăng",time_scope:"lệch ngày hoặc địa bàn vệ tinh"};
type Lead={decision?:"approved"|"recheck";seq?:number;locality?:string;findings?:string;next_step?:string;start_day?:string;
  candidate_lat?:number|null;candidate_lon?:number|null;candidate_time?:string;public_case?:string|null;flags?:string;checked_sources?:number;hosts?:number;id:string;province_code:string;province:string;day:string;place:string;note:string;detection_id:string|null;
  lat:number|null;lon:number|null;near_built_up:number|null;acq_datetime_utc:string;
  sources:Array<{title:string;url:string}>};

export function pressPanel(parent:HTMLElement,province:string,admin:boolean,regions:{code:string;name:string}[],roles:(role:string)=>boolean,open:(id:string)=>Promise<void>){
  const panel=el("details",undefined,"case-card review"),summary=el("summary","Tin cháy rừng chờ đối chiếu"),rows=el("div"),state=el("p");
  const year=select("Năm",[["","Từ năm 2021"],...Array.from({length:new Date().getFullYear()-2020},(_,i)=>[String(i+2021),String(i+2021)] as [string,string]).reverse()]);
  const scope=select("Phạm vi",admin?[["","Toàn quốc"],...regions.map(r=>[r.code,r.name] as [string,string])]:[[province,"Địa bàn đang chọn"]]);
  const more=button("Xem thêm",()=>load(true)),filters=el("div",undefined,"case-actions");
  const bucket=select("Nhóm hồ sơ",[["pending","Tất cả chờ đối chiếu"],["recheck","Vàng · Cần bổ sung"],["approved","Xanh · Đã duyệt theo nguồn"]]);
  filters.append(scope.wrap,year.wrap,bucket.wrap);
  panel.append(summary,el("p","Mỗi dòng là một đầu mối từ báo chí. Ngày và vị trí có thể chưa chính xác. Đọc bản gốc và kiểm tra trùng trước khi lập hồ sơ.","case-muted"),filters,state,rows,more);
  parent.append(panel); more.hidden=true;
  let offset=0,seq=0;
  async function load(append=false){
    const token=++seq;
    if(!append){offset=0;rows.replaceChildren();}
    more.hidden=true;state.textContent="Đang tải…";
    try{
      const query=new URLSearchParams({bucket:bucket.input.value,province:scope.input.value,year:year.input.value,offset:String(offset)});
      const data=await json<{total:number;items:Lead[]}>("/api/ops/press?"+query);
      if(token!==seq)return;
      state.textContent="";summary.textContent="Đối chiếu báo chí · "+bucket.input.selectedOptions[0].text+" · "+data.total;
      for(const l of data.items){
        const card=el("details",undefined,"case-card press-item");
        card.append(el("summary",(l.seq?"#"+l.seq+" · ":"")+(l.start_day||l.day).split("-").reverse().join("/")+" · "+(l.locality||l.place)+" · "+l.province+" · "+l.sources.length+" liên kết"+(l.detection_id?" · Có điểm đối chiếu":" · Chỉ có địa danh")),el("p",l.findings||l.note));
        if(l.next_step)card.append(el("p",l.next_step));
        if(l.candidate_time)card.append(el("p","Điểm thay thế chưa ghép · "+time(l.candidate_time)+" · "+l.candidate_lat+", "+l.candidate_lon));
        if(!l.decision&&l.checked_sources!=null){
          const alerts=(l.flags||"").split(",").map(k=>flags[k]).filter(Boolean);
          card.append(el("p","Rà tự động · Đọc được "+l.checked_sources+"/"+l.sources.length+" bài · "+l.hosts+" tên miền. "+(alerts.length?"Cần kiểm tra thêm · "+alerts.join(", "):"Chưa xác minh nội dung.")));
        }
        for(const s of l.sources){
          if(!s.url.startsWith("https://"))continue;
          const a=link(s.title,s.url);a.target="_blank";a.rel="noopener noreferrer";card.append(a,el("br"));
        }
        const use=el("input");use.type="checkbox";
        if(l.detection_id&&l.lat!=null){
          card.append(el("p","Điểm gợi ý · "+time(l.acq_datetime_utc)+" · "+l.lat+", "+l.lon+(l.near_built_up?" · Gần khu xây dựng, cần kiểm tra thêm.":"")));
        }else card.append(el("p","Chưa ghép được quan sát vệ tinh."));
        rows.append(card);
        if(l.decision==="approved"){
          if(l.public_case)card.append(link("Xem hồ sơ công khai","/vu-viec/"+l.public_case));
          continue;
        }
        if(l.province_code!==province||!(roles("officer")||roles("reviewer"))){
          card.append(el("p","Chỉ xem. Cần chọn địa bàn và có quyền tại tỉnh này để xử lý."));continue;
        }
        const form=el("div",undefined,"case-form");
        const lat=field("Vĩ độ đã kiểm tra","lat"),lon=field("Kinh độ đã kiểm tra","lon"),when=field("Thời gian xảy ra (giờ Việt Nam)","time","datetime-local");
        const reason=field("Căn cứ đối chiếu hoặc lý do loại","reason");
        lat.input.inputMode=lon.input.inputMode="decimal";
        const result=el("p");result.setAttribute("role","status");
        if(l.detection_id&&l.lat!=null){
          const label=el("label","Dùng vị trí và thời gian quan sát gợi ý","review-check");label.prepend(use);
          form.append(label);use.onchange=()=>{for(const f of [lat,lon,when])f.input.disabled=use.checked;};
        }
        const save=async(dismiss:boolean)=>{
          if(!reason.input.value.trim()){result.textContent="Hãy ghi lý do.";return;}
          if(!dismiss&&!use.checked&&(!when.input.value||!lat.input.value.trim()||!lon.input.value.trim())){result.textContent="Cần xác định thời gian và tọa độ thực tế.";return;}
          if(dismiss&&!window.confirm("Loại đầu mối này khỏi hàng chờ và lưu lý do vào nhật ký?"))return;
          create.disabled=discard.disabled=true;
          try{
            const common={lead_id:l.id,province_code:province,reason:reason.input.value};
            if(dismiss){await post("/api/ops/press/dismiss",common);await load();return;}
            const stamp=use.checked?l.acq_datetime_utc:when.input.value+":00+07:00";
            const item=await post<{id:string}>("/api/ops/incidents",{...common,title:"Ghi nhận tại "+l.place+" · "+l.day,
              observed_from:stamp,observed_to:stamp,lat:Number(lat.input.value),lon:Number(lon.input.value),observation_ids:use.checked?[l.detection_id]:[]});
            await open(item.id);
          }catch(e){result.textContent=(e as Error).message;}finally{create.disabled=discard.disabled=false;}
        };
        const create=button("Mở hồ sơ nội bộ",()=>save(false)),discard=button("Loại tin trùng hoặc không phù hợp",()=>save(true));
        form.append(lat.wrap,lon.wrap,when.wrap,reason.wrap,create,result);
        if(roles("reviewer"))form.append(discard);
        card.append(form);
      }
      offset+=data.items.length;more.hidden=offset>=data.total;
    }catch(e){state.textContent=(e as Error).message;}
  }
  bucket.input.onchange=year.input.onchange=scope.input.onchange=()=>void load();void load();
}
