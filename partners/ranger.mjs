import {validateAccess,sameOriginWrite} from "../pipeline/src/ops/auth.ts";
import {CaseError} from "../pipeline/src/incidents/model.ts";
import {intelligence,refresh} from "./trends.mjs";
import {dispatch,connect,mail,botName} from "./ranger-alerts.mjs";

const path="/kiem-lam/dia-ban";
const escape=s=>String(s).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");
function page(content,status=200,publicTrends=false){
 const metadata=publicTrends
  ? '<title>Xu hướng điểm nhiệt theo tỉnh | FireTrace</title><link rel="canonical" href="https://chayrung.vn/intelligence"><meta name="description" content="So sánh điểm nhiệt theo tỉnh trong hai tuần gần nhất và xem số vụ cháy rừng đã được xác nhận công khai.">'
  : '<title>FireTrace · Địa bàn</title>';
 return new Response(`<!doctype html><html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${metadata}
 <style>body{background:#f0f5f3;color:#173a32;margin:4vh auto;padding:0 12px;max-width:820px;font:16px/1.55 system-ui}h1{font-size:clamp(24px,5vw,38px)}section,table{background:white;border-radius:16px;padding:16px;margin:18px 0;overflow-wrap:anywhere}a,b{color:#00715c}button,select,input{border-radius:9px;padding:11px;font:inherit;border:1px solid #91aea7;margin:5px 0;max-width:100%;box-sizing:border-box}button{background:#075d4e;color:white;cursor:pointer}input,select{width:100%}table{width:100%;padding:4px;text-align:right;font-size:clamp(12px,3vw,16px)}td,th{padding:8px 3px;border-bottom:1px solid #dae8e5}td:first-child,th:first-child{text-align:left}</style>
 <main>${content}</main></html>`,{status,headers:{"content-type":"text/html;charset=utf-8","cache-control":"no-store","referrer-policy":"no-referrer","content-security-policy":"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"}});
}
export async function issue(db,owner,email,province,unit){
 const id=crypto.randomUUID();
 const [,result]=await db.batch([
  db.prepare("UPDATE ranger_invites SET cancelled=1 WHERE email=? AND province=? AND accepted IS NULL AND owner=?").bind(email,province,owner),
  db.prepare(`INSERT INTO ranger_invites(id,owner,email,province,unit,expires) SELECT ?,?,?,?,?,?
    WHERE EXISTS(SELECT 1 FROM ops_memberships WHERE email=? AND active=1 AND role='admin' AND province_code=?)
    AND NOT EXISTS(SELECT 1 FROM ops_memberships WHERE email=? AND province_code=? AND role='officer' AND active=1)`)
    .bind(id,owner,email,province,unit,Date.now()+72*3600000,owner,province,email,province)
 ]);
 if(!result.meta.changes)throw new CaseError(409,"unavailable");
 return id;
}
export async function accept(db,id,email){
 const row=await db.prepare(`UPDATE ranger_invites SET accepted=? WHERE id=? AND email=? AND expires>? AND cancelled=0 AND accepted IS NULL
  AND EXISTS(SELECT 1 FROM ops_memberships WHERE email=ranger_invites.owner AND active=1 AND role='admin' AND province_code=ranger_invites.province)
  RETURNING province`).bind(new Date().toISOString(),id,email,Date.now()).first();
 if(!row)throw new CaseError(403,"invalid_invite");
}
const form=(action,fields,label)=>`<form method="post" action="${path}"><input type="hidden" name="action" value="${action}">${fields}<button>${label}</button></form>`;
const hidden=(name,value)=>`<input type="hidden" name="${name}" value="${escape(value)}">`;
const link=id=>"https://chayrung.vn"+path+"?invite="+id;
async function desk(req,env,catalog){
 const db=env.DB;
 const token=req.headers.get("Cf-Access-Jwt-Assertion");
 if(!token||!env.ACCESS_TEAM_DOMAIN||!env.ACCESS_AUD)throw new CaseError(401,"login");
 const email=await validateAccess(token,env.ACCESS_TEAM_DOMAIN,env.ACCESS_AUD);
 const name=code=>catalog.find(x=>x.code===code)?.name_vi;
 let f=new URL(req.url).searchParams,action="",notice="";
 if(req.method==="POST"){
  sameOriginWrite(req);
  if(!req.headers.get("content-type")?.startsWith("application/x-www-form-urlencoded")||Number(req.headers.get("content-length")??Infinity)>4096)throw new CaseError(400,"form");
  f=new URLSearchParams(await req.text());action=f.get("action");
  if(action==="accept"){
   await accept(db,f.get("invite")||"",email);
   return Response.redirect(new URL("/kiem-lam",req.url).href,303);
  }
 }
 if(f.has("invite")){
  const row=await db.prepare("SELECT * FROM ranger_invites WHERE id=? AND email=? AND expires>? AND cancelled=0 AND accepted IS NULL").bind(f.get("invite"),email,Date.now()).first();
  if(!row)throw new CaseError(403,"invite");
  return page(`<h1>Lời mời kiểm lâm</h1><p>${escape(email)} · ${escape(row.unit)} · ${name(row.province)}</p>${form("accept",hidden("invite",row.id),"Nhận quyền cán bộ")}`);
 }
 const {results}=await db.prepare("SELECT province_code,role FROM ops_memberships WHERE email=? AND active=1").bind(email).all();
 const provinces=[...new Set(results.map(r=>r.province_code))].filter(name);
 const admins=provinces.filter(p=>results.some(r=>r.province_code===p&&r.role==="admin"));
 const p=f.get("province"),canMail=env.RANGER_MAIL||env.RESEND_API_KEY&&env.RANGER_FROM,canChat=await botName(env);
 if(!provinces.length||action&&!provinces.includes(p))throw new CaseError(403,"scope");
 if(action==="invite"&&admins.includes(p)){
  const to=(f.get("email")||"").trim().toLowerCase(),unit=(f.get("unit")||"").trim();
  if(!/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(to)||to.length>254||!unit||unit.length>160)throw new CaseError(400,"fields");
  const id=await issue(db,email,to,p,unit);
  notice="Đã tạo liên kết. Hãy sao chép và gửi cho người nhận.";
  if(canMail&&f.get("send")==="yes"){
   const ok=await mail(env,to,"Lời mời kiểm lâm · "+name(p),"Đăng nhập bằng email được mời trong 72 giờ. "+link(id),id).catch(()=>false);
   notice=ok?"Đã chuyển lời mời đến dịch vụ email.":"Gửi email chưa thành công. Hãy sao chép liên kết.";
  }
 }else if(action==="cancel"&&admins.includes(p)){
  await db.prepare("UPDATE ranger_invites SET cancelled=1 WHERE id=? AND province=? AND accepted IS NULL").bind(f.get("id"),p).run();
  notice="Đã hủy lời mời đang chờ.";
 }else if(action==="email"&&canMail){
  await db.prepare("INSERT OR REPLACE INTO ranger_channels VALUES(?,?,'email',?,?)").bind(email,p,email,new Date().toISOString()).run();
 }else if(action==="telegram"&&canChat){
  const code=crypto.randomUUID();
  await db.batch([db.prepare("DELETE FROM ranger_links WHERE email=? AND province=?").bind(email,p),
    db.prepare("INSERT INTO ranger_links VALUES(?,?,?,?)").bind(code,email,p,Date.now()+600000)]);
  notice=`<a href="https://t.me/${canChat}?start=${code}">Mở Telegram và nhấn Start cho ${name(p)}</a>. Liên kết riêng có hiệu lực 10 phút. Tải lại sau 5 phút để kiểm tra.`;
 }else if(action==="off"){
  await db.prepare("DELETE FROM ranger_channels WHERE email=? AND province=? AND channel=?").bind(email,p,f.get("channel")).run();
  await db.prepare("DELETE FROM ranger_links WHERE email=? AND province=?").bind(email,p).run();
 }else if(action)throw new CaseError(403,"scope");
 let html=`<a href="/kiem-lam">← Kiểm lâm</a> · <a href="/intelligence">Xu hướng theo tỉnh</a><h1>Địa bàn phụ trách</h1>${escape(email)}<p role="status">${notice}</p>`;
 if(admins.length===catalog.length)html+="<p><b>Super Admin · "+admins.length+" tỉnh, thành</b></p>";
 if(admins.length){
  html+='<section><h2>Mời kiểm lâm</h2><p>Chọn một tỉnh trong phạm vi quản trị cho mỗi lời mời. Cần cấp quyền đăng nhập Cloudflare Access riêng cho email này. Liên kết dùng một lần trong 72 giờ.</p>'+form("invite",
   '<label>Email<input type="email" name="email" required></label><label>Đơn vị<input name="unit" required maxlength="160"></label><label>Địa bàn<select name="province">'+admins.map(code=>`<option value="${code}">${name(code)}</option>`).join("")+'</select></label>'+
   (canMail?'<label>Gửi qua email<select name="send"><option value="no">Chỉ tạo liên kết</option><option value="yes">Gửi ngay</option></select></label>':''),"Tạo lời mời");
  const pending=await db.prepare(`SELECT id,email,province FROM ranger_invites WHERE accepted IS NULL AND cancelled=0 AND expires>? AND province IN (SELECT province_code FROM ops_memberships WHERE email=? AND active=1 AND role='admin') ORDER BY expires DESC LIMIT 50`).bind(Date.now(),email).all();
  for(const r of pending.results)html+='<p>'+escape(r.email)+' · '+name(r.province)+'</p><input aria-label="Liên kết mời" readonly value="'+link(r.id)+'">'+form("cancel",hidden("province",r.province)+hidden("id",r.id),"Hủy lời mời");
  html+='</section>';
 }
 const active=(await db.prepare("SELECT province,channel FROM ranger_channels WHERE email=?").bind(email).all()).results;
 html+='<h2>Cảnh báo chủ động</h2><p>Email và Telegram báo ghi nhận điểm nhiệt chờ duyệt, vụ cháy rừng đã xác nhận và cập nhật thu hồi. <a href="/kiem-lam?alerts=1">Bật Web Push cho ghi nhận mới</a> hoặc <a href="/theo-doi">theo dõi vụ việc trên trình duyệt</a>.</p>';
 for(const code of provinces){
  html+='<section><b>'+name(code)+'</b>';
  for(const [key,label,ready] of [["email","Email",canMail],["telegram","Telegram",canChat]]){
   const on=active.some(r=>r.province===code&&r.channel===key);
   html+=on||ready?form(on?"off":key,hidden("province",code)+hidden("channel",key),(on?"Tắt ":"Bật ")+label):"<p>"+label+" · chưa cấu hình</p>";
  }
  html+='</section>';
 }
 return page(html);
}
export async function ranger(req,env,catalog){
 try{
  if(!env?.DB||env.P1_ENABLED!=="true")throw new CaseError(503,"disabled");
  if(new URL(req.url).pathname==="/intelligence")return req.method==="GET"?page(await intelligence(env.DB,catalog),200,true):page("GET",405);
  if(!["GET","POST"].includes(req.method))return page("GET / POST",405);
  return await desk(req,env,catalog);
 }catch(e){
  return page('<p>Không thể thực hiện. Kiểm tra tài khoản, quyền địa bàn, thông tin thành viên hoặc hạn lời mời.</p><a href="/kiem-lam/dia-ban">Quay lại</a>',e instanceof CaseError?e.status:503);
 }
}
export async function tick(env,catalog,now){
 const db=env.DB;
 const work=[connect(env).then(()=>dispatch(env,catalog))];
 if(now.getUTCMinutes()<5||!await db.prepare("SELECT 1 FROM ranger_state WHERE k='trends'").first()){
  if(now.getUTCHours()===18||!await db.prepare("SELECT 1 FROM ranger_state WHERE k='trends'").first())work.push(refresh(env,catalog,now));
  work.push(db.batch([db.prepare("DELETE FROM ranger_links WHERE expires<?").bind(+now),db.prepare("DELETE FROM ranger_invites WHERE expires<?").bind(+now-7*86400000),db.prepare("DELETE FROM ranger_delivery WHERE retry<?").bind(+now-3*86400000)]));
 }
 await Promise.all(work);
}
