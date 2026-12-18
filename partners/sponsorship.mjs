import { uid } from "./common.mjs";

const tiers = [
  ["community", "Đồng hành", "Community", 30,
    "Duy trì bản đồ miễn phí", "Keep the map free",
    "Trang trải chi phí vận hành, lưu trữ và theo dõi gián đoạn để người dân tra cứu bản đồ mỗi ngày.",
    "Help cover hosting, storage and service monitoring so people can check the map every day.",
    "Ghi tên trên trang đối tác và nhận báo cáo kết quả cuối năm.",
    "A listing on our partners page and a year-end report."],
  ["development", "Phát triển", "Development", 100,
    "Kiểm tra chất lượng dữ liệu", "Improve data quality",
    "Hỗ trợ đối chiếu lượt quan sát giữa các nguồn và rà soát điểm nhiệt gần khu dân cư.",
    "Help match observations across sources and review hotspots near residential areas.",
    "Gồm quyền lợi gói Đồng hành, logo trên trang đối tác và báo cáo sáu tháng một lần.",
    "Community benefits, a logo on our partners page and reports every six months."],
  ["strategic", "Chiến lược", "Strategic", 250,
    "Xác minh tại địa phương", "Support field verification",
    "Thí điểm xác minh tại một địa bàn, tập huấn cho nhóm phụ trách và đánh giá kết quả độc lập.",
    "Fund a local verification pilot, training for the field team and an independent evaluation.",
    "Gồm quyền lợi gói Phát triển, báo cáo hằng quý và một buổi chia sẻ kết quả thí điểm.",
    "Development benefits, quarterly reports and a session to share pilot findings."],
];

export function proposal(tier, en) {
  const match = tiers.find(t => t[0] === tier);
  if (!match) return "";
  return en ? "We would like to discuss the " + match[2] + " sponsorship tier for 2027."
    : "Chúng tôi muốn trao đổi về gói tài trợ " + match[1] + " năm 2027.";
}

// Decorative landscape. It contains no observation or location data.
function forest() {
  const pines = (seed, n, y, color, height) => {
    const random = () => ((seed = seed * 16807 % 2147483647) / 2147483647);
    return Array.from({ length: n }, (_, i) => {
      const x = Math.round(i * 640/n), base = Math.round(y - 0.10*x + 17*Math.sin(x/93));
      const h = Math.round(height*(0.35 + random()*.65));
      return `<use href="#pine" x="${x}" y="${base-h}" width="${Math.round(h*.68)}" height="${h}" fill="${color}"/>`;
    }).join("");
  };
  return `<svg viewBox="0 0 640 410" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" preserveAspectRatio="xMidYMax slice">
  <defs><linearGradient id="sky" x2="0" y2="1"><stop stop-color="#d1e5d4"/><stop offset=".67" stop-color="#ffe9bb"/></linearGradient>
  <symbol id="pine" viewBox="0 0 68 100"><path d="M34 0L17 37l8-3L9 63l10-4L1 91l30-6v15h6V85l30 6-18-32 10 4-16-29 8 3Z"/></symbol></defs>
  <path fill="url(#sky)" d="M0 0h640v410H0z"/><circle cx="406" cy="144" r="71" fill="#ffa65b"/>
  <path fill="#b6c9a2" d="M0 180 92 114l92 50 48-24 98 52 40-13 79 21 101-71 90 39v242H0Z"/>
  <path fill="#749d82" d="M0 158q94-6 212 66t245-25l80-38 103-32v281H0Z"/>
  <path fill="#48846d" d="M0 206Q99 153 238 232t402-37v215H0Z"/>
  <path stroke="#2a5849" stroke-width="2.6" fill="none" d="M156 94q10-2 17 5 5-10 16-12m7 29q7-1 12 4 4-8 12-9m-81 12q7-1 12 4 4-8 12-9"/>
  ${pines(17,76,314,"#286452",76)}
  <path fill="#286452" d="M0 295Q150 330 346 252T640 233V410H0Z"/>
  ${pines(31,46,376,"#144839",125)}
  <path fill="#144839" d="M0 352Q190 393 368 301T640 298V410H0Z"/>
  <g fill="#0b322a"><use href="#pine" x="36" y="184" width="170" height="248"/><use href="#pine" x="130" y="254" width="122" height="180"/><use href="#pine" x="476" y="185" width="177" height="254"/><path d="M0 328q195 80 400 35t240-24v71H0Z"/></g></svg>`;
}

