import { uid } from "./common.mjs";
// This page is returned only after Access JWT verification and an explicit admin lookup.
export function consolePage() {
  const nonce = uid("n");
  return new Response(
    `<!doctype html><html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
 <title>FireTrace · Duyệt đối tác</title><style nonce="${nonce}">
 body{font:16px/1.6 system-ui;color:#183729;background:#f5f7f3;max-width:960px;margin:32px auto;padding:0 18px}
 article,dialog{padding:22px;background:white;border:1px solid #cfdbd5;border-radius:16px;margin-bottom:18px;overflow-wrap:anywhere}
 h2,p{margin:0 0 10px}label{display:block;margin:10px 0}button,input{padding:9px;border:1px solid #a9bbb1;border-radius:7px;font:inherit}
 button{cursor:pointer;background:#16573e;color:white;margin:4px}button:disabled{opacity:.5}pre{white-space:pre-wrap;overflow-wrap:anywhere}
 dialog{max-width:min(660px,84vw);margin:auto}dialog::backdrop{background:#123a31aa}</style>
 <h1>Hồ sơ đối tác FireTrace</h1><p>Kiểm tra website, xác minh qua email rằng người đăng ký đại diện cho đơn vị và đối chiếu mục đích sử dụng. Chỉ duyệt địa bàn cần thiết.</p>
 <main></main><button id="more">Xem thêm</button><dialog><strong>Chỉ hiển thị một lần</strong><p>Chuyển khóa qua kênh bảo mật đã xác minh. Đóng cửa sổ để xóa khóa khỏi màn hình.</p><pre></pre><button>Đã lưu và đóng</button></dialog>
 <script nonce="${nonce}">
 const main=document.querySelector('main'),more=document.querySelector('#more'),modal=document.querySelector('dialog');
 const uri='/api/ops/partners';let cursor='';
 const elem=(parent,tag,value)=>{const e=document.createElement(tag);e.textContent=value;parent.append(e);return e};
 modal.querySelector('button').onclick=()=>modal.close();modal.onclose=()=>{modal.querySelector('pre').textContent=''};
 function render(v){
 const card=elem(main,'article','');
 elem(card,'h2',v.name);elem(card,'p',[v.kind,v.intent,v.status,new Date(v.consent).toLocaleDateString('vi-VN')].join(' · '));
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
 card.textContent=v.name+' · '+result.status;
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
 async function load(){more.disabled=true;
 try{const r=await fetch(uri+'?before='+encodeURIComponent(cursor||'~'),{headers:{Accept:'application/json'}});
 if(!r.ok)throw Error();const {applications,next}=await r.json();applications.forEach(render);cursor=next;more.hidden=!next;
 if(!main.children.length)elem(main,'p','Chưa có hồ sơ.');
 }catch{alert('Không thể tải hồ sơ. Kiểm tra phiên đăng nhập.')}finally{more.disabled=false}}
 more.onclick=load;load();</script></html>`,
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
