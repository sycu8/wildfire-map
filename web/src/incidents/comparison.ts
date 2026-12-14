import {el,link,button,json} from "./ui.ts";
type Snapshot={image:string;scene:string;date:string;green:number;url:string};
type Product={resolution:number;sensor:string;valid:number;decline:number;tree:number;before:Snapshot;after:Snapshot;change:string};
const ha=(n:number)=>n.toLocaleString("vi-VN",{maximumFractionDigits:2})+" ha";
function picture(data:string,alt:string){
  const img=el("img");img.src="data:image/webp;base64,"+data;img.alt=alt;img.decoding="async";
  return img;
}
function reference(title:string,url:string){
  const a=link(title,url);a.rel="noopener noreferrer";a.target="_blank";return a;
}
function period(p:Snapshot,title:string){
  const fig=el("figure"),cap=el("figcaption");
  cap.append(el("strong",title),document.createTextNode(p.date.split("-").reverse().join("/")));
  fig.append(cap,picture(p.image,title+" · "+p.date),el("small","Độ xanh cao"),el("strong",ha(p.green)));
  return fig;
}
function draw(p:Product){
  const content=el("div"),pair=el("div",undefined,"eo-pair");
  pair.append(period(p.before,"Trước"),period(p.after,"Sau"));
  const diff=p.after.green-p.before.green;
  const delta=el("p",diff===0?"Diện tích có độ xanh cao không đổi.":"Diện tích có độ xanh cao "+(diff>0?"tăng ":"giảm ")+ha(Math.abs(diff))+".");
  const chart=el("div",undefined,"eo-chart"),key=el("div");
  key.append(el("strong","Biến động chỉ số cháy (dNBR)"),el("p","Trong "+ha(p.tree)+" vùng cây gỗ và rừng ngập mặn có thể so sánh, "+ha(p.decline)+" có tín hiệu giảm mạnh."),
    el("p","Cam · dNBR từ 0,27\nXanh · Phần còn lại của vùng cây\nKem · Ngoài lớp cây năm 2021\nXám · Loại khỏi phép so sánh","eo-key"));
  chart.append(picture(p.change,"Phân bố biến động dNBR trong vùng cây năm 2021"),key);
  const method=el("details");
  method.append(el("summary","Cách tính và ảnh gốc"),
    el("p","Ảnh hướng Bắc, tâm là điểm tham khảo. Hai ảnh cùng vệ tinh hoặc dòng cảm biến, cùng lưới "+p.resolution+" m. Chọn ảnh trước 2–75 ngày và sau 3–75 ngày so với ngày bắt đầu. Bỏ mây, bóng mây và vùng thiếu dữ liệu trên cả hai ảnh. Chỉ so sánh khi ít nhất 65% khung ảnh dùng được."),
    el("p","Diện tích có độ xanh cao là phần có NDVI từ 0,5 trong lớp cây gỗ hoặc rừng ngập mặn của ESA WorldCover 2021. Màu cam đánh dấu nơi chỉ số NBR trước trừ NBR sau đạt 0,27 trở lên. Đây là ngưỡng sàng lọc của FireTrace. Thay đổi mùa, thu hoạch, mây mỏng và sai lệch lớp phủ có thể gây tín hiệu tương tự."),
    el("p","Hai cảm biến có thời điểm chụp và độ phân giải khác nhau. Không cộng các kết quả hoặc suy ra diện tích rừng mất từ chúng."));
  for(const snap of [p.before,p.after]){
    if(snap.url.startsWith("https://"))method.append(reference(snap.scene,snap.url),el("br"));
  }
  method.append(reference("Cách tính NBR · USGS","https://www.usgs.gov/landsat-missions/landsat-normalized-burn-ratio"),el("br"),
    reference("© ESA WorldCover project 2021 · CC BY 4.0","https://esa-worldcover.org/en/data-access"),
    el("p","Contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium. "+
      (p.sensor==="Sentinel-2"?"Contains modified Copernicus Sentinel data ("+[...new Set([p.before.date.slice(0,4),p.after.date.slice(0,4)])].join(", ")+") · Earth Search.":"Landsat Collection 2 · USGS / Microsoft Planetary Computer."),"case-muted"));
  content.append(el("p","Khung 2,4 × 2,4 km · "+p.resolution+" m/pixel · "+p.valid.toLocaleString("vi-VN")+"% đủ dữ liệu","case-muted"),pair,delta,chart,method);
  return content;
}
export function comparison(id:string){
  const section=el("section",undefined,"case-card eo"),body=el("div");
  const state=el("p");state.setAttribute("role","status");
  section.append(el("h2","Ảnh vệ tinh trước và sau vụ việc"),state,body);
  async function load(){
    section.setAttribute("aria-busy","true");
    state.textContent="Đang tải ảnh đối chiếu…";body.replaceChildren();
    try{
      const {products,preview}=await json<{products:Product[];preview?:Array<Omit<Snapshot,"green">&{valid:number}>}>("/api/incidents/"+encodeURIComponent(id)+"/comparison");
      if(!products.length && preview?.length===2){
        state.textContent="Chỉ xem ảnh Sentinel-2. Mây và vùng thiếu dữ liệu che quá nhiều diện tích để tính biến động đáng tin cậy.";
        const pair=el("div",undefined,"eo-pair");
        for(const [i,snap] of preview.entries()){
          const fig=el("figure"),date=snap.date.split("-").reverse().join("/");
          const label=(i?"Sau · ":"Trước · ")+date;
          fig.append(el("strong",label),picture(snap.image,label),el("p",snap.valid.toLocaleString("vi-VN")+"% đủ dữ liệu"));
          if(snap.url.startsWith("https://"))fig.append(reference("Ảnh gốc · "+date,snap.url));
          pair.append(fig);
        }
        body.append(pair,el("p","Vùng xám bị loại riêng ở mỗi ảnh. Hai ảnh không có cùng diện tích quan sát được. Khung 2,4 × 2,4 km quanh điểm tham khảo, hướng Bắc. Contains modified Copernicus Sentinel data ("+preview[0].date.slice(0,4)+").","case-muted"));
        return;
      }
      if(!products.length){state.textContent="Chưa có cặp ảnh đủ điều kiện để so sánh. Chưa thể đánh giá biến động.";return;}
      state.textContent="Ảnh cho thấy biến động thực vật quanh vị trí tham khảo. Diện tích rừng thiệt hại cần được kiểm tra thực địa.";
      const choices=el("div",undefined,"eo-options"),panel=el("div");
      const show=(p:Product)=>{
        for(const b of choices.querySelectorAll("button"))b.setAttribute("aria-pressed",String(b.textContent===p.sensor));
        panel.replaceChildren(draw(p));
      };
      for(const p of products)choices.append(button(p.sensor,()=>show(p)));
      body.append(choices,panel);show(products[0]);
    }catch{state.textContent="Chưa tải được ảnh đối chiếu.";body.replaceChildren(button("Thử lại",load));}
    finally{section.removeAttribute("aria-busy");}
  }
  void load();
  return section;
}

export function openGuide(){
  const box=el("details",undefined,"case-card");
  box.append(el("summary","Dữ liệu mở · JSON và GeoJSON"),
    el("p","Chỉ bao gồm hồ sơ công khai đã duyệt theo nguồn (source) hoặc xác minh thực địa (verified). Vị trí tham khảo được làm tròn đến 3 chữ số thập phân. Khi sử dụng, ghi nguồn FireTrace và dẫn liên kết hồ sơ để người đọc kiểm tra căn cứ."),
    link("Mở JSON","/api/open/v1/incidents"),document.createTextNode(" · "),link("Mở GeoJSON","/api/open/v1/incidents?format=geojson"),
    el("p","Lọc bằng year, province (mã tỉnh hai chữ số), layer và limit (1–50). Dùng next_cursor làm cursor cho trang sau. Tối đa 60 yêu cầu/phút tại mỗi điểm phục vụ. Nếu nhận HTTP 429, chờ 60 giây."),
    link("Ví dụ · Gia Lai năm 2026","/api/open/v1/incidents?province=52&year=2026&format=geojson"));
  return box;
}