export function sponsorship(en) {
  const t = (vi,eng) => en ? eng : vi;
  const nonce = uid("s");
  const base = "/dong-hanh", lang = en ? "en" : "vi";
  const partner = en ? "/mcp?lang=en" : "/mcp";
  const title = t("Đồng hành cùng FireTrace", "Support FireTrace");
  const intro = t("Cùng duy trì bản đồ cháy rừng miễn phí cho cộng đồng, kiểm tra các điểm nhiệt và hỗ trợ xác minh tại địa phương.",
    "Help keep Vietnam’s wildfire map free, improve hotspot reviews and support local verification.");
  const html = `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${title} 2027</title><meta name="description" content="${intro}">
  <link rel="canonical" href="https://chayrung.vn/dong-hanh${en?"?lang=en":""}">
  <link rel="alternate" hreflang="vi" href="https://chayrung.vn/dong-hanh"><link rel="alternate" hreflang="en" href="https://chayrung.vn/dong-hanh?lang=en">
  <link rel="icon" href="/favicon.svg"><style nonce="${nonce}">
  *{box-sizing:border-box}html{scroll-padding:22px}body{margin:0;background:#faf9f2;color:#133c31;font:16px/1.6 system-ui,sans-serif}
  header,main,footer{max-width:1192px;margin:auto;padding:0 28px}header,nav,.logo,footer,.actions{display:flex;align-items:center;gap:22px;flex-wrap:wrap}
  header,footer{justify-content:space-between;padding-block:23px}a{color:inherit;font-weight:650;text-underline-offset:5px}
  nav a,.logo{text-decoration:none}a:hover{text-decoration:underline}a:focus-visible{outline:3px solid #cb632e;outline-offset:5px}
  .logo{font-size:21px;gap:9px;font-weight:800}.lang{border:1px solid #aec4b7;border-radius:20px;padding:3px 12px;font-size:14px}
  .hero{background:#103d32;color:#fffef6;border-radius:22px;display:grid;grid-template-columns:1.08fr 1fr;overflow:hidden}
  .copy{padding:clamp(30px,4vw,58px)}.land{position:relative;overflow:hidden;min-height:300px}
  svg{display:block;position:absolute;width:100%;height:100%}
  h1,h2,h3{margin:12px 0 18px;line-height:1.12;letter-spacing:-.038em;text-wrap:balance}
  h1{font-size:clamp(38px,4.1vw,58px)}h2{font-size:clamp(28px,3vw,38px)}h3{font-size:25px}
  p{margin:0 0 14px;color:#426356}.hero p{color:#dfefe6;font-size:17px}.eyebrow{font-weight:750;font-size:12px;letter-spacing:.13em;text-transform:uppercase}
  .hero .eyebrow{color:#c4ef9f}.btn{display:inline-block;background:#c4ef9f;color:#123f32;padding:12px 20px;text-decoration:none;border-radius:10px;margin-top:12px}
  #plans{padding:54px 0 42px}.plans{display:grid;grid-template-columns:repeat(3,1fr);gap:34px;margin-top:30px}
  article{display:flex;flex-direction:column;border-top:3px solid #347360;padding-top:17px}
  article:nth-child(2){border-color:#cf7436}article:nth-child(3){border-color:#91ad67}
  .price{font-size:23px;letter-spacing:-.03em;color:#123d31;font-weight:750}small{font-size:15px;font-weight:450;letter-spacing:0}
  article strong{margin:4px 0 8px;font-size:17px}article a{margin-top:auto;padding-top:12px;color:#115440}
  .note{max-width:67ch}.end{background:#e7efe4;border-radius:18px;padding:32px 38px;margin:0 0 26px;display:grid;grid-template-columns:1fr 1.3fr;gap:5%}
  .end p:last-child{margin:0}footer{font-size:14px;border-top:1px solid #c8d7ca}
  @media(max-width:820px){header,main,footer{padding-inline:18px}.hero,.plans,.end{display:block}.land{min-height:0;aspect-ratio:2.15}
  header,nav{gap:13px;font-size:14px}.logo{font-size:19px}.hero .copy,.end{padding:26px 22px}article{margin-top:30px}
  #plans{padding:34px 0}article a{padding-top:3px}.hero p{font-size:16px}.end h2{font-size:26px}}
  </style></head><body>
  <header><a class="logo" href="/"><img src="/brand/mark.svg" width="32" height="32" alt="">FireTrace</a>
  <nav><a href="/">${t("Bản đồ","Map")}</a><a href="${partner}">MCP</a><a class="lang" href="${base}?lang=${en?"vi":"en"}" hreflang="${en?"vi":"en"}">${en?"VI":"EN"}</a></nav></header>
  <main><section class="hero"><div class="copy"><span class="eyebrow">${t("Chương trình tài trợ","Sponsorship program")} 2027</span>
  <h1>${title}</h1><p>${intro}</p><a class="btn" href="#plans">${t("Xem ba gói tài trợ","Compare the three tiers")} ↓</a></div>
  <div class="land">${forest()}</div></section>
  <section id="plans"><h2>${t("Chọn cách bạn muốn đóng góp","Choose how to contribute")}</h2>
  <p class="note">${t("Các mức dưới đây là đề xuất cho 12 tháng. FireTrace sẽ trao đổi với đơn vị về phạm vi, ngân sách và cách báo cáo trước khi hai bên xác nhận.",
  "These proposed amounts cover 12 months. We will agree on scope, budget and reporting with your organization before either party commits.")}</p>
  <div class="plans">${tiers.map(([id,vi,eng,price,work,task,desc,summary,benefit,benefits])=>`<article>
  <h3>${t(vi,eng)}</h3><p class="price">${price} ${t("triệu đồng","million VND")} <small>/ ${t("năm","year")}</small></p>
  <strong>${t(work,task)}</strong><p>${t(desc,summary)}</p><p>${t(benefit,benefits)}</p>
  <a href="/mcp?lang=${lang}&amp;tier=${id}#apply">${t("Trao đổi gói "+vi,"Discuss "+eng)} →</a></article>`).join("")}</div></section>
  <section class="end"><div><h2>${t("Minh bạch và độc lập","Transparency and independence")}</h2></div><div>
  <p>${t("FireTrace chỉ ghi nhận tên và logo khi đơn vị đồng ý. Báo cáo sử dụng số liệu tổng hợp và không chứa thông tin người báo tin hoặc tọa độ gốc.",
  "We publish names and logos with permission. Reports contain aggregate results and exclude reporter details and original coordinates.")}</p>
  <p>${t("Tài trợ không ảnh hưởng đến xác minh vụ việc, quyền truy cập MCP hay hạn mức dữ liệu. Mọi hồ sơ truy cập đều được xét duyệt riêng.",
  "Sponsorship has no influence on fire verification, MCP access or data quotas. We review access applications separately.")}</p>
  <p>${t("Biểu mẫu chỉ tiếp nhận đề xuất từ doanh nghiệp và dự án. Bạn không cần thanh toán khi gửi thông tin.",
  "The form accepts proposals from businesses and projects. No payment is collected.")}</p></div></section></main>
  <footer><span>FireTrace 2027</span><a href="${partner}#join">${t("Hợp tác dữ liệu và nghiên cứu","Data and research partnerships")}</a></footer></body></html>`;
  return new Response(html, {headers:{
    "Content-Type":"text/html; charset=utf-8", "Cache-Control":"no-store",
    "X-Content-Type-Options":"nosniff", "Referrer-Policy":"no-referrer",
    "Content-Security-Policy":`default-src 'none'; style-src 'nonce-${nonce}'; img-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`,
  }});
}
