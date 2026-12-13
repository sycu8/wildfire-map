import {parseHealth,renderHealth} from "../data-health.ts";
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, cls?: string): HTMLElementTagNameMap[K] {
  const node=document.createElement(tag); if(text!=null) node.textContent=text; if(cls) node.className=cls; return node;
}
export function link(text: string, href: string) { const a=el("a",text);a.href=href;return a; }
export function button(text: string, action: ()=>void|Promise<void>) {
  const node=el("button",text);node.type="button";node.addEventListener("click",()=>void action());return node;
}
export function time(raw: string) {
  const value=new Date(raw);return Number.isNaN(+value)?raw:new Intl.DateTimeFormat("vi-VN",{dateStyle:"medium",timeStyle:"short",timeZone:"Asia/Ho_Chi_Minh"}).format(value)+" (UTC+7)";
}
export async function json<T>(url: string, init?: RequestInit): Promise<T> {
  const result=await fetch(url,{cache:"no-store",...init});
  const data=await result.json().catch(()=>({error:"unavailable"}));
  const errors:Record<string,string>={already_assigned:"Hồ sơ đã có người phụ trách. Hãy nhờ người duyệt phân công lại.",invalid_assignee:"Người nhận không còn quyền trong địa bàn.",evidence_required:"Hãy chọn ít nhất một căn cứ cho kết luận.",invalid_evidence:"Căn cứ không thuộc hồ sơ này. Hãy tải lại.",location_outside_scope:"Tọa độ nằm ngoài địa bàn được cấp quyền.",location_outside_vietnam:"Vị trí phải thuộc địa bàn Việt Nam.",invalid_date_range:"Ngày kết thúc phải sau ngày bắt đầu.",privacy_review_required:"Cần kiểm tra thông tin riêng tư trước khi công khai.",verification_failed:"Bước xác thực chưa thành công. Vui lòng thử lại.",too_many_submissions:"Bạn đã gửi nhiều yêu cầu. Vui lòng thử lại sau.",invalid_split:"Chọn một phần quan sát để tách; giữ ít nhất một quan sát trong hồ sơ gốc.",too_many_observations:"Hồ sơ vượt giới hạn 500 quan sát cho một lần xử lý.",consent_required:"Hãy đồng ý nhận cập nhật trước khi đăng ký.",invalid_input:"Vui lòng điền đầy đủ các trường bắt buộc.",not_found:"Không tìm thấy hồ sơ hoặc hồ sơ chưa được công khai.",photo_too_large:"Ảnh phải nhỏ hơn 5 MB.",invalid_location_or_time:"Kiểm tra lại tọa độ và thời gian quan sát."};
  if(!result.ok) throw new Error(result.status===401?"Bạn cần đăng nhập tài khoản được cấp quyền.":result.status===403?"Tài khoản không có quyền tại địa bàn này.":result.status===409?"Hồ sơ vừa thay đổi. Tải lại trước khi lưu.":result.status===503?"Chức năng tạm chưa sẵn sàng. Vui lòng thử lại sau.":errors[data.error]||"Không thực hiện được yêu cầu. Kiểm tra thông tin rồi thử lại.");
  return data as T;
}
export function shell(root: HTMLElement, title: string) {
  root.className="case-root";root.replaceChildren();
  const main=el("main",undefined,"case-page"), nav=el("nav");
  nav.setAttribute("aria-label","Điều hướng");
  nav.append(link("← Bản đồ","/"),link("Bản tin","/ban-tin"),link("Vụ việc","/vu-viec"),link("Gửi ghi nhận","/ghi-nhan"),link("Theo dõi","/theo-doi"),link("Kiểm lâm","/kiem-lam"));
  const heading=el("h1",title),message=el("p");message.setAttribute("role","status");message.setAttribute("aria-live","polite");
  const health=el("div",undefined,"case-data-health");
  health.textContent="Đang kiểm tra độ mới của nguồn dữ liệu…";
  main.append(nav,heading,health,message);root.append(main);document.title=title+" · FireTrace";
  void fetch("/api/meta",{cache:"no-store"}).then(async result=>{if(!result.ok)throw new Error();const data=await result.json() as {health:unknown};renderHealth(health,parseHealth(data.health),false);}).catch(()=>health.textContent="Chưa kiểm tra được độ mới của nguồn dữ liệu.");
  return {main,message};
}
export function field(label: string, name: string, type="text", value="") {
  const wrap=el("label",label), input=el("input"); input.name=name;input.type=type;input.value=value;
  input.setAttribute("aria-label",label);
  wrap.append(input);return {wrap,input};
}
export function select(label: string, options: [string,string][], value="") {
  const wrap=el("label",label), input=el("select");
  input.setAttribute("aria-label",label);
  for(const [key,text] of options){const option=el("option",text);option.value=key;input.append(option);}
  input.value=options.some(([key])=>key===value)?value:(options[0]?.[0]??"");wrap.append(input);return {wrap,input};
}
