import {incidentTypes,type IncidentDetail,type IncidentType} from "../../../shared/incidents.ts";
import {button,el,field,json,link,select,time} from "../incidents/ui.ts";
import {post} from "./page.ts";

import {unpack,vnDay,contains,type Warnings} from "../../../shared/pcccr.ts";
type Lead={rank:number;recent:boolean;signals:{lat:number;lon:number;time:string;passes:number;reports:number;forest:number;urban:number;linked:number};id:string;start:string;detection_count:number;stories:{title:string;url:string}[]};
type Preview={incident_id?:string;suggested_type:IncidentType;stories:Lead["stories"];items:{id:string;time:string;lat:number;lon:number;satellite:string}[]};
type Open=(id:string)=>Promise<void>;
function source(title:string,url:string) {
  const a=link(title,url);a.target="_blank";a.rel="noopener noreferrer";return a;
}
function check(label:string,checked=false) {
  const wrap=el("label",undefined,"review-check"),input=el("input");
  input.type="checkbox";input.checked=checked;wrap.append(input,document.createTextNode(label));return {wrap,input};
}

export async function queue(parent:HTMLElement,province:string,open:Open,prefill:string|null){
  const base="/api/ops/review?province="+encodeURIComponent(province);
  const section=el("section",undefined,"case-card review"),preview=el("div"),status=el("p"),rows=el("details");
  status.setAttribute("role","status");
  section.append(el("h2","Điểm nhiệt chờ xem xét"),status,preview,rows);parent.append(section);
  let sequence=0;
  async function choose(query:string){
    const seq=++sequence;
    status.textContent="Đang đối chiếu…";preview.replaceChildren();
    try{
      const result=await json<Preview>(base+"&"+query);
      if(seq!==sequence||!section.isConnected)return;
      if(result.incident_id){await open(result.incident_id);return;}
      const {items,stories,suggested_type}=result;
      rows.open=false;
      status.textContent="Gợi ý · "+incidentTypes[suggested_type][0]+" · "+items.length+" quan sát. Kiểm tra từng điểm trước khi gom.";
      const picks=el("details"),choices=items.map(p=>({...check(p.satellite+" · "+time(p.time)+" · "+p.lat+", "+p.lon,true),id:p.id}));
      picks.append(el("summary","Xem và chọn quan sát"),...choices.map(c=>c.wrap));
      const title=field("Tên hồ sơ","review-title","text","Ghi nhận ngày "+time(items[0].time).split(" (")[0]);
      const feedback=el("p");feedback.setAttribute("role","status");
      const create=button("Mở hồ sơ để xác minh",async()=>{
        const ids=choices.filter(c=>c.input.checked).map(c=>c.id);
        if(!ids.length){feedback.textContent="Chọn ít nhất một quan sát.";return;}
        create.disabled=true;
        try{
          const item=await post<{id:string}>("/api/ops/incidents",{province_code:province,title:title.input.value,reason:"Đối chiếu quan sát vệ tinh",observation_ids:ids,observed_from:items[0].time,observed_to:items[0].time});
          await open(item.id);
        }catch(e){feedback.textContent=(e as Error).message;}finally{create.disabled=false;}
      });
      preview.append(picks,...stories.map(s=>source(s.title,s.url)),title.wrap,create,feedback);
      section.scrollIntoView({block:"start"});
    }catch(e){status.textContent=(e as Error).message;}
  }
  if(prefill)await choose("observation="+encodeURIComponent(prefill));
  if(!section.isConnected)return;
  const day=vnDay(Date.now());
  const [data,warning]=await Promise.all([json<{items:Lead[]}>(base),
    fetch("/api/pcccr/warnings/"+day,{signal:AbortSignal.timeout(3500)}).then(async r=>r.ok?unpack(await r.json()):undefined).catch(()=>undefined)]);
  if(!section.isConnected)return;
  function priority(lead:Lead,warning?:Warnings){
    const s=lead.signals;
    const level=warning?.day===day&&vnDay(Date.parse(s.time))===day?
      warning.regions.features.find(f=>contains(f.geometry.coordinates,s.lon,s.lat))?.properties.level:undefined;
    const score=lead.rank+(level==="V"?5:level==="IV"?3:level?1:0);
    const why=[lead.recent?"24 giờ qua":"",s.reports?s.reports+" ghi nhận":"",level?"PCCCR cùng ngày cấp "+level:"",
      s.linked?"Có điểm PCCCR":"",s.forest?"Trong rừng":"",s.passes+" lượt vệ tinh",s.urban?"Gần khu xây dựng":""
    ].filter(Boolean).join(" · ");
    return {lead,score,why};
  }
  const count=data.items.filter(i=>i.stories.length).length;
  rows.append(el("summary","Cụm ưu tiên · "+data.items.length+" nhóm, "+count+" có tin đối chiếu"));
  rows.open=!prefill;
  rows.append(el("p","Ưu tiên tín hiệu mới và ghi nhận hiện trường. Cấp PCCCR áp dụng tại điểm mới nhất cùng ngày. Thứ tự này chỉ hỗ trợ chọn việc.","case-muted"));
  for(const {lead,why} of data.items.map(l=>priority(l,warning)).sort((a,b)=>b.score-a.score)){
    const description=lead.stories.length?lead.stories.length+" tin · "+lead.stories[0].title:"Cụm vệ tinh";
    rows.append(button(description+" · "+lead.detection_count+" quan sát · "+time(lead.start),()=>choose("event="+encodeURIComponent(lead.id))),el("p",why,"case-muted"));
  }
}

