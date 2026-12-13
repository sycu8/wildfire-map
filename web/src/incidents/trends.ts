import {el,select,json} from "./ui.ts";
type Counts={month:string;province:string;verified:number;sourced:number;pending:number;hotspots:number};
export function trends(parent:HTMLElement,regions:{code:string;name:string}[],scope:string){
  const box=el("details",undefined,"case-card"),filters=el("div",undefined,"case-filters"),body=el("div");
  const current=Number(new Date(Date.now()+25200000).toISOString().slice(0,4));
  const year=select("Năm thống kê",Array.from({length:current-2020},(_,i)=>[String(current-i),String(current-i)]));
  const province=select("Tỉnh, thành thống kê",[["","Toàn quốc"],...regions.map(r=>[r.code,r.name] as [string,string])],scope);
  filters.append(year.wrap,province.wrap);
  box.append(el("summary","Thống kê theo tỉnh, tháng và năm"),filters,body,el("p","Điểm nhiệt trong rừng từ FIRMS. Ba cột hồ sơ tách biệt. Mỗi vụ tính một lần theo ngày bắt đầu từ nguồn hoặc ngày quan sát tại Việt Nam. Chỉ cột thực địa có biên bản kiểm tra. Số 0 chỉ phản ánh dữ liệu FireTrace đã có. Tháng hiện tại có thể chưa đủ dữ liệu.","case-muted"));
  parent.append(box);
  let seq=0,items:Counts[]|null=null,until="";
  function draw(){
    if(!items)return;
    const table=el("table"),head=el("tr");
    table.className="trend-table";
    for(const title of ["Tháng","Điểm nhiệt","Nghi vấn","Theo nguồn","Thực địa"])head.append(el("th",title));
    table.append(head);
    const rows=items.filter(r=>!province.input.value||r.province===province.input.value);
    const count=year.input.value===until.slice(0,4)?Number(until.slice(5,7)):12;
    for(let i=0;i<=count;i++){
      const tr=el("tr"),subset=i?rows.filter(r=>Number(r.month)===i):rows;
      tr.append(el("th",i?String(i):"Tổng"));
      for(const key of ["hotspots","pending","sourced","verified"] as const)tr.append(el("td",subset.reduce((n,r)=>n+(r[key]??0),0).toLocaleString("vi-VN")));
      table.append(tr);
    }
    body.replaceChildren(table);
  }
  async function load(){
    const s=++seq;items=null;body.textContent="Đang tải thống kê…";
    try{
      const result=await json<{items:Counts[];until:string}>("/api/incidents/yearly?year="+year.input.value);
      if(seq!==s)return;
      items=result.items;until=result.until;draw();
    }catch{if(seq===s)body.textContent="Chưa tải được thống kê. Đóng và mở lại để thử lại.";}
  }
  box.ontoggle=()=>{if(box.open&&!items)void load()};
  year.input.onchange=load;province.input.onchange=draw;
}
