import type {IncidentDetail, IncidentSummary} from "../../../shared/incidents.ts";
import {forestLayer,incidentTypes,decisionLabel} from "../../../shared/incidents.ts";
import {comparison,openGuide} from "./comparison.ts";
import {trends} from "./trends.ts";
import {statusSymbol} from "./status.ts";
import {el,link,button,json,shell,time,select,field} from "./ui.ts";
import "./style.css";
export async function startIncidents(root: HTMLElement, id?: string) {
  const {main,message}=shell(root,id?"Hồ sơ vụ việc":"Tra cứu vụ việc");
  message.textContent="Đang tải hồ sơ…";
  try {
    if(id) { renderDetail(main,await json<IncidentDetail>("/api/incidents/"+encodeURIComponent(id)));message.textContent="";return; }
    const counts=el("section",undefined,"case-card press-stats");
    const current=el("p","Đang tải số hồ sơ…");
    const sources=el("details");
    counts.append(el("h2","Cháy rừng toàn quốc · 2025"),el("p","Cục Lâm nghiệp và Kiểm lâm ghi nhận 129 vụ từ đầu năm đến thời điểm công bố ngày 17/04/2025."),current,sources);
    sources.append(el("summary","Nguồn và cách tính"),el("p","Thiệt hại trên 150 ha theo công bố tháng 4."),
      link("Cục Lâm nghiệp và Kiểm lâm","https://vnforest.gov.vn/2025/04/17/phong-chay-rung-can-su-canh-giac-cua-tung-nguoi-dan/"),
      document.createTextNode(" · "),link("VOV, 19/04/2025","https://vov.vn/xa-hoi/ca-nuoc-ghi-nhan-129-vu-chay-rung-post1193203.vov"));
    const annual=el("p","Cả năm 2025 có 326,4 ha rừng bị cháy. ");
    annual.append(link("Cục Thống kê","https://www.nso.gov.vn/du-lieu-va-so-lieu-thong-ke/2026/01/lam-nghiep-viet-nam-nam-2025-va-trien-vong-nam-2026-tang-truong-on-dinh-chu-dong-ung-pho-rui-ro-thien-tai/"));
    const detail=el("p",undefined,"case-muted");
    sources.append(annual,detail,el("p","FireTrace đếm mỗi hồ sơ công khai đã duyệt một lần theo ngày bắt đầu, giờ Việt Nam. Một vụ có thể có nhiều điểm nhiệt. Bộ lọc chỉ áp dụng cho danh sách bên dưới.","case-muted"));
    main.append(counts,link("◆ Xem hồ sơ theo nguồn trên bản đồ · 5 năm","/?view=sources"));
    void json<Record<string,number>>("/api/incidents/statistics").then(s=>{
      current.textContent="Cùng kỳ, FireTrace có "+s.sourced_april+" hồ sơ duyệt theo nguồn và "+s.field_april+" vụ xác minh thực địa. Đây là phạm vi hồ sơ công khai của dự án.";
      detail.textContent="Cả năm 2025 · "+s.sourced_2025+" hồ sơ theo nguồn, "+s.field_2025+" vụ xác minh thực địa.";
      const total=el("p","Tất cả các năm · ");
      total.append(link("◆ "+s.sourced+" theo nguồn","/vu-viec?layer=source"),document.createTextNode(" · "),link("✓ "+s.field+" thực địa","/vu-viec?layer=verified"));
      counts.append(total);
    }).catch(()=>{current.textContent="Chưa tải được số hồ sơ FireTrace.";});
    const params=new URLSearchParams(location.search);
    const options=await json<{provinces:{code:string;name:string}[]}>("/api/incidents/options");
    trends(main,options.provinces,params.get("province")??"");
    main.append(openGuide());
    const province=select("Địa phương",[["","Tất cả"],...options.provinces.map(p=>[p.code,p.name] as [string,string])],params.get("province")??"");
    const state=select("Trạng thái",[["","Tất cả"],["layer:suspected","Nghi vấn cháy rừng"],["layer:source","Đã duyệt theo nguồn"],["layer:verified","Đã xác minh thực địa"],["confirmed","Tất cả kết luận đã xác minh"],["not_fire","Không phải cháy"],["insufficient","Chưa đủ căn cứ"]],params.has("layer")?"layer:"+params.get("layer"):params.get("state")??"");
    const category=select("Loại vụ việc",[["","Tất cả"],...Object.entries(incidentTypes).map(([value,names])=>[value,names[0]] as [string,string])],params.get("incident_type")??"");
    const from=field("Từ ngày","from","date",params.get("from")??""),to=field("Đến ngày","to","date",params.get("to")??"");
    const filters=el("form",undefined,"case-filters"),list=el("div",undefined,"case-list"),more=button("Xem thêm",()=>load(true));
    filters.append(province.wrap,state.wrap,category.wrap,from.wrap,to.wrap);const submit=el("button","Tra cứu");submit.type="submit";filters.append(submit);
    main.append(el("p","? Nghi vấn · ◆ Đã duyệt theo nguồn · ✓ Xác minh cháy rừng bằng biên bản thực địa","case-muted"),filters,list,more);
    let cursor: string|null=null, busy=false;
    async function load(append=false) {
      if(busy)return;busy=true;more.disabled=true;submit.disabled=true;
      try {
        const query=new URLSearchParams();if(province.input.value)query.set("province",province.input.value);
        if(category.input.value)query.set("incident_type",category.input.value);
        if(state.input.value.startsWith("layer:"))query.set("layer",state.input.value.slice(6));
        else if(state.input.value)query.set("state",state.input.value);
        if(from.input.value)query.set("from",from.input.value+"T00:00:00+07:00");
        if(to.input.value)query.set("to",to.input.value+"T23:59:59.999+07:00");
        if(append&&cursor)query.set("cursor",cursor);
        const page=await json<{items:IncidentSummary[];next_cursor:string|null}>("/api/incidents?"+query);
        if(!append)list.replaceChildren();
        for(const item of page.items){const card=el("article",undefined,"case-card");card.append(link(item.title,"/vu-viec/"+item.id),badge(item),el("p",item.observation_count+" quan sát vệ tinh · "+time(item.observed_from)));list.append(card);}
        cursor=page.next_cursor;more.hidden=!cursor;
        message.textContent=list.childElementCount?list.childElementCount+" hồ sơ đang hiển thị.":"Chưa có hồ sơ công khai phù hợp. Điều này không có nghĩa là không có cháy.";
      }catch(error){message.textContent=String((error as Error).message);}finally{busy=false;more.disabled=false;submit.disabled=false;}
    }
    filters.addEventListener("submit",event=>{event.preventDefault();void load();});
    await load();
  }catch(error){message.textContent=(error as Error).message;}
}
export function badge(item: Pick<IncidentSummary,"evidence_state"|"fire_kind"|"incident_type"|"source_day"|"field_verified">) {
  return el("p",(forestLayer(item)==="source"?"◆":statusSymbol(item.evidence_state))+" "+decisionLabel(item),"case-badge case-"+item.evidence_state);
}
export function renderDetail(main: HTMLElement,item: IncidentDetail) {
  const card=el("article",undefined,"case-card");card.append(el("h2",item.title),badge(item));
  if(item.source_day)card.append(el("p","Ngày bắt đầu theo nguồn · "+item.source_day.split("-").reverse().join("/")+". Thời gian vệ tinh ghi nhận nhiệt có thể khác thời điểm bắt đầu cháy."));
  card.append(el("p",item.observation_count+" quan sát vệ tinh trong hồ sơ; không phải số vụ cháy."),
    el("p","Thời gian quan sát: "+time(item.observed_from)+" → "+time(item.observed_to)),
    el("p",(item.source_day?"Tọa độ tham khảo: ":"Tọa độ đại diện: ")+item.lat.toFixed(5)+", "+item.lon.toFixed(5)),
    el("p","Tọa độ đại diện và các điểm vệ tinh không phải ranh giới đám cháy.","case-muted"),
    button("Chia sẻ hồ sơ",async()=>{try {const url=location.origin+"/vu-viec/"+item.id;if(navigator.share)await navigator.share({title:item.title,url});else{await navigator.clipboard.writeText(url);notice.textContent="Đã sao chép liên kết.";}}catch{notice.textContent="Bạn có thể sao chép địa chỉ trang để chia sẻ.";}}));
  const notice=el("p");notice.setAttribute("role","status");card.append(notice);
  const evidence=el("section",undefined,"case-card");evidence.append(el("h2","Căn cứ và nguồn"));
  if(!item.evidence.length)evidence.append(el("p","Chưa có căn cứ công khai. Không tự suy ra đã xác minh."));
  for(const source of item.evidence){const p=el("p"); if(source.url?.startsWith("https://")){const a=link(source.title,source.url);a.target="_blank";a.rel="noopener noreferrer";p.append(a);}else p.textContent=source.title;if(source.area_ha!=null)p.append(el("strong"," · Diện tích thiệt hại theo nguồn này "+source.area_ha.toLocaleString("vi-VN")+" ha"));evidence.append(p);}
  const history=el("section",undefined,"case-card");history.append(el("h2","Lịch sử kết luận"));
  for(const action of item.history) history.append(el("p",time(action.created_at)+" · "+action.unit+" · "+action.summary));
  if(!item.history.length)history.append(el("p","Chưa có kết luận công khai."));
  for(const next of item.links)history.append(link(next.relation==="merged_into"?"Hồ sơ đã được gộp vào vụ việc này":"Hồ sơ gốc trước khi tách","/vu-viec/"+next.incident_id));
  const points=el("details",undefined,"case-card");points.append(el("summary","Các quan sát vệ tinh ("+item.observation_count+")"));
  for(const p of item.observations)points.append(el("p",time(p.time)+" · "+p.satellite+" · "+p.lat.toFixed(5)+", "+p.lon.toFixed(5)+" · FRP "+(p.frp??"chưa rõ")+" MW"));
  if(item.observations_more)points.append(el("p","Hiển thị 100 quan sát mới nhất."));
  main.append(card);
  if(forestLayer(item)==="source"||forestLayer(item)==="verified")main.append(comparison(item.id));
  main.append(evidence,history,points);
}
