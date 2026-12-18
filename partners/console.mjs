import { uid } from "./common.mjs";
// This page is returned only after Access JWT verification and an explicit admin lookup.
export function consolePage() {
  const nonce = uid("n");
  return new Response(
    `<!doctype html><html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
 <title>FireTrace · Duyệt đối tác</title><style nonce="${nonce}">
 body{font:16px/1.6 system-ui;color:#183729;background:#f5f7f3;max-width:1180px;margin:22px auto;padding:0 18px}
 article,dialog{padding:22px;background:white;border:1px solid #cfdbd5;border-radius:16px;margin-bottom:18px;overflow-wrap:anywhere}
 h2,p{margin:0 0 10px}label{display:block;margin:10px 0}button,input{padding:9px;border:1px solid #a9bbb1;border-radius:7px;font:inherit}
 button{cursor:pointer;background:#16573e;color:white;margin:4px}button:disabled{opacity:.5}pre{white-space:pre-wrap;overflow-wrap:anywhere}
 dialog{max-width:min(660px,84vw);margin:auto}dialog::backdrop{background:#123a31aa}
 *{box-sizing:border-box}body{color:#18372f;background:#f4f6f2}h1{font-size:clamp(26px,4vw,36px);margin:6px 0 14px;line-height:1.22}
 .bar,.filter{display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap}.bar span{letter-spacing:.14em;font-size:12px;font-weight:750}
 select{font:inherit;color:inherit;background:#fff;padding:8px;border:1px solid #bccbc1;border-radius:7px;max-width:100%}
 .tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(154px,1fr));gap:9px;margin:14px 0}
 .tile,.box{background:#fff;border:1px solid #d7e0d9;border-radius:12px;padding:15px;min-width:0}.tile strong{display:block;font-size:21px;overflow-wrap:anywhere}
 .tile:first-child{background:#164d40;color:white}.box{margin:12px 0}.box h2{font-size:18px}section{margin-top:28px}
 .scroll{overflow:auto}table{border-collapse:collapse;width:100%;text-align:right;font-size:14px}td,th{border-bottom:1px solid #dae2dc;padding:10px;white-space:nowrap;font-variant-numeric:tabular-nums}
 th{color:#49665a;font-weight:600}th:first-child,td:first-child{text-align:left;white-space:normal;overflow-wrap:anywhere;min-width:165px}
 .chart{display:flex;height:122px;gap:3px;align-items:end;border-bottom:1px solid #bfcfc6;overflow:hidden}.chart meter{display:block;flex:1;min-width:0;height:100%}
 .filter{justify-content:flex-start;margin:18px 0}.filter input{min-width:0;flex:1}input{max-width:100%}small{color:#4f685c}summary{cursor:pointer;font-weight:650}
 .plot{display:flex;align-items:end;gap:3px;height:110px;border-bottom:1px solid #ced9d3}.plot div{flex:1;background:#288067;min-height:2px;border-radius:3px 3px 0 0;min-width:0}
 .plot div:last-child{background:#d56c34}article{padding:18px}article h2{font-size:18px}a{color:#125c4a}button{margin:0 5px 4px 0}button:hover{background:#12392d}
 @media(max-width:600px){body{padding:0 12px;font-size:15px}.tiles{grid-template-columns:1fr 1fr}.tile{padding:12px}.tile strong{font-size:18px}.filter input{flex-basis:100%}label input[type=text]{display:block;width:100%}}
 </style>
 <div class="bar"><span>FIRETRACE &nbsp; / &nbsp; QUẢN TRỊ</span><a href="/mcp">Trang đối tác</a></div>
 <div class="bar"><h1>Hoạt động đối tác</h1><select id="days" aria-label="Thời gian thống kê"><option value="1">Hôm nay</option><option value="7">7 ngày</option><option value="30" selected>30 ngày</option><option value="90">90 ngày</option></select></div>
 <div id="insights" aria-live="polite">Đang tải số liệu…</div>
 <details class="box"><summary>Cách tính chi phí</summary><p>Ước tính theo đơn giá vượt hạn mức Workers Standard và D1 trên một triệu đơn vị, gồm 0,30 USD cho yêu cầu, 0,001 USD cho dòng đọc và 1 USD cho dòng ghi. Số liệu lấy từ các yêu cầu đã xác thực và truy vấn D1 phục vụ yêu cầu đó. Chưa trừ hạn mức miễn phí hoặc tính CPU, lưu trữ, ghi thống kê và các tác vụ nền. Hóa đơn thực tế có thể khác.</p><small>Dung lượng là số byte phản hồi trước nén. Giờ Việt Nam. Mỗi hồ sơ tích hợp có thống kê riêng. Không ghi lại tọa độ, nội dung truy vấn hay khóa.</small></details>
 <section id="shadow"><h2>Đối chiếu điểm nhiệt</h2><div class="box" id="samples" aria-live="polite">Đang tải kết quả…</div></section>
 <section><h2>Hồ sơ đối tác</h2><p>Kiểm tra website, xác minh qua email rằng người đăng ký đại diện cho đơn vị và đối chiếu mục đích sử dụng. Chỉ duyệt địa bàn cần thiết.</p>
 <div class="filter"><input id="q" type="search" maxlength="120" aria-label="Tìm hồ sơ" placeholder="Tên đơn vị, website hoặc email">
 <select id="intent" aria-label="Mục đích"><option value="">Mọi mục đích</option><option value="access">Truy cập MCP</option><option value="cooperate">Hợp tác</option><option value="sponsor">Tài trợ</option></select>
 <select id="status" aria-label="Trạng thái"><option value="">Mọi trạng thái</option><option value="pending">Chờ xử lý</option><option value="approved">Đã duyệt</option><option value="contacted">Đã liên hệ</option><option value="rejected">Từ chối</option><option value="revoked">Đã thu hồi</option></select>
 <button id="find">Tìm hồ sơ</button></div>
 <main></main><button id="more">Xem thêm</button></section><dialog><strong>Chỉ hiển thị một lần</strong><p>Chuyển khóa qua kênh bảo mật đã xác minh. Đóng cửa sổ để xóa khóa khỏi màn hình.</p><pre></pre><button>Đã lưu và đóng</button></dialog>
 <script nonce="${nonce}">
 const main=document.querySelector('main'),more=document.querySelector('#more'),modal=document.querySelector('dialog');
 const el=id=>document.getElementById(id);
 const fmt=n=>n.toLocaleString("vi-VN"),money=n=>n? n.toLocaleString("vi-VN",{maximumFractionDigits:9})+" USD":"0 USD",size=n=>n<1024?fmt(n)+" B":n<1048576?fmt(Math.round(n/1024*10)/10)+" KB":fmt(Math.round(n/1048576*100)/100)+" MB";
 const labels={business:"Doanh nghiệp",project:"Dự án",access:"Truy cập MCP",sponsor:"Tài trợ",cooperate:"Hợp tác",approved:"Đã duyệt",pending:"Chờ xử lý",contacted:"Đã liên hệ",rejected:"Đã từ chối",revoked:"Đã thu hồi"};
 const uri='/api/ops/partners';let cursor='';
 const elem=(parent,tag,value)=>{const e=document.createElement(tag);e.textContent=value;parent.append(e);return e};
 modal.querySelector('button').onclick=()=>modal.close();modal.onclose=()=>{modal.querySelector('pre').textContent=''};
 function table(root,title,list,who){
 const box=elem(root,"div","");box.className="box";elem(box,"h2",title);
 if(!list.length){elem(box,"small","Chưa ghi nhận yêu cầu trong kỳ.");return}
 const wrap=elem(box,"div","");wrap.className="scroll";
 const t=elem(wrap,"table",""),h=elem(elem(t,"thead",""),"tr","");
 ["Đơn vị / công cụ","Lượt gọi","Bản ghi","Dung lượng","Lỗi","Quá hạn mức","TB (ms)","Ước tính"].forEach(x=>elem(h,"th",x));
 const body=elem(t,"tbody","");
 for(const d of list){const tr=elem(body,"tr","");[who(d),fmt(d.calls),fmt(d.records),size(d.bytes),fmt(d.errors),fmt(d.limited),d.avg_ms??"—",money(d.estimated_usd)].forEach(v=>elem(tr,"td",String(v)))}
 }
 let generation=0;
 async function stats(){
 const root=el("insights"),ticket=++generation;
 try{
 const r=await fetch(uri+"?view=usage&days="+el("days").value,{headers:{Accept:"application/json"}});
 if(!r.ok)throw Error();const x=await r.json();if(ticket!==generation)return;
 const total=x.totals,sum=f=>x.statuses.filter(f).reduce((n,r)=>n+r.n,0);
 root.replaceChildren();
 const tiles=elem(root,"div","");tiles.className="tiles";
 for(const [name,n] of [["Chờ xử lý",sum(r=>r.status==="pending")],["Đã cấp quyền",sum(r=>r.status==="approved")],["Có sử dụng",total.active],["Lượt gọi",total.calls],["Bản ghi trả về",total.records],["Dung lượng",size(total.bytes)],["Chi phí ước tính",money(total.estimated_usd)]]){
 const tile=elem(tiles,"div",name);tile.className="tile";elem(tile,"strong",typeof n==="number"?fmt(n):n)}
 const box=elem(root,"div","");box.className="box";
 elem(box,"h2","Lượt gọi theo ngày");
 if(total.calls){
 const chart=elem(box,"div","");chart.className="plot";
 const max=Math.max(...x.trend.map(d=>d.calls),1);
 for(const d of x.trend){const bar=elem(chart,"div","");bar.title=d.day+" · "+fmt(d.calls)+" lượt";bar.style.height=(100*d.calls/max)+"%";bar.setAttribute("aria-label",bar.title);bar.setAttribute("role","img")}
 }else elem(box,"p","Chưa có lượt gọi đã xác thực trong kỳ.");
 elem(box,"small",x.from+" – "+x.to+" · "+fmt(total.errors)+" lỗi · "+fmt(total.limited)+" lần vượt hạn mức");
 table(root,"Theo hồ sơ tích hợp",x.partners,d=>(d.name||"Hồ sơ đã xóa")+(d.website?" · "+d.website:""));
 const tools=elem(root,"details","");elem(tools,"summary","Chi tiết theo công cụ và ngày");
 table(tools,"Theo công cụ",x.tools,d=>d.channel+" · "+d.tool);
 table(tools,"Theo ngày hoạt động",x.trend.filter(d=>d.calls),d=>d.day);
 }catch{root.textContent="Không tải được số liệu. Kiểm tra phiên đăng nhập và thử lại."}
 }
 el("days").onchange=stats;
 function render(v){
 const card=elem(main,'article','');
 elem(card,'h2',v.name);elem(card,'p',[labels[v.kind],labels[v.intent],labels[v.status],new Date(v.consent).toLocaleDateString('vi-VN')].join(' · '));
 elem(card,'p',v.website+' · '+v.email);elem(card,'p',v.purpose);
 if(!['pending','approved'].includes(v.status))return;
 const input=(label,type,value)=>{const i=elem(elem(card,'label',label+' '),'input','');i.type=type;i.value=value;return i};
 let verified,provinces,hook,client;
 const action=(label,op)=>{
 const button=elem(card,'button',label);button.onclick=async()=>{
 const data={action:op,id:v.id};
 if(['approve','rotate'].includes(op)){
 if(!verified.checked||!provinces.value.trim())return alert('Cần xác minh và chọn địa bàn.');
 Object.assign(data,{verified:true,provinces:provinces.value.trim().split(/[, ]+/),client:client.value.trim(),webhook:hook.checked});
 }
 if(!confirm(label+' · '+v.name+'?'))return;
 button.disabled=true;
 try{const response=await fetch(uri,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
 if(!response.ok)throw Error();const result=await response.json();
 if(result.api_key){modal.querySelector('pre').textContent=JSON.stringify(result,null,2);modal.showModal()}
 card.textContent=v.name+' · '+labels[result.status];stats();
 }catch{button.disabled=false;alert('Chưa xác nhận được kết quả. Tải lại danh sách trước khi thử lại.')}
 }};
 if(v.intent==='access'){
 provinces=input('Mã tỉnh được duyệt, cách nhau bằng dấu phẩy','text',v.scope?JSON.parse(v.scope).join(','):'');
 client=input('OAuth client ID nếu có','text',v.client||'');
 verified=input('Đã kiểm tra website và xác minh đại diện qua email','checkbox','');
 hook=input('Đã xác minh yêu cầu nhận webhook trên tên miền riêng của đơn vị','checkbox','');hook.checked=!!v.hook;
 if(v.status==='approved'){action('Đổi khóa và phạm vi','rotate');action('Thu hồi','revoke');return}
 action('Duyệt và cấp khóa','approve');
 }else action('Đã liên hệ','contact');
 action('Từ chối','reject');
 }
 let listing=0;
 async function load(reset=false){const ticket=++listing;more.disabled=true;
 if(reset){cursor="";main.replaceChildren()}
 const filters=new URLSearchParams({q:el("q").value.trim(),status:el("status").value,intent:el("intent").value});if(cursor)filters.set("before",cursor);

 try{const r=await fetch(uri+'?'+filters,{headers:{Accept:'application/json'}});
 if(!r.ok)throw Error();const {applications,next}=await r.json();if(ticket!==listing)return;applications.forEach(render);cursor=next;more.hidden=!next;
 if(!main.children.length)elem(main,'p','Chưa có hồ sơ.');
 }catch{alert('Không thể tải hồ sơ. Kiểm tra phiên đăng nhập.')}finally{more.disabled=false}}
 more.onclick=()=>load();el("find").onclick=()=>load(true);el("q").onkeydown=e=>{if(e.key==="Enter")load(true)};
 el("intent").onchange=el("status").onchange=()=>load(true);
 async function shadow(){
 const box=el("samples"),stamp=ms=>new Date(ms).toLocaleString("vi-VN",{timeZone:"Asia/Ho_Chi_Minh"});
 try{
 const response=await fetch(uri+"?view=shadow",{headers:{Accept:"application/json"}});
 if(!response.ok)throw Error();
 const data=await response.json();
 const labels={running:"Đang chạy song song",waiting:"Chờ mẫu đầu tiên",incomplete:"Kết thúc với dữ liệu thiếu hoặc chênh lệch",finished:"Đã đủ 72 giờ",ok:"Đã đối chiếu",failure:"Lỗi truy vấn",review:"Cần rà soát",partial:"Nguồn chậm hoặc thiếu",mismatch:"Còn chênh lệch"};
 box.replaceChildren();elem(box,"strong",labels[data.phase]);
 if(data.phase==="waiting")return;
 elem(box,"p",stamp(data.start)+" – "+stamp(data.end)+" · Giờ Việt Nam");
 elem(box,"p","Đã ghi "+(data.expected-data.missing)+"/289 mốc · Thiếu "+data.missing+" · Lỗi "+(data.counts.failure||0)+" · Nguồn chậm "+(data.counts.partial||0)+" · Chênh lệch chưa rõ "+(data.counts.mismatch||0));
 for(const [title,row] of [["24 giờ gần nhất",data.live],["7 ngày trọn vẹn",data.daily]]){
 if(!row)continue;
 elem(box,"h3",title+" · "+labels[row.status]);
 elem(box,"small","Ghi nhận lúc "+stamp(row.sampled_ms));
 const r=row.report,s=r.summary;
 if(!s)continue;
 elem(box,"p","Hiện tại "+fmt(s.legacy)+" · Thử nghiệm "+fmt(s.candidate)+" · Tạm giữ "+fmt(s.heldRefs)+" · Đổi tỉnh "+fmt(s.reassignments)+" · Chưa rõ "+fmt(s.unexplained));
 const details=elem(box,"details","");elem(details,"summary","Chi tiết theo mã tỉnh");
 const wrap=elem(details,"div","");wrap.className="scroll";const table=elem(wrap,"table","");
 const head=elem(elem(table,"thead",""),"tr","");
 ["Mã tỉnh","Hiện tại","Thử nghiệm","Gần đô thị","Chuyển đến","Chuyển đi","Chưa rõ"].forEach(name=>elem(head,"th",name));
 const body=elem(table,"tbody","");
 for(const p of r.provinces){
 const line=elem(body,"tr","");
 [p.code,p.legacy,p.candidate,p.nearBuilt,p.movedIn,p.movedOut,p.unexplained].forEach(v=>elem(line,"td",String(v)));
 }
 }
 elem(box,"small","Số liệu là lượt quan sát. Quyền đọc MCP và bản đồ hiện tại không tự thay đổi sau 72 giờ.");
 }catch{box.textContent="Chưa tải được dữ liệu đối chiếu."}
 }
 load();stats();shadow();</script></html>`,
    {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "private, no-store",
        "Referrer-Policy": "no-referrer",
        "X-Robots-Tag": "noindex, nofollow",
        "Content-Security-Policy": `default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`,
      },
    },
  );
}
