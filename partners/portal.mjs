import { proposal } from "./sponsorship.mjs";
import { uid } from "./common.mjs";
import { tools } from "./tools.mjs";

function terrain() {
  const lines = Array.from(
    { length: 26 },
    (_, i) =>
      `<path transform="translate(${i * 10 - 125} ${i * 7 - 100})" d="M-200 265 C35 240 75 360 206 208 S418 186 490 20 S710 70 740 -100"/>`,
  ).join("");
  return `<svg class="terrain" viewBox="0 0 480 320" aria-hidden="true" fill="none">
 <g stroke="#81aa86" stroke-opacity=".46">${lines}</g>
 <g stroke="#abcfb6" stroke-dasharray="4 7"><path d="M270 0v320M0 145h480"/></g>
 <circle cx="270" cy="145" r="98" fill="#d6ffab" fill-opacity=".06" stroke="#dbf9b8" stroke-dasharray="3 5"/>
 <circle cx="270" cy="145" r="52" stroke="#dbf9b8"/><circle cx="270" cy="145" r="16" fill="#f98d4b" stroke="#fff4d5" stroke-width="4"/>
 <path d="M36 265h84m-84-6v12m84-12v12M437 48l8-24 8 24-8-5z" stroke="#e8f4d6"/>
 <text x="38" y="253" fill="#e8f4d6" font-size="14">5 km</text></svg>`;
}
export function portal(env, en, tier = null) {
  const message = proposal(tier, en);
  const t = (vi, eng) => (en ? eng : vi);
  const nonce = uid("n"),
    site = env.TURNSTILE_SITE_KEY,
    ready =
      /^[a-zA-Z0-9_-]{10,100}$/.test(site ?? "") && !!env.TURNSTILE_SECRET;
  const descriptions = [
    "Tổng hợp theo địa bàn",
    "Tra cứu điểm nhiệt",
    "Xem hồ sơ cháy rừng",
    "Xem cấp nguy cơ và chỉ số thử nghiệm",
    "Kiểm tra quanh vị trí đã chia sẻ",
    "Đồng bộ đính chính và thu hồi",
  ];
  const title = t(
    "Dữ liệu cháy rừng cho ứng dụng của bạn",
    "Wildfire data for your application",
  );
  const html = `<!doctype html><html lang="${en ? "en" : "vi"}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
 <title>${title} · FireTrace MCP</title><link rel="canonical" href="https://chayrung.vn/mcp"><link rel="icon" href="/favicon.svg">
 <style nonce="${nonce}">
 *{box-sizing:border-box}html{scroll-padding:24px}body{margin:0;background:#f8f8f2;color:#142f27;font:16px/1.55 system-ui,sans-serif}
 header,main,footer{max-width:1160px;margin:auto;padding:0 28px}header,nav,.row,.actions{display:flex;gap:20px;align-items:center;flex-wrap:wrap}
 header{justify-content:space-between;padding-block:22px}a{color:inherit;text-underline-offset:4px;font-weight:600}nav a,.btn,header a{text-decoration:none}nav a:hover{text-decoration:underline}
 .logo{font-size:21px;font-weight:800;display:flex;align-items:center;gap:9px}.logo small{font-weight:500;font-size:14px;border-left:1px solid #9fb1a7;padding-left:12px}
 .hero,.split{display:grid;grid-template-columns:1.12fr 1fr;align-items:center;gap:5%}.hero{background:#123d31;color:#fcfff4;overflow:hidden;border-radius:24px;position:relative}
 .hero article{padding:50px 0 52px 46px;position:relative;z-index:1}.terrain{width:100%;height:100%;object-fit:cover;position:absolute;right:-27%;top:0;pointer-events:none;mask-image:linear-gradient(90deg,transparent 10%,#000 32%)}
 .tag{font-size:12px;text-transform:uppercase;font-weight:750;letter-spacing:.12em;color:#486454}.hero .tag{color:#b5e89f}
 h1,h2,h3{line-height:1.17;text-wrap:balance;letter-spacing:-.035em;margin:12px 0 16px}h1{font-size:clamp(36px,4vw,54px)}h2{font-size:clamp(27px,3vw,36px)}h3{font-size:22px}
 .hero p{color:#d1e3da;font-size:17px}.actions{margin-top:26px}.btn,button{display:inline-block;border:0;border-radius:10px;font:inherit;font-weight:700;padding:13px 18px;background:#c4ef9f;color:#143d30;cursor:pointer}
 .btn:hover,button:hover{filter:brightness(.95)}button{background:#175844;color:white}button:disabled{opacity:.55;cursor:default}
 .split{padding-block:48px;align-items:start;border-bottom:1px solid #cfd9cf}.split p,footer,small{color:#486257}.split article{max-width:470px}
 .list{margin:0}.list div{border-bottom:1px solid #cfd9cf;padding:10px 0}.list div:first-child{padding-top:0}.list div:last-child{border:0}code{font-size:14px;color:#1a674b;font-weight:bold;overflow-wrap:anywhere}dd{margin:2px 0;font-size:15px}
 .offer{margin-top:25px;padding:20px 0;border-top:1px solid #d3ddd3}.offer a{color:#15583b}
 form{background:white;border-radius:18px;border:1px solid #d7dfd6;padding:27px}label{display:block;font-weight:600;margin-bottom:15px;font-size:15px}input,select,textarea{display:block;font:inherit;font-weight:400;border:1px solid #9cb0a6;padding:10px;border-radius:7px;width:100%;color:inherit;background:white;margin-top:6px}textarea{resize:vertical}
 .check{display:flex;gap:10px;font-weight:400;font-size:14px}.check input{width:18px;height:18px;flex-shrink:0;accent-color:#18523e;margin:2px 0}
 form button{width:100%;margin-top:10px}output{display:block;font-weight:600;margin-top:12px;color:#184c35}output[role=alert]{color:#962d12}
 footer{padding-block:26px;font-size:14px}summary{cursor:pointer;font-weight:bold}pre{font-size:13px;white-space:pre-wrap;overflow-wrap:anywhere;background:#e8efe6;padding:14px;border-radius:10px}
 @media(max-width:790px){header,main,footer{padding-inline:16px}header,nav{gap:12px;font-size:14px}.hero,.split{display:block}.terrain{opacity:.22;right:-53%;width:137%}.hero article{padding:34px 23px}.split{padding:30px 0}.split article{max-width:none}.list{margin-top:26px}form{padding:18px}.hero p{font-size:16px}.actions{gap:14px}.logo{font-size:19px}}
 </style></head><body><header><a href="/" class="logo"><img src="/brand/mark.svg" width="31" height="31" alt="">FireTrace <small>MCP</small></a><nav><a href="/">${t("Bản đồ", "Map")}</a><a href="#join">${t("Hợp tác & tài trợ", "Partnerships")}</a><a href="/mcp?lang=${en ? "vi" : "en"}${message ? "&amp;tier="+tier+"#apply" : ""}">${en ? "VI" : "EN"}</a></nav></header>
 <main><section class="hero">${terrain()}<article><span class="tag">FireTrace · ${t("Chương trình đối tác", "Partner program")}</span><h1>${title}</h1>
 <p>${t("Kết nối bản đồ, trợ lý AI hoặc hệ thống giám sát với dữ liệu FireTrace đã đối chiếu theo địa bàn tại Việt Nam.", "Connect maps, AI assistants and monitoring systems to reviewed FireTrace data across Vietnam.")}</p>
 <div class="actions"><a class="btn" href="#apply" data-intent="access">${t("Đăng ký MCP", "Apply for MCP")}</a><a href="#tools">${t("Xem 6 công cụ", "Explore 6 tools")}</a></div></article></section>
 <section class="split" id="tools"><article><span class="tag">01 / MCP · API · Webhook</span><h2>${t("Từ điểm nhiệt đến hồ sơ cháy rừng", "From hotspots to reviewed incidents")}</h2>
 <p>${t("Một điểm nhiệt là một lượt quan sát. Nhiều lượt có thể thuộc cùng một vụ. Hồ sơ cho biết căn cứ xác minh, còn tình trạng ngoài hiện trường có thể chưa rõ.", "Several observations can relate to a single fire. A reviewed case describes the evidence. Current fire activity may still be unknown.")}</p>
 <p>${t("FireTrace Risk Index 0–100 đang thử nghiệm. Điểm số không phải xác suất cháy hay cấp cảnh báo chính thức. Thiếu dữ liệu không có nghĩa là an toàn.", "The experimental 0–100 FireTrace Risk Index is neither a probability nor an official warning. Missing data does not imply safety.")}</p>
 <details><summary>${t("Hướng dẫn tích hợp", "Integration guide")}</summary><p>${t("Máy chủ đã được duyệt dùng Bearer token. Mỗi đơn vị được gọi 30 lần/phút, tối đa 500 lần/ngày và 50 kết quả/trang. Giữ khóa trên máy chủ.", "Approved servers use bearer tokens. Each organization may call 30 times/minute and 500 times/day, with up to 50 items/page. Keep credentials server-side.")}</p>
 <pre>POST https://chayrung.vn/mcp
Authorization: Bearer $FIRETRACE_KEY
Accept: application/json, text/event-stream
Content-Type: application/json

{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"get_fire_summary","arguments":{"period":"24h"}}}</pre>
 <p>${t("API JSON dùng POST /mcp/v1 với nội dung của params. Lưu next_cursor khi gọi get_changes và xóa hồ sơ bị thu hồi. Webhook tùy chọn chỉ thông báo có cập nhật.", "POST the params object to /mcp/v1 for JSON. Save next_cursor from get_changes and remove withdrawn records. Optional webhooks signal updates only.")}</p></details>
 </article><dl class="list">${tools.map((x, i) => `<div><dt><code>${x.name}</code></dt><dd>${t(descriptions[i], x.description)}</dd></div>`).join("")}</dl></section>
 <section class="split" id="join"><article><span class="tag">02 / ${t("Đồng hành", "Join us")}</span><h2>${t("Cùng bảo vệ rừng Việt Nam", "Help protect Vietnam’s forests")}</h2>
 <p><strong>${ready ? t("Đang nhận hồ sơ. Quyền truy vấn sẽ được mở sau khi hoàn tất thẩm định và kiểm tra dữ liệu.", "Applications are open. Data access requires approval and release checks.") : t("Đang chuẩn bị tiếp nhận hồ sơ.", "Applications are not open yet.")}</strong></p>
 <p>${t("FireTrace mời doanh nghiệp và các nhóm dự án dùng dữ liệu miễn phí trong giai đoạn thí điểm. Chúng tôi kiểm tra website, xác minh người đại diện qua email và duyệt phạm vi từng hồ sơ trước khi cấp khóa.", "Businesses and projects may join the free pilot. We review the website, verify the representative by email and agree on coverage before issuing a key.")}</p>
 <div class="offer"><h3>${t("Hợp tác dữ liệu và nghiên cứu", "Data and research partnerships")}</h3><p>${t("Bạn có dữ liệu thực địa hoặc đang phát triển ứng dụng cho địa phương? Hãy cùng đối chiếu điểm nhiệt, kiểm định chỉ số nguy cơ và cải thiện thông tin cho người dân.", "Share field observations, evaluate the risk index or build local tools that help communities interpret fire information.")}</p><a href="#apply" data-intent="cooperate">${t("Đề xuất hợp tác", "Propose a partnership")}</a></div>
 <div class="offer"><h3>${t("Tài trợ cho FireTrace", "Sponsor FireTrace")}</h3><p>${t("Hỗ trợ chi phí hạ tầng, dữ liệu và xác minh thực địa để bản đồ cộng đồng tiếp tục được duy trì miễn phí. Tài trợ không ảnh hưởng đến kết quả xác minh hay quyền truy cập MCP.", "Support hosting, data and field checks to keep the community map free. Sponsorship has no bearing on incident reviews or MCP approval.")}</p><p><a href="/dong-hanh${en ? "?lang=en" : ""}">${t("Xem ba gói tài trợ năm 2027", "Explore 2027 sponsorship tiers")} →</a></p><a href="#apply" data-intent="sponsor">${t("Trao đổi về tài trợ", "Discuss sponsorship")}</a></div></article>
 <form id="apply" method="post" action="/mcp/register"><h3>${t("Gửi thông tin đơn vị", "Tell us about your organization")}</h3>
 <label>${t("Bạn quan tâm đến", "Interest")}<select name="intent"><option value="access">${t("Đăng ký truy cập MCP", "MCP access")}</option><option value="cooperate">${t("Hợp tác", "Cooperation")}</option><option value="sponsor"${message ? " selected" : ""}>${t("Tài trợ", "Sponsorship")}</option></select></label>
 <label>${t("Loại hình", "Organization type")}<select name="kind" required><option value="">${t("Chọn loại hình", "Select type")}</option><option value="business">${t("Doanh nghiệp", "Business")}</option><option value="project">${t("Dự án", "Project")}</option></select></label>
 <label>${t("Tên công ty hoặc dự án", "Company or project name")}<input required name="name" autocomplete="organization" minlength="2" maxlength="140"></label>
 <label>Website<input required name="website" type="url" placeholder="https://" autocomplete="url" maxlength="300" pattern="https://.*"></label>
 <label>Email ${t("liên hệ", "address")}<input required name="email" type="email" autocomplete="email" maxlength="254"></label>
 <label>${t("Mục đích, địa bàn hoặc đề xuất", "Use case, area or proposal")}<textarea name="purpose" required rows="3" minlength="10" maxlength="800">${message}</textarea></label>
 <label class="check"><input type="checkbox" name="consent" required>${t("Tôi đại diện đơn vị này và đồng ý để FireTrace lưu thông tin để xét duyệt và liên hệ. Hồ sơ chưa được cấp quyền được giữ tối đa 90 ngày kể từ lần xử lý cuối.", "I represent this organization and agree to storage for review and follow-up. Inactive applications are retained for up to 90 days after last review.")}</label>
 ${ready ? `<div class="cf-turnstile" data-sitekey="${site}" data-size="flexible" data-action="partner"></div>` : ""}
 <button ${ready ? "" : "disabled"}>${t("Gửi đăng ký", "Submit")}</button><output aria-live="polite">${ready ? "" : t("Biểu mẫu chưa mở nhận hồ sơ.", "Applications are not open yet.")}</output></form></section>
 </main><footer>FireTrace · <a href="/about">${t("Phương pháp và nguồn dữ liệu", "Methods and attribution")}</a> · <a href="/">chayrung.vn</a></footer>
 <script nonce="${nonce}">const form=document.querySelector("form"),out=form.querySelector("output"),btn=form.querySelector("button");
 const original=form.elements.purpose.defaultValue;
 function setIntent(){
   const purpose=form.elements.purpose;
   if(!original)return;
   if(form.elements.intent.value!=="sponsor" && purpose.value===original) purpose.value="";
   else if(form.elements.intent.value==="sponsor" && !purpose.value)purpose.value=original;
 }
 form.elements.intent.onchange=setIntent;
 document.querySelectorAll("[data-intent]").forEach(a=>a.onclick=()=>{form.elements.intent.value=a.dataset.intent;setIntent();out.textContent=btn.disabled?out.textContent:"";form.elements.intent.focus({preventScroll:true})});
 form.onsubmit=async e=>{e.preventDefault();if(btn.disabled)return;btn.disabled=true;out.textContent="…";
 const data=Object.fromEntries(new FormData(form));data.token=data["cf-turnstile-response"];data.consent=form.elements.consent.checked;
 if(!data.token){btn.disabled=false;out.setAttribute("role","alert");out.textContent="${t("Vui lòng hoàn tất xác thực bên trên trước khi gửi.", "Please complete verification before submitting.")}";return}
 try{const res=await fetch("/mcp/register",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)});
 if(res.status!==202)throw Error();form.reset();out.setAttribute("role","status");out.textContent="${t("Đã nhận thông tin. FireTrace sẽ liên hệ qua email. Bạn chưa được cấp khóa MCP.", "Received. FireTrace will follow up by email. No MCP key has been issued.")}"}
 catch{out.setAttribute("role","alert");out.textContent="${t("Chưa gửi được. Kiểm tra thông tin, website HTTPS và xác thực rồi thử lại.", "Submission failed. Check the HTTPS website, fields and verification, then retry.")}"}
 finally{btn.disabled=false;window.turnstile?.reset()}};</script>
 ${ready ? '<script async defer src="https://challenges.cloudflare.com/turnstile/v0/api.js"></script>' : ""}</body></html>`;
  return new Response(html, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": `default-src 'none'; style-src 'nonce-${nonce}'; img-src 'self'; script-src 'nonce-${nonce}' https://challenges.cloudflare.com; connect-src 'self' https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`,
    },
  });
}