export function decision(item:IncidentDetail,open:Open){
  const card=el("section",undefined,"case-card review");
  const type=select("Phân loại",Object.entries(incidentTypes).map(([key,names])=>[key,names[0]]));
  const note=field("Ghi chú và lý do kết luận","review-note");
  const status=el("p");status.setAttribute("role","status");
  const sources=el("fieldset");
  sources.append(el("legend","Chọn căn cứ đã kiểm tra"));
  const checks=item.evidence.map(e=>{
    const c=check(({news:"Báo chí",report:"Cộng đồng",field:"Biên bản kiểm tra",document:"Cơ quan chức năng"})[e.kind]??e.kind);
    c.input.disabled=!e.url;
    sources.append(c.wrap,e.url?source(e.title,e.url):el("span",e.title+" · thiếu liên kết"));
    return {...c,id:e.id};
  });
  if(!checks.length)sources.append(el("p","Chưa có căn cứ. Thêm tài liệu ở bên dưới."));
  const attest=check("Tôi đã kiểm tra nguồn gốc, tính độc lập, thời gian, địa điểm và loại vụ việc.");
  const actions=el("div",undefined,"case-actions");
  const submit=async(action:string)=>{
    if(!note.input.value.trim()){status.textContent="Nhập lý do để lưu vào nhật ký.";note.input.focus();return;}
    if(action==="verify"&&(type.input.value==="unknown"||!attest.input.checked)){
      status.textContent="Chọn loại cụ thể và xác nhận đã đối chiếu căn cứ.";return;
    }
    verify.disabled=insufficient.disabled=true;
    try{
      await post("/api/ops/incidents/"+item.id+"/actions",{action,version:item.version,incident_type:type.input.value,reason:note.input.value,reviewed_sources:attest.input.checked,evidence_refs:checks.filter(c=>c.input.checked).map(c=>c.id)});
      await open(item.id);
    }catch(e){status.textContent=(e as Error).message;}finally{verify.disabled=insufficient.disabled=false;}
  };
  const verify=button("Xác minh",()=>submit("verify")),insufficient=button("Chưa đủ căn cứ",()=>submit("insufficient"));
  actions.append(insufficient,verify);
  card.append(el("h2","Xác minh điểm nhiệt"),el("p","Gợi ý máy · "+incidentTypes[item.suggested_type??"unknown"][0]+" · "+item.observation_count+" quan sát","case-muted"),
    type.wrap,el("p","Cần thông báo chính thức, biên bản kiểm tra hoặc hai nguồn độc lập. Tin đăng lại chỉ tính một lần."),sources,note.wrap,attest.wrap,actions,status);
  return card;
}
