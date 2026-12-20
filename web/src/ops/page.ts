import {visits} from "./visits.ts";
import {pressPanel} from "./press.ts";
import {mountReviewBell} from "./bell.ts";
import {decision,queue} from "./review.ts";
import {parseHealth,renderHealth} from "../data-health.ts";
import { el,link,button,field,select,json,shell,time } from "../incidents/ui.ts";
import { renderDetail,badge } from "../incidents/page.ts";
import type { IncidentDetail,IncidentSummary } from "../../../shared/incidents.ts";
import "../incidents/style.css";
type Membership={email:string;province_code:string;role:string;unit:string;active?:number};
type Me={email:string;memberships:Membership[]};
type OpsDetail=IncidentDetail&{is_public:number;assignee_id:string|null;actions:{action:string;actor_id:string;reason:string;created_at:string}[]};
const pending=new Map<string,string>();
export async function post<T>(path:string,data:Record<string,unknown>) {
  const key=path+JSON.stringify(data),id=pending.get(key)??crypto.randomUUID();pending.set(key,id);
  const result=await json<T>(path,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({...data,request_id:id})});
  pending.delete(key);return result;
}
export async function startOps(root:HTMLElement) {
  const review=location.pathname==="/kiem-lam/duyet";
  const {main,message}=shell(root,review?"Duyệt ghi nhận hiện trường":"Không gian kiểm lâm");
  const content=el("div");main.append(content);message.textContent="Đang kiểm tra quyền truy cập…";
  let me:Me;
  try{me=await json<Me>("/api/ops/me");}catch(error){message.textContent=(error as Error).message;return;}
  message.textContent="Đăng nhập: "+me.email;
  mountReviewBell(main);
  const isAdmin = () => me.memberships.some(m => m.role === "admin");
  let healthPanel: HTMLElement | undefined;
  function refreshHealth() {
    healthPanel?.remove();
    if (!isAdmin()) return;
    const panel = el("div","Đang kiểm tra nguồn dữ liệu…","case-data-health");
    healthPanel = panel;
    panel.dataset.testid = "data-health";
    panel.setAttribute("aria-live","polite");
    message.after(panel);
    void json<{health:unknown}>("/api/ops/data-health")
      .then(data => renderHealth(panel,parseHealth(data.health),false))
      .catch(() => renderHealth(panel,null,false));
  }
  refreshHealth();
  if(!review && new URLSearchParams(location.search).get("tab")==="bai-viet"){
    if(!isAdmin()){message.textContent="Chỉ quản trị viên được duyệt bài viết.";return;}
    const {editorialPanel}=await import("./editorial.ts");
    await editorialPanel(content);
    return;
  }
  const provinces=[...new Set(me.memberships.filter(m=>!review||m.role==="reviewer").map(m=>m.province_code))];
  const labels=await json<{provinces:{code:string;name:string}[]}>("/api/incidents/options").catch(()=>({provinces:[]}));
  const province=select("Địa bàn",provinces.map(p=>[p,labels.provinces.find(x=>x.code===p)?.name??p]),provinces[0]);
  const params=new URLSearchParams(location.search);
  let initial=params.get("observation");
  if(params.has("province")&&provinces.includes(params.get("province")!))province.input.value=params.get("province")!;
  main.insertBefore(province.wrap,content);
  function can(role:string) {return me.memberships.some(m=>m.province_code===province.input.value&&m.role===role);}
  function form(title:string,fields:HTMLElement[],submitText:string,run:()=>Promise<void>) {
    const block=el("details",undefined,"case-card"),summary=el("summary",title),form=el("form",undefined,"case-form"),submit=el("button",submitText),status=el("p");
    submit.type="submit";status.setAttribute("role","status");form.append(...fields,submit,status);block.append(summary,form);
    form.addEventListener("submit",async event=>{event.preventDefault();submit.disabled=true;try{await run();status.textContent="Đã lưu.";}catch(error){status.textContent=(error as Error).message;}finally{submit.disabled=false;}});
    return block;
  }
  async function list() {
    content.replaceChildren();const scope=province.input.value;
    if(review){
      if(!can("reviewer")){message.textContent="Bạn chưa được cấp quyền duyệt.";return;}
      const {moderationPanel}=await import("../reports/moderation.ts");
      await moderationPanel(content,scope);return;
    }
    const header=el("div",undefined,"case-actions");header.append(button("Tải lại",list),link("Xuất CSV","/api/ops/export?province="+scope));
    if(can("officer")||can("admin")){
      const panel=el("details",undefined,"case-card");
      const today=new Date(Date.now()+7*3600000-86400000).toISOString().slice(0,10);
      const end=field("Ngày cuối kỳ (7 ngày, giờ Việt Nam)","end","date",today);
      end.input.max=today;end.input.required=true;
      const submit=el("button","Tải PDF"),status=el("p"),controls=el("form",undefined,"case-form");
      status.setAttribute("role","status");
      controls.append(end.wrap,el("small","Dự báo 72 giờ tính từ lúc xuất báo cáo."),submit,status);
      panel.append(el("summary","Xuất PDF theo tuần"),controls);
      header.append(panel);
      controls.onsubmit=async event=>{
        event.preventDefault();
        submit.disabled=true;status.textContent="Đang tạo báo cáo…";
        try{
          const query=new URLSearchParams({province:scope,end:end.input.value});
          const result=await fetch("/api/ops/weekly.pdf?"+query,{cache:"no-store"});
          if(!result.ok||!result.headers.get("Content-Type")?.startsWith("application/pdf")){
            status.textContent=result.status===403?"Bạn không có quyền xuất báo cáo cho địa bàn này.":result.status===400?"Kiểm tra ngày cuối kỳ.":"Không thể tải báo cáo. Kiểm tra phiên đăng nhập và thử lại.";
            return;
          }
          const file=URL.createObjectURL(await result.blob());
          const a=link("Mở lại báo cáo",file);
          a.download="FireTrace-"+scope+"-"+query.get("end")+".pdf";
          status.replaceChildren(a);a.click();
          setTimeout(()=>{URL.revokeObjectURL(file);a.remove()},120000);
        }catch{status.textContent="Chưa tải được báo cáo. Vui lòng thử lại."}
        finally{submit.disabled=false}
      };
    }
    content.append(header);
    pressPanel(content,scope,isAdmin(),labels.provinces,can,detail);
    if(isAdmin()){
      const usage=el("details",undefined,"case-card"),summary=el("summary","Lượt sử dụng ẩn danh · 30 ngày"),body=el("p");
      usage.append(summary,body);content.append(usage);
      usage.ontoggle=async()=>{
        if(!usage.open)return;
        body.textContent="Đang tải…";
        try{
          const {items}=await json<{items:{event:string;n:number}[]}>("/api/ops/usage");
          const values=Object.fromEntries(items.map(r=>[r.event,r.n]));
          const labels={map:"Bản đồ",layers:"Lớp dữ liệu",local:"Quanh tôi",history:"Lịch sử",cases:"Tra cứu",case:"Xem hồ sơ",follow:"Trang theo dõi",report:"Mở biểu mẫu",submitted:"Gửi thành công",near_prompt:"Mời góp tin 5 km",near_open:"Mở phân loại",near_sent:"Gửi từ lời mời"};
          body.textContent=Object.entries(labels).map(([k,v])=>v+" "+(values[k]??0)).join(" · ")+". Tỷ lệ gửi trên lượt mở "+(values.report?((values.submitted||0)*100/values.report).toFixed(1)+"%":"—")+". Tỷ lệ gửi từ lời mời 5 km "+(values.near_prompt?((values.near_sent||0)*100/values.near_prompt).toFixed(1)+"%":"—")+". Mỗi thao tác tính tối đa một lần mỗi lần tải trang. Chỉ số ước tính, có thể thiếu lượt do cài đặt riêng tư.";
        }catch{body.textContent="Không tải được thống kê."}
      };
    }
    header.append(link(isAdmin()?"Mời kiểm lâm và cảnh báo":"Cảnh báo địa bàn","/kiem-lam/dia-ban"),link("Xu hướng theo tỉnh","/intelligence"));
    if(isAdmin())header.append(link("Duyệt bài viết","/kiem-lam?tab=bai-viet"));
    if(can("reviewer"))header.append(link("Duyệt ghi nhận hiện trường","/kiem-lam/duyet?province="+scope));
    if(can("admin")){
      content.append(el("p","Đăng nhập được bảo vệ bằng Cloudflare Access. Thành viên mới cần được thêm vào danh sách đăng nhập trước khi sử dụng quyền nội bộ.","case-muted"));
      const email=field("Email thành viên","email","email"),role=select("Vai trò",[["officer","Cán bộ"],["reviewer","Người duyệt"],["admin","Quản trị"]]);
      const unit=field("Tên đơn vị chịu trách nhiệm","unit","text",me.memberships.find(m=>m.province_code===scope)?.unit??"");
      const active=select("Quyền truy cập",[["1","Cấp quyền"],["0","Thu hồi quyền"]]);
      content.append(form("Quản lý thành viên",[email.wrap,role.wrap,unit.wrap,active.wrap],"Lưu quyền",async()=>{
        await post("/api/ops/memberships",{province_code:scope,email:email.input.value,role:role.input.value,unit:unit.input.value,active:active.input.value==="1"});
        healthPanel?.remove();
        me=await json<Me>("/api/ops/me");refreshHealth();await list();
      }));
      const memberships=await json<Membership[]>("/api/ops/memberships?province="+scope);
      const people=el("details",undefined,"case-card");people.append(el("summary","Thành viên và quyền"));
      for(const m of memberships)people.append(el("p",m.email+" · "+m.role+" · "+(m.active?"Đang có quyền":"Đã thu hồi")));
      content.append(people);
      if(!can("reviewer")&&!can("officer"))content.append(el("p","Quản trị chỉ quản lý thành viên. Để thử quy trình vụ việc, hãy cấp thêm vai trò Người duyệt cho tài khoản phù hợp."));
    }
    if(can("officer")||can("reviewer")){
      const preselected=initial;initial=null;
      const host=el("div");content.append(host);
      await queue(host,scope,detail,preselected).catch(e=>host.append(el("p",e.message)));
      if(!host.isConnected)return;
      const title=field("Tên hồ sơ","title"),lat=field("Vĩ độ","lat","number"),lon=field("Kinh độ","lon","number");
      lat.input.step=lon.input.step="any";
      const observed=field("Thời gian quan sát (giờ Việt Nam)","observed","datetime-local"),reason=field("Lý do mở hồ sơ","reason");
      const selected=new Set<string>(),picks=el("details");picks.append(el("summary","Chọn nhiều quan sát vệ tinh để gom vào hồ sơ"));
      const points=await json<{items:{id:string;time:string;lat:number;lon:number;confidence:string}[]}>("/api/ops/observations?province="+scope);
      const clusters=await json<{items:{id:string;start:string;detection_count:number}[]}>("/api/ops/clusters?province="+scope);
      const cluster=select("Gom theo cụm vệ tinh gợi ý",[["","Chọn quan sát thủ công"],...clusters.items.map(c=>[c.id,time(c.start)+" · "+c.detection_count+" quan sát"] as [string,string])]);
      const clusterStatus=el("p");clusterStatus.setAttribute("role","status");
      cluster.input.addEventListener("change",async()=>{
        try{
          const grouped=cluster.input.value?await json<typeof points>("/api/ops/clusters/"+encodeURIComponent(cluster.input.value)+"?province="+scope):points;
          selected.clear();picks.replaceChildren(el("summary","Chọn nhiều quan sát vệ tinh để gom vào hồ sơ"));
          for(const p of grouped.items){
            const label=el("label"),check=el("input");check.type="checkbox";check.checked=!!cluster.input.value;if(check.checked)selected.add(p.id);
            check.addEventListener("change",()=>check.checked?selected.add(p.id):selected.delete(p.id));label.append(check,document.createTextNode(time(p.time)+" · "+p.lat.toFixed(4)+", "+p.lon.toFixed(4)));picks.append(label);
          }
          clusterStatus.textContent=selected.size+" quan sát được chọn; đây là gợi ý gom cụm, chưa xác minh có cháy.";
        }catch(error){selected.clear();clusterStatus.textContent=(error as Error).message;}
      });
      const prefill=new URLSearchParams(location.search).get("observation");
      for(const p of points.items){const label=el("label"),check=el("input");check.type="checkbox";check.value=p.id;check.style.width="auto";check.checked=p.id===prefill;if(check.checked)selected.add(p.id);
        check.addEventListener("change",()=>check.checked?selected.add(p.id):selected.delete(p.id));label.append(check,document.createTextNode(time(p.time)+" · "+p.lat.toFixed(4)+", "+p.lon.toFixed(4)));picks.append(label);}
      picks.append(el("p","50 quan sát mới nhất của địa bàn; chưa được xác minh.","case-muted"));
      content.append(form("Mở hồ sơ nghi vấn",[title.wrap,lat.wrap,lon.wrap,observed.wrap,reason.wrap,cluster.wrap,clusterStatus,picks],"Tạo hồ sơ",async()=>{
        if(!selected.size&&!observed.input.value)throw new Error("Hãy nhập thời gian quan sát hiện trường.");
        const instant=observed.input.value?new Date(observed.input.value+":00+07:00").toISOString():new Date().toISOString();
        const item=await post<{id:string}>("/api/ops/incidents",{province_code:scope,title:title.input.value,lat:Number(lat.input.value),lon:Number(lon.input.value),observed_from:instant,observed_to:instant,reason:reason.input.value,observation_ids:[...selected]});
        await detail(item.id);
      }));
    }
    const cards=el("section"),more=button("Xem thêm",()=>load());content.append(cards,more);let cursor:string|null=null;
    async function load() {more.disabled=true;try{
      const params=new URLSearchParams({province:scope});if(cursor)params.set("cursor",cursor);
      const data=await json<{items:IncidentSummary[];next_cursor:string|null}>("/api/ops/incidents?"+params);
      for(const item of data.items){const card=el("article",undefined,"case-card");card.append(button(item.title,()=>detail(item.id)),badge(item),el("p",item.observation_count+" quan sát · "+item.work_status));cards.append(card);}
      if(!cards.childElementCount)cards.append(el("p","Chưa có hồ sơ trong địa bàn này."));cursor=data.next_cursor;more.hidden=!cursor;
    }finally{more.disabled=false;}}
    await load();
  }
  async function detail(id:string) {
    const item=await json<OpsDetail>("/api/ops/incidents/"+id);
    content.replaceChildren(button("← Danh sách",list));renderDetail(content,item);
    const reviewer=me.memberships.some(m=>m.province_code===item.province_code&&m.role==="reviewer");
    const officer=reviewer||me.memberships.some(m=>m.province_code===item.province_code&&m.role==="officer");
    content.append(el("p",(item.is_public?"Hồ sơ đang công khai":"Hồ sơ chỉ nội bộ")+" · Phụ trách: "+(item.assignee_id??"Chưa nhận việc")));
    if(reviewer && ["suspected","insufficient"].includes(item.evidence_state))content.append(decision(item,detail));
    if(reviewer){
      const people=await json<{email:string}[]>("/api/ops/assignees?province="+item.province_code);
      const target=select("Người phụ trách",people.map(p=>[p.email,p.email]),item.assignee_id??"");
      const reason=field("Lý do phân công","assignment_reason");reason.input.required=true;
      content.append(form("Phân công hoặc chuyển người phụ trách",[target.wrap,reason.wrap],"Lưu phân công",async()=>{
        await post("/api/ops/incidents/"+id+"/actions",{action:"assign",version:item.version,reason:reason.input.value,assignee:target.input.value});await detail(id);
      }));
    }
    if(officer){
      content.append(visits(id,item.version,item.work_status!=="closed"&&(!item.assignee_id||item.assignee_id===me.email),()=>detail(id)));
      const reason=field("Ghi chú hoặc lý do thao tác (nội bộ)","reason");
      const choice=select("Thao tác",[
        ["note","Thêm ghi chú"],["claim","Nhận việc"],["close","Đóng công việc"],
        ...(reviewer?[
          ...(["confirmed","not_fire"].includes(item.evidence_state)?[["revoke","Thu hồi xác minh"]]:[]),
          item.is_public?["unpublish","Ẩn hồ sơ công khai"]:["publish","Công khai hồ sơ"]
        ] as [string,string][]:[])
      ]);
      content.append(form("Cập nhật và công khai hồ sơ",[choice.wrap,reason.wrap],"Lưu thay đổi",async()=>{
        await post("/api/ops/incidents/"+id+"/actions",{action:choice.input.value,version:item.version,reason:reason.input.value});await detail(id);
      }));
      const title=field("Mô tả căn cứ","title"),url=field("Liên kết HTTPS đến tài liệu","url","url");
      url.input.required=true;
      const sourceKind=select("Loại căn cứ",[["news","Báo chí"],["field","Biên bản kiểm tra thực địa"],["document","Thông báo cơ quan chức năng (.gov.vn)"]]);
      const publish=select("Phạm vi căn cứ",reviewer?[["0","Nội bộ"],["1","Công khai — đã rà thông tin riêng tư"]]:[["0","Nội bộ"]]);
      const area=field("Diện tích thiệt hại theo nguồn này (ha, bỏ trống nếu chưa rõ)","area","number");
      area.input.min="0";area.input.step="any";area.input.max="35000000";
      content.append(form("Thêm căn cứ",[title.wrap,url.wrap,sourceKind.wrap,publish.wrap,...(reviewer?[area.wrap]:[])],"Lưu căn cứ",async()=>{
        await post("/api/ops/incidents/"+id+"/actions",{action:"evidence",version:item.version,area_ha:area.input.value?Number(area.input.value):undefined,reason:area.input.value?"Diện tích theo tài liệu · "+area.input.value+" ha":"Bổ sung căn cứ",title:title.input.value,url:url.input.value,kind:sourceKind.input.value,public:publish.input.value==="1"});await detail(id);
      }));
    }
    if(reviewer){
      const target=field("Mã hồ sơ đích khi gộp","target"),title=field("Tên hồ sơ mới khi tách","title"),reason=field("Lý do tách/gộp","reason");
      const operation=select("Thao tác",[["split","Tách các quan sát đã chọn"],["merge","Gộp toàn bộ vào hồ sơ đích"]]),pick=el("fieldset"),selected=new Set<string>();
      pick.append(el("legend","Quan sát cần tách"));
      for(const p of item.observations){const l=el("label",time(p.time)+" · "+p.lat+", "+p.lon),input=el("input");input.type="checkbox";input.addEventListener("change",()=>input.checked?selected.add(p.id):selected.delete(p.id));l.append(input);pick.append(l);}
      const preview=el("p");const refreshPreview=()=>{preview.textContent=operation.input.value==="merge"?"Sẽ chuyển toàn bộ "+item.observation_count+" quan sát sang hồ sơ đích. Cả hai kết luận sẽ cần xem xét lại.":"Sẽ tách "+selected.size+" quan sát. Hồ sơ gốc và hồ sơ mới cần xem xét lại.";};
      operation.input.addEventListener("change",refreshPreview);pick.addEventListener("change",refreshPreview);refreshPreview();
      content.append(form("Tách/gộp hồ sơ",[operation.wrap,target.wrap,title.wrap,reason.wrap,pick,preview],"Áp dụng tách/gộp",async()=>{
        const action=operation.input.value;
        const dest=action==="merge"?await json<OpsDetail>("/api/ops/incidents/"+encodeURIComponent(target.input.value)):null;
        await post("/api/ops/incidents/"+id+"/actions",{action,version:item.version,target_id:target.input.value,target_version:dest?.version,title:title.input.value,reason:reason.input.value,observation_ids:[...selected]});await detail(id);
      }));
    }
    const audit=el("section",undefined,"case-card");audit.append(el("h2","Nhật ký nội bộ"));
    for(const a of item.actions)audit.append(el("p",time(a.created_at)+" · "+a.actor_id+" · "+a.action+" · "+a.reason));content.append(audit);
  }
  province.input.addEventListener("change",()=>void list().catch(e=>message.textContent=e.message));
  await list().catch(e=>message.textContent=e.message);
}
