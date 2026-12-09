import { FIRMS_ATTRIBUTION } from "../config.ts";
import type { Article } from "./articles.ts";
import {
  DISCLAIMER,
  PLAIN_A_EN,
  PLAIN_A_VI,
  PLAIN_Q_EN,
  PLAIN_Q_VI,
  SITE_FOOTER,
  SITE_NAME,
  canonicalUrl,
  escapeHtml,
  ogCardForPath,
  ogImageUrl,
} from "./copy.ts";
import type { ProvincePageData } from "../province/page.ts";
import { aboutGraph, articleGraph, articlesIndexGraph, homeGraph, pageFaqs, provinceGraph, type SchemaNode } from "./jsonld.ts";
import { provinceViewHtml } from "./province-view.ts";
import { provinceCrumbs, provinceForest, type ProvincePage } from "./provinces.ts";

export interface SpaTags {
  styles: string;
  scripts: string;
}

export interface DocumentModel {
  title: string;
  descriptionVi: string;
  descriptionEn: string;
  path: string | null;
  hydrate: "map" | "page" | "fire";
  status: 200 | 404;
  noindex?: boolean;
  ogType: "website" | "article";
  body: string;
  graph: SchemaNode[];
  tags: SpaTags;
}

const BRAND_HEAD = `<meta name="theme-color" content="#f3f0e8" media="(prefers-color-scheme: light)" />
<meta name="theme-color" content="#1c1917" media="(prefers-color-scheme: dark)" />
<link rel="icon" href="/favicon.ico" sizes="any" />
<link rel="icon" href="/favicon.svg" type="image/svg+xml" />
<link rel="apple-touch-icon" href="/apple-touch-icon.png" />
<link rel="manifest" href="/site.webmanifest" />`;

const CSS = `<style>
body.seo-page { margin: 0; background: #f3f0e8; color: #1c1917; font: 18px/1.55 "Be Vietnam Pro", "Segoe UI", sans-serif; }
body.seo-page, body.seo-page #app { height: auto; min-height: 100%; }
body.seo-page a { color: #9a3412; overflow-wrap: anywhere; }
body.seo-page .seo { max-width: 46rem; margin: 0 auto; padding: 1.5rem 1.25rem 3rem; }
body.seo-page [hidden] { display: none !important; }
body.seo-page .seo header { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 1rem; align-items: baseline; }
body.seo-page .seo header a.brand { display: inline-flex; flex-direction: row; align-items: center; gap: 0.5rem; }
body.seo-page .logo { width: 32px; height: 32px; display: block; }
body.seo-page .seo nav { display: flex; flex-wrap: wrap; gap: 1rem; }
body.seo-page .seo h1 { font-size: 2rem; line-height: 1.2; margin: 1rem 0 0.5rem; }
body.seo-page .disclaimer { background: #fff7ed; border-left: 4px solid #c2410c; padding: 0.75rem 1rem; }
body.seo-page .seo-provinces { display: grid; grid-template-columns: repeat(auto-fill, minmax(14rem, 1fr)); gap: 0.35rem 1rem; padding: 0; list-style: none; }
body.seo-page .crumbs { padding: 0; list-style: none; display: flex; flex-wrap: wrap; gap: 0.35rem; color: #57534e; }
body.seo-page .crumbs li:not(:last-child)::after { content: "/"; margin-left: 0.35rem; }
body.seo-page .plain-answer { margin: 1rem 0; }
body.seo-page .plain-answer h2 { font-size: 1.15rem; margin: 0.75rem 0 0.25rem; }
body.seo-page .plain-answer p { margin: 0.25rem 0 0.75rem; }
body.seo-page .site-footer { margin-top: 2rem; padding-top: 1rem; border-top: 1px solid #d6d3d1; color: #57534e; font-size: 0.95rem; }
body.seo-page .site-footer p { margin: 0; }
body.seo-page .about-switch { display: flex; flex-wrap: wrap; gap: 0.5rem; align-items: center; margin: 0.75rem 0; }
body.seo-page .about-hero { margin: 1rem 0 1.5rem; padding: clamp(1.25rem, 4vw, 2rem); background: #173f35; color: #fff; border-radius: 1rem; }
body.seo-page .about-hero h1 { margin: 0.5rem 0; color: inherit; }
body.seo-page .about-kicker { margin: 0; font-size: 0.85rem; font-weight: 600; letter-spacing: 0.06em; }
body.seo-page .about-lead { margin-bottom: 0; font-size: 1.1rem; }
body.seo-page .about-support { margin: 1.5rem 0; padding: 1.25rem; border: 1px solid #a8a29e; border-radius: 1rem; }
body.seo-page .about-support h2 { margin-top: 0; }
body.seo-page a.about-coffee { display: inline-flex; align-items: center; gap: 0.5rem; min-height: 44px; padding: 0.5rem 1rem; background: #ffdd00; color: #171717; font-weight: 700; border-radius: 0.6rem; text-decoration: none; }
body.seo-page a.about-coffee:hover { background: #f0c900; }
body.seo-page a.about-coffee:focus-visible { outline: 3px solid currentColor; outline-offset: 3px; }
body.seo-page .about-switch a, body.seo-page .about-switch button {
  min-height: 44px; padding: 0 14px; border-radius: 999px; border: 1px solid #1c1917;
  background: #fff; color: #1c1917; font: 600 16px/44px "Be Vietnam Pro", "Segoe UI", sans-serif;
  text-decoration: none; cursor: pointer;
}
@media (prefers-color-scheme: dark) {
  body.seo-page { background: #1c1917; color: #f6f3ec; }
  body.seo-page a { color: #fe9929; }
  body.seo-page .disclaimer { background: #3a2c24; border-left-color: #d95f0e; }
  body.seo-page .crumbs { color: #d2c6b8; }
  body.seo-page .site-footer { border-top-color: #44403c; color: #d2c6b8; }
}
</style>`;

export function extractSpaTags(html: string): SpaTags {
  const links = html.match(/<link\b[^>]*>/gi) ?? [];
  const styles = links
    .filter((tag) => /rel=["']stylesheet["']/i.test(tag) || /rel=["']modulepreload["']/i.test(tag))
    .join("");
  const scripts = (html.match(/<script\b[^>]*\bsrc=["'][^"']+["'][^>]*>\s*<\/script>/gi) ?? [])
    .filter((tag) => /type=["']module["']/i.test(tag))
    .join("");
  return { styles, scripts };
}

function jsonLd(graph: readonly SchemaNode[]): string {
  if (graph.length === 0) return "";
  const payload = JSON.stringify({ "@context": "https://schema.org", "@graph": graph }).replaceAll("<", "\\u003c");
  return `<script type="application/ld+json">${payload}</script>`;
}

function disclaimer(): string {
  return `<p class="disclaimer"><strong>${escapeHtml(DISCLAIMER)}</strong></p>`;
}

function faqBlock(items: readonly { name: string; text: string }[]): string {
  const rendered = items
    .map((faq) => `<section><h3>${escapeHtml(faq.name)}</h3><p>${escapeHtml(faq.text)}</p></section>`)
    .join("");
  return `<section><h2>Câu hỏi thường gặp / Common questions</h2>${rendered}</section>`;
}

function plainAnswer(): string {
  return `<section class="plain-answer">
<h2>${escapeHtml(PLAIN_Q_VI)}</h2>
<p lang="vi">${escapeHtml(PLAIN_A_VI)}</p>
<h2 lang="en">${escapeHtml(PLAIN_Q_EN)}</h2>
<p lang="en">${escapeHtml(PLAIN_A_EN)}</p>
</section>`;
}

function siteFooter(province = false): string {
  const links = SITE_FOOTER.map((link) => `<a href="${escapeHtml(link.href)}">${province && link.label.includes(" / ") ? provinceLang(...(link.label.split(" / ").map(escapeHtml) as [string,string])) : escapeHtml(link.label)}</a>`).join(" · ");
  return `<footer class="site-footer"><p>${links}</p></footer>`;
}

function shell(main: string, showPlain = true, province = false): string {
  const mark = `<picture><source srcset="/brand/mark-dark.svg" media="(prefers-color-scheme: dark)" /><img class="logo" src="/brand/mark.svg" alt="" width="32" height="32" /></picture>`;
  return `<header><a class="brand" href="/">${mark}${SITE_NAME}</a><nav aria-label="Site"><a href="/">${province ? provinceLang("Bản đồ","Map") : "Bản đồ / Map"}</a><a href="/bai-viet">${province ? provinceLang("Bài viết","Articles") : "Bài viết / Articles"}</a><a href="/about">${province ? provinceLang("Giới thiệu","About") : "Giới thiệu / About"}</a></nav></header>${showPlain ? plainAnswer() : ""}${main}${siteFooter(province)}`;
}

export function homeBody(): string {
  const links = provinceForest()
    .map(({ page, children }) => {
      const childList =
        children.length === 0
          ? ""
          : `<ul>${children
              .map(
                (child) =>
                  `<li><a href="/tinh/${child.slug}">${escapeHtml(child.fullNameVi)} / ${escapeHtml(child.fullNameEn)}</a></li>`,
              )
              .join("")}</ul>`;
      return `<li><a href="/tinh/${page.slug}">${escapeHtml(page.nameVi)} / ${escapeHtml(page.nameEn)}</a>${childList}</li>`;
    })
    .join("");
  return shell(`
    <h1>${SITE_NAME}</h1>
    <p>Nơi vệ tinh thấy nhiệt / Where a satellite saw heat.</p>
    ${disclaimer()}
    <p>FireTrace là bản đồ điểm nhiệt vệ tinh tại Việt Nam. Dữ liệu lấy từ NASA FIRMS. FireTrace is a map of satellite hotspots in Vietnam. The data comes from NASA FIRMS.</p>
    <p>Tên 36 địa bàn theo Nghị quyết 202/2025/QH15, gồm Đặc khu Hoàng Sa (TP Đà Nẵng) và Đặc khu Trường Sa (tỉnh Khánh Hòa). Ranh giới lấy từ OpenStreetMap, giấy phép ODbL 1.0. Names of the 36 areas follow Resolution 202/2025/QH15, including Hoang Sa Special Zone (Da Nang) and Truong Sa Special Zone (Khanh Hoa). Boundaries are OpenStreetMap under ODbL 1.0.</p>
    ${faqBlock(pageFaqs("Việt Nam", "Vietnam"))}
    <section><h2>Tỉnh thành / Provinces</h2><ul class="seo-provinces">${links}</ul></section>
  `);
}

const GIBS_ACKNOWLEDGEMENT =
  "We acknowledge the use of imagery provided by services from NASA's Global Imagery Browse Services (GIBS), part of NASA's Earth Science Data and Information System (ESDIS).";

const ARTISTIC_ATTRIBUTION = "© OpenStreetMap contributors © OpenMapTiles © OpenFreeMap";

const ABOUT_LANG_SCRIPT = `<script>
(function () {
  var key = "firetrace-lang";
  function apply(lang) {
    document.querySelectorAll("[data-lang]").forEach(function (node) {
      node.hidden = node.getAttribute("data-lang") !== lang;
    });
    document.documentElement.lang = lang;
    var heading = Array.from(document.querySelectorAll("h1")).find(function (node) {
      return !node.closest("[hidden]");
    });
    if (heading) document.title = heading.innerText.trim().replace(/\\s+/g, " ") + " — FireTrace";
    document.querySelectorAll("[data-lang-toggle]").forEach(function (button) {
      button.setAttribute("data-lang-toggle", lang === "vi" ? "en" : "vi");
      button.textContent = lang === "vi" ? "English" : "Tiếng Việt";
    });
    try { localStorage.setItem(key, lang); } catch (e) {}
  }
  var lang = "vi";
  try { if (localStorage.getItem(key) === "en") lang = "en"; } catch (e) {}
  apply(lang);
  document.addEventListener("click", function (event) {
    var button = event.target.closest && event.target.closest("[data-lang-toggle]");
    if (button) apply(button.getAttribute("data-lang-toggle"));
  });
})();
</script>`;

function pageLang(vi: string, en: string): string {
  return `<span data-lang="vi" lang="vi">${vi}</span><span data-lang="en" lang="en" hidden>${en}</span>`;
}

function localizedDisclaimer(): string {
  return `<p class="disclaimer"><strong>${pageLang("Điểm nhiệt không phải đám cháy đã xác nhận", "A hotspot is not a confirmed fire")}</strong></p>`;
}

function localizedPlainAnswer(): string {
  return `<section class="plain-answer"><h2>${pageLang(escapeHtml(PLAIN_Q_VI), escapeHtml(PLAIN_Q_EN))}</h2><p>${pageLang(escapeHtml(PLAIN_A_VI), escapeHtml(PLAIN_A_EN))}</p></section>`;
}

function localizedFooter(): string {
  const links = SITE_FOOTER.map((link) => {
    const [vi, en] = link.label.split(" / ");
    return `<a href="${escapeHtml(link.href)}">${en ? pageLang(escapeHtml(vi), escapeHtml(en)) : escapeHtml(vi)}</a>`;
  }).join(" · ");
  return `<footer class="site-footer"><p>${links}</p></footer>`;
}

function localizedShell(main: string): string {
  const mark = `<picture><source srcset="/brand/mark-dark.svg" media="(prefers-color-scheme: dark)" /><img class="logo" src="/brand/mark.svg" alt="" width="32" height="32" /></picture>`;
  return `<header><a class="brand" href="/">${mark}${SITE_NAME}</a><nav><a href="/">${pageLang("Bản đồ", "Map")}</a><a href="/bai-viet">${pageLang("Bài viết", "Articles")}</a><a href="/about">${pageLang("Giới thiệu", "About")}</a></nav></header><p class="about-switch"><button type="button" data-lang-toggle="en" data-testid="page-lang">English</button></p>${localizedPlainAnswer()}${main}${localizedFooter()}${ABOUT_LANG_SCRIPT}`;
}

/** One language on screen. The other stays in the HTML so the switcher and search engines can read it. */
export function aboutBody(): string {
  const mark = `<picture><source srcset="/brand/mark-dark.svg" media="(prefers-color-scheme: dark)" /><img class="logo" src="/brand/mark.svg" alt="" width="32" height="32" /></picture>`;
  const gibs = escapeHtml(GIBS_ACKNOWLEDGEMENT);
  const firms = escapeHtml(FIRMS_ATTRIBUTION);
  const artistic = escapeHtml(ARTISTIC_ATTRIBUTION);
  return `
    <header><a class="brand" href="/">${mark}${SITE_NAME}</a><nav aria-label="Site"><a href="/"><span data-lang="vi">Bản đồ</span><span data-lang="en" hidden>Map</span></a><a href="/about"><span data-lang="vi">Giới thiệu</span><span data-lang="en" hidden>About</span></a></nav></header>
    <nav aria-label="Breadcrumb"><ol class="crumbs"><li><a href="/">FireTrace</a></li><li><span data-lang="vi">Giới thiệu</span><span data-lang="en" hidden>About</span></li></ol></nav>
    <p class="about-switch"><a class="chip" href="/" data-testid="home-link"><span data-lang="vi">Về bản đồ</span><span data-lang="en" hidden>Back to the map</span></a> <button type="button" class="chip" data-testid="about-lang" data-lang-toggle="en">English</button></p>
    <div data-lang="vi" data-testid="about">
      <section class="about-hero" lang="vi">
        <p class="about-kicker">DỰ ÁN PHI LỢI NHUẬN · ORANGE CLOUD</p>
        <h1>FireTrace — Vì những cánh rừng Việt Nam</h1>
        <p class="about-lead">Kết nối dữ liệu vệ tinh với cộng đồng, để mỗi người có thể hiểu hơn về nguy cơ cháy rừng và cùng góp sức bảo vệ rừng.</p>
      </section>
      <h2>Vì sao FireTrace ra đời?</h2>
      <p>Rừng bảo vệ nguồn nước, đa dạng sinh học và sinh kế của người dân. FireTrace là dự án cộng đồng phi lợi nhuận của Orange Cloud, hướng đến việc đưa dữ liệu về cháy rừng và môi trường đến mọi người một cách dễ hiểu, miễn phí và minh bạch.</p>
      <h2>FireTrace giúp bạn làm gì?</h2>
      <ul>
        <li>Theo dõi điểm nhiệt vệ tinh và diễn biến theo thời gian trên bản đồ Việt Nam.</li>
        <li>Tìm hiểu đặc điểm rừng, thời tiết và thông tin bảo vệ rừng tại các địa phương.</li>
        <li>Hỗ trợ tuyên truyền phòng cháy, chữa cháy rừng cho người dân, cộng đồng và lực lượng làm công tác bảo vệ rừng.</li>
      </ul>
      <p class="disclaimer"><strong>Điểm nhiệt không phải đám cháy đã xác nhận.</strong> Đây không phải dịch vụ cảnh báo chính thức. Luôn đối chiếu thông tin với cơ quan chức năng.</p>
      <p data-testid="about-contact">Khi có việc khẩn, hãy gọi 114 (cứu hỏa).</p>
      <section class="about-support">
        <h2>Cùng bảo vệ rừng</h2>
        <p>FireTrace được xây dựng vì cộng đồng. Nếu dự án hữu ích với bạn, một khoản ủng hộ tự nguyện sẽ giúp duy trì và phát triển công cụ, cải thiện dữ liệu và nội dung giáo dục về rừng.</p>
        <a class="about-coffee" data-testid="about-donate-vi" href="https://buymeacoffee.com/sycule" target="_blank" rel="noopener noreferrer">☕ Buy Me a Coffee</a>
        <h3>Hợp tác và đóng góp</h3>
        <p>Chúng tôi chào đón sự hợp tác từ lực lượng biên phòng, kiểm lâm, nhà nghiên cứu, tổ chức bảo tồn, trường học và cộng đồng trong việc chia sẻ dữ liệu, kiến thức và sáng kiến bảo vệ rừng.</p>
        <p>Email: <a data-testid="about-email-vi" href="mailto:info@orangecloud.vn">info@orangecloud.vn</a></p>
      </section>
      <h2>Nguồn dữ liệu và tính minh bạch</h2>
      <ul data-testid="about-sources">
        <li>Ảnh vệ tinh của NASA. ${gibs}</li>
        <li>${firms}</li>
        <li>Bản đồ vẽ. ${artistic}</li>
      </ul>
      <p>Giờ trên bản đồ là lần vệ tinh ghi nhận nhiệt mới nhất, theo giờ Việt Nam (UTC+7). Dữ liệu được làm mới nhiều lần trong ngày. Vệ tinh không gửi số liệu ngay.</p>
      <p>Ranh giới tỉnh là cơ sở dữ liệu phái sinh của OpenStreetMap, giấy phép ODbL 1.0. Tên theo Nghị quyết 202/2025/QH15.</p>
      <h2>Phương pháp</h2>
      <p data-testid="about-citation">Nguyễn Ngọc Thạch, Đặng Ngô Bảo Toàn và Phạm Xuân Cảnh, VNU Journal of Science: Earth and Environmental Sciences 33(3), trang 53–66 (2017). https://doi.org/10.25073/2588-1094/vnuees.4088</p>
      <p data-testid="about-result">Trên 10 ô năm 2025, chỉ số AHP xếp ngày có điểm nhiệt kém hơn chọn ngẫu nhiên (AUC 0.461), còn mô hình logistic đạt AUC 0.825.</p>
      <section><h2>Câu hỏi thường gặp</h2>
        <section><h3>Điểm nhiệt trên FireTrace có phải đám cháy đã xác nhận không?</h3><p>Điểm nhiệt không phải đám cháy đã xác nhận. Mỗi điểm trên FireTrace là nơi vệ tinh ghi nhận nhiệt.</p></section>
        <section><h3>FireTrace lấy dữ liệu nhiệt từ đâu?</h3><p>FireTrace lấy điểm nhiệt từ NASA FIRMS (MODIS và VIIRS). ${firms}</p></section>
        <section><h3>Tên tỉnh trên FireTrace theo văn bản nào?</h3><p>Tên tỉnh trên FireTrace theo Nghị quyết 202/2025/QH15 và Quyết định 19/2025/QĐ-TTg. Ranh giới là OpenStreetMap, giấy phép ODbL 1.0.</p></section>
      </section>
    </div>
    <div data-lang="en" hidden>
      <section class="about-hero" lang="en">
        <p class="about-kicker">NONPROFIT PROJECT · ORANGE CLOUD</p>
        <h1>FireTrace — For Vietnam’s forests</h1>
        <p class="about-lead">Connecting satellite data with communities so everyone can better understand wildfire risks and help protect forests.</p>
      </section>
      <h2>Why FireTrace exists</h2>
      <p>Forests protect water resources, biodiversity and livelihoods. FireTrace is a nonprofit community project by Orange Cloud, making wildfire and environmental information accessible, free and transparent.</p>
      <h2>What FireTrace helps you do</h2>
      <ul>
        <li>Explore satellite hotspots and changes over time on a map of Vietnam.</li>
        <li>Learn about local forests, weather and forest protection.</li>
        <li>Support wildfire prevention education for residents, communities and forest protection teams.</li>
      </ul>
      <p class="disclaimer"><strong>A hotspot is not a confirmed fire.</strong> This is not an official warning service. Always check information with the relevant authorities.</p>
      <p>In an emergency, call 114 (fire).</p>
      <section class="about-support">
        <h2>Help protect forests</h2>
        <p>FireTrace is built for the community. If you find it useful, a voluntary contribution helps maintain and develop the tools, improve data and expand forest education content.</p>
        <a class="about-coffee" data-testid="about-donate-en" href="https://buymeacoffee.com/sycule" target="_blank" rel="noopener noreferrer">☕ Buy Me a Coffee</a>
        <h3>Partnerships and contributions</h3>
        <p>We welcome collaboration with border guard and forest protection teams, researchers, conservation organizations, schools and communities to share data, knowledge and forest conservation initiatives.</p>
        <p>Email: <a data-testid="about-email-en" href="mailto:info@orangecloud.vn">info@orangecloud.vn</a></p>
      </section>
      <h2>Data sources and transparency</h2>
      <ul>
        <li>Satellite imagery from NASA. ${gibs}</li>
        <li>${firms}</li>
        <li>Drawn map. ${artistic}</li>
      </ul>
      <p>The time on the map is the latest heat a satellite recorded, in Vietnam time (UTC+7). The feed is refreshed several times a day. Satellites do not send data instantly.</p>
      <p>Province boundaries are a Derivative Database of OpenStreetMap under ODbL 1.0. Names follow Resolution 202/2025/QH15.</p>
      <h2>Methodology</h2>
      <p data-testid="about-citation-en">Nguyễn Ngọc Thạch, Đặng Ngô Bảo Toàn, and Phạm Xuân Cảnh, VNU Journal of Science: Earth and Environmental Sciences 33(3), pages 53–66 (2017). https://doi.org/10.25073/2588-1094/vnuees.4088</p>
      <p data-testid="about-result-en">On 10 places in 2025, the AHP index ranked days with satellite heat worse than chance (AUC 0.461), while the logistic model reached AUC 0.825.</p>
      <section><h2>Common questions</h2>
        <section><h3>Is a hotspot on FireTrace a confirmed fire?</h3><p>A hotspot is not a confirmed fire. Each dot on FireTrace is a place a satellite recorded heat.</p></section>
        <section><h3>Where does FireTrace get its hotspot data?</h3><p>FireTrace gets its hotspots from NASA FIRMS (MODIS and VIIRS). ${firms}</p></section>
        <section><h3>Which text sets the province names on FireTrace?</h3><p>Province names on FireTrace follow Resolution 202/2025/QH15 and Decision 19/2025/QĐ-TTg. Boundaries are OpenStreetMap under the Open Database License 1.0.</p></section>
      </section>
    </div>
    ${localizedPlainAnswer()}
    ${localizedFooter()}
    ${ABOUT_LANG_SCRIPT}
  `;
}

/** Retain both translations in the document, but show only the selected language. */
function provinceLang(vi: string, en: string): string {
  return `<span data-province-lang="vi" lang="vi">${vi}</span><span data-province-lang="en" lang="en" hidden>${en}</span>`;
}

export function provinceBody(page: ProvincePage, data: ProvincePageData): string {
  const l = (vi: string, en: string) => provinceLang(escapeHtml(vi), escapeHtml(en));
  const former = page.oldProvinces.length
    ? `<p>${l("Gồm các địa bàn trước đây: ", "Includes the former areas: ")}${escapeHtml(page.oldProvinces.join(", "))}.</p>`
    : "";
  const parent = page.kind === "archipelago" && page.parentNameVi && page.parentSlug
    ? `<p>${l("Thuộc ", "Part of ")}<a href="/tinh/${escapeHtml(page.parentSlug)}">${l(page.parentNameVi, page.parentNameEn ?? page.parentNameVi)}</a>.</p>`
    : "";
  const crumbList = provinceCrumbs(page).map((item,index,items) => {
    const label = index === items.length - 1 ? l(page.fullNameVi,page.fullNameEn)
      : index > 0 && page.parentNameEn ? l(item.name,page.parentNameEn) : escapeHtml(item.name);
    return index === items.length - 1 ? `<li>${label}</li>` : `<li><a href="${escapeHtml(item.path)}">${label}</a></li>`;
  }).join("");
  const faq = [
    [`Điểm nhiệt tại ${page.fullNameVi} có phải đám cháy đã xác nhận không?`, `Is a hotspot in ${page.fullNameEn} a confirmed fire?`,
     "Điểm nhiệt không phải đám cháy đã xác nhận. Mỗi điểm là chỗ vệ tinh thấy nhiệt.", "A hotspot is not a confirmed fire. Each dot is a place a satellite saw heat, not a fire confirmed on the ground."],
    [`Dữ liệu nhiệt tại ${page.fullNameVi} lấy từ đâu?`, `Where do the hotspots for ${page.fullNameEn} come from?`,
     "Các điểm nhiệt lấy từ NASA FIRMS (MODIS và VIIRS).", "The hotspots come from NASA FIRMS (MODIS and VIIRS)."],
    ["Tên tỉnh theo văn bản nào?", "Which documents define the province names?",
     "Tên theo Nghị quyết 202/2025/QH15 và Quyết định 19/2025/QĐ-TTg. Ranh giới từ OpenStreetMap, giấy phép ODbL 1.0.", "Names follow Resolution 202/2025/QH15 and Decision 19/2025/QĐ-TTg. Boundaries are from OpenStreetMap under ODbL 1.0."],
  ].map(([qvi,qen,avi,aen]) => `<section><h3>${l(qvi,qen)}</h3><p>${l(avi,aen)}</p></section>`).join("");
  return shell(`
    <nav aria-label="Breadcrumb"><ol class="crumbs">${crumbList}</ol></nav>
    <h1>${l(page.fullNameVi,page.fullNameEn)}</h1>
    <details class="province-background"><summary>${l("Thông tin hành chính","Administrative information")}</summary>
    <p>${l(page.fullNameVi,page.fullNameEn)}. ${l("Mã","Code")}: ${escapeHtml(page.code)}.</p>
    <p>${l(`Trang này mô tả điểm nhiệt vệ tinh trong địa bàn ${page.nameVi}. Đây chưa phải danh sách đám cháy đã kiểm tra dưới đất.`, `This page describes satellite hotspots in ${page.nameEn}. It is not a list of fires checked on the ground.`)}</p>
    ${former}
    ${parent}
    <p>${l("Tên theo Nghị quyết 202/2025/QH15 và Quyết định 19/2025/QĐ-TTg. Ranh giới lấy từ OpenStreetMap, giấy phép ODbL 1.0.","Names follow Resolution 202/2025/QH15 and Decision 19/2025/QĐ-TTg. Boundaries are OpenStreetMap under ODbL 1.0.")}</p>
    </details>
    ${provinceViewHtml(data)}
    <p><a href="/">${l("Mở bản đồ","Open the map")}</a></p>
    <details class="province-background"><summary>${l("Câu hỏi thường gặp","Common questions")}</summary>
    <section><h2>${l(PLAIN_Q_VI,PLAIN_Q_EN)}</h2><p>${l(PLAIN_A_VI,PLAIN_A_EN)}</p></section>
    ${faq}<p>${l("Ghi nhận dữ liệu và hình ảnh từ NASA FIRMS, thuộc NASA LANCE và NASA ESDIS.", FIRMS_ATTRIBUTION)}</p>
    </details>
  `, false, true);
}

/** Citation ids stay in the markdown for the publish check. The page shows links, not `[id]` or backticks. */
function inline(text: string): string {
  const cleaned = text.replace(/`([^`]*)`/g, "$1").replace(/\s*\[[a-z0-9]+(?:-[a-z0-9]+)*\](?!\()/g, "");
  const pattern = /(\[[^\]]+\]\(https?:\/\/[^)\s]+\)|https?:\/\/[^\s<]+|\/bai-viet\/[a-z0-9-]+|\*\*[^*]+\*\*)/g;
  let html = "";
  let last = 0;
  for (const match of cleaned.matchAll(pattern)) {
    const index = match.index ?? 0;
    html += escapeHtml(cleaned.slice(last, index));
    html += renderToken(match[0]);
    last = index + match[0].length;
  }
  return html + escapeHtml(cleaned.slice(last));
}

function renderToken(token: string): string {
  const linked = /^\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)$/.exec(token);
  if (linked) return anchor(linked[2], linked[1]);
  if (token.startsWith("**") && token.endsWith("**")) return `<strong>${escapeHtml(token.slice(2, -2))}</strong>`;
  if (token.startsWith("/bai-viet/")) return anchor(token, token);
  const href = token.replace(/[.,;:)]+$/, "");
  return anchor(href, href) + escapeHtml(token.slice(href.length));
}

function anchor(href: string, label: string): string {
  return `<a href="${escapeHtml(href)}">${escapeHtml(label)}</a>`;
}

function paragraphs(text: string): string {
  return text
    .split(/\n{2,}/)
    .map((part) => part.trim())
    .filter((part) => part !== "")
    .map((part) => block(part))
    .join("");
}

/** Bold and the two list shapes used in the article markdown. Everything else stays a paragraph. */
function block(part: string): string {
  const lines = part
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "");
  if (lines.length > 0 && lines.every((line) => line.startsWith("- "))) {
    return `<ul>${lines.map((line) => `<li>${inline(line.slice(2))}</li>`).join("")}</ul>`;
  }
  if (lines.length > 0 && lines.every((line) => /^\d+\.\s/.test(line))) {
    return `<ol>${lines.map((line) => `<li>${inline(line.replace(/^\d+\.\s/, ""))}</li>`).join("")}</ol>`;
  }
  return `<p>${inline(part)}</p>`;
}

export function articleBody(article: Article): string {
  const faq = article.faqs.length ? `<section><h2>${pageLang("Câu hỏi thường gặp", "Common questions")}</h2>${article.faqs.map((item) => `<section><h3>${pageLang(escapeHtml(item.qVi), escapeHtml(item.qEn))}</h3><p>${pageLang(escapeHtml(item.aVi), escapeHtml(item.aEn))}</p></section>`).join("")}</section>` : "";
  return localizedShell(`
    <nav aria-label="Breadcrumb"><ol class="crumbs"><li><a href="/">FireTrace</a></li><li>${pageLang(escapeHtml(article.titleVi), escapeHtml(article.titleEn))}</li></ol></nav>
    <article>
      <h1>${pageLang(escapeHtml(article.titleVi), escapeHtml(article.titleEn))}</h1>
      <p><time datetime="${escapeHtml(article.updated)}">${escapeHtml(article.updated)}</time></p>
      ${localizedDisclaimer()}
      <div data-lang="vi" lang="vi">${paragraphs(article.bodyVi)}</div>
      <div data-lang="en" lang="en" hidden>${paragraphs(article.bodyEn)}</div>
    </article>
    ${faq}
  `);
}

export function notFoundBody(): string {
  return shell(`
    <h1>Không tìm thấy trang / Page not found</h1>
    ${disclaimer()}
    <p>Địa chỉ này không có trên FireTrace. This address is not on FireTrace.</p>
    <p><a href="/">Về bản đồ / Back to the map</a></p>
  `);
}

export function homeDocument(tags: SpaTags): DocumentModel {
  return {
    title: `${SITE_NAME} — Nơi vệ tinh thấy nhiệt`,
    descriptionVi: "Bản đồ điểm nhiệt vệ tinh tại Việt Nam. Điểm nhiệt không phải đám cháy đã xác nhận.",
    descriptionEn: "A map of satellite hotspots in Vietnam. A hotspot is not a confirmed fire.",
    path: "/",
    hydrate: "map",
    status: 200,
    ogType: "website",
    body: homeBody(),
    graph: homeGraph(),
    tags,
  };
}

export function aboutDocument(tags: SpaTags): DocumentModel {
  return {
    title: `Giới thiệu — ${SITE_NAME}`,
    descriptionVi: "FireTrace là dự án phi lợi nhuận của Orange Cloud, cung cấp dữ liệu điểm nhiệt vệ tinh miễn phí để hỗ trợ bảo vệ rừng Việt Nam. Điểm nhiệt không phải đám cháy đã xác nhận.",
    descriptionEn: "FireTrace is Orange Cloud’s nonprofit community project providing free satellite hotspot data to support forest protection in Vietnam. Hotspots are not confirmed fires.",
    path: "/about",
    hydrate: "page",
    status: 200,
    ogType: "website",
    body: aboutBody(),
    graph: aboutGraph(),
    tags,
  };
}

export function provinceDocument(page: ProvincePage, data: ProvincePageData, tags: SpaTags): DocumentModel {
  return {
    title:
      page.kind === "archipelago"
        ? `${page.fullNameVi} / ${page.fullNameEn} — ${SITE_NAME}`
        : `${page.fullNameVi} — ${SITE_NAME}`,
    descriptionVi: `Điểm nhiệt vệ tinh tại ${page.fullNameVi}. Điểm nhiệt không phải đám cháy đã xác nhận.`,
    descriptionEn: `Satellite hotspots in ${page.fullNameEn}. A hotspot is not a confirmed fire.`,
    path: `/tinh/${page.slug}`,
    hydrate: "page",
    status: 200,
    ogType: "website",
    body: provinceBody(page, data),
    graph: provinceGraph(page),
    tags,
  };
}

export function articlesIndexDocument(articles: readonly Article[], tags: SpaTags): DocumentModel {
  const items = articles
    .map(
      (article) =>
        `<li><a href="/bai-viet/${escapeHtml(article.slug)}">${pageLang(escapeHtml(article.titleVi), escapeHtml(article.titleEn))}</a></li>`,
    )
    .join("");
  return {
    title: `Bài viết / Articles — ${SITE_NAME}`,
    descriptionVi: "Các bài về điểm nhiệt, mùa cháy, và giới hạn của dữ liệu. Điểm nhiệt không phải đám cháy đã xác nhận.",
    descriptionEn: "Articles on hotspots, fire season, and the limits of the data. A hotspot is not a confirmed fire.",
    path: "/bai-viet",
    hydrate: "page",
    status: 200,
    ogType: "website",
    body: localizedShell(`
      <nav aria-label="Breadcrumb"><ol class="crumbs"><li><a href="/">FireTrace</a></li><li>${pageLang("Bài viết", "Articles")}</li></ol></nav>
      <h1>${pageLang("Bài viết", "Articles")}</h1>
      ${localizedDisclaimer()}
      <ul>${items}</ul>
    `),
    graph: articlesIndexGraph(),
    tags,
  };
}

export function articleDocument(article: Article, tags: SpaTags): DocumentModel {
  return {
    title: `${article.titleVi} — ${SITE_NAME}`,
    descriptionVi: `${article.descriptionVi} Điểm nhiệt không phải đám cháy đã xác nhận.`,
    descriptionEn: `${article.descriptionEn} A hotspot is not a confirmed fire.`,
    path: `/bai-viet/${article.slug}`,
    hydrate: "page",
    status: 200,
    ogType: "article",
    body: articleBody(article),
    graph: articleGraph(article),
    tags,
  };
}

/**
 * `/fire/<id>`: the SPA renders the deep dive from `/api/verified-fires/<id>`.
 * Not indexed: the estimates on it change every few hours.
 */
export function fireDocument(id: string, tags: SpaTags): DocumentModel {
  return {
    title: `Chi tiết đám cháy / Fire details — ${SITE_NAME}`,
    descriptionVi: "Chi tiết một đám cháy rừng đã được báo chí xác nhận: điểm khởi phát, gió, mức độ, và vùng có nguy cơ (ước tính). Điểm nhiệt không phải đám cháy đã xác nhận.",
    descriptionEn: "Details of a news-verified forest fire, with estimates. A hotspot is not a confirmed fire.",
    path: `/fire/${id}`,
    hydrate: "fire",
    status: 200,
    noindex: true,
    ogType: "article",
    body: shell(`
      <h1>Chi tiết đám cháy / Fire details</h1>
      ${disclaimer()}
      <p>Đang tải… / Loading…</p>
      <noscript><p>Trang này cần JavaScript. This page needs JavaScript.</p></noscript>
    `),
    graph: [],
    tags,
  };
}

export function notFoundDocument(): DocumentModel {
  return {
    title: `Không tìm thấy trang / Page not found — ${SITE_NAME}`,
    descriptionVi: "Không tìm thấy trang. Điểm nhiệt không phải đám cháy đã xác nhận.",
    descriptionEn: "Page not found. A hotspot is not a confirmed fire.",
    path: null,
    hydrate: "page",
    status: 404,
    ogType: "website",
    body: notFoundBody(),
    graph: [],
    tags: { styles: "", scripts: "" },
  };
}

export function renderDocument(doc: DocumentModel): string {
  const canonical = doc.path ? canonicalUrl(doc.path) : "";
  const canonicalTags =
    doc.path == null
      ? ""
      : `<link rel="canonical" href="${escapeHtml(canonical)}" />
<link rel="alternate" hreflang="vi" href="${escapeHtml(canonical)}" />
<link rel="alternate" hreflang="en" href="${escapeHtml(canonical)}" />
<link rel="alternate" hreflang="x-default" href="${escapeHtml(canonical)}" />
<meta property="og:url" content="${escapeHtml(canonical)}" />`;
  const robots = doc.status === 404 || doc.noindex ? `<meta name="robots" content="noindex" />` : "";
  const card = doc.path == null ? null : ogImageUrl(ogCardForPath(doc.path));
  const image =
    card == null
      ? ""
      : `<meta property="og:image" content="${escapeHtml(card)}" />
<meta property="og:image:alt" content="${escapeHtml(DISCLAIMER)}" />
<meta name="twitter:image" content="${escapeHtml(card)}" />`;
  return `<!doctype html>
<html lang="vi">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
${BRAND_HEAD}
<title>${escapeHtml(doc.title)}</title>
<meta name="description" lang="vi" content="${escapeHtml(doc.descriptionVi)}" />
<meta name="description" lang="en" content="${escapeHtml(doc.descriptionEn)}" />
${robots}
${canonicalTags}
<meta property="og:type" content="${doc.ogType}" />
<meta property="og:site_name" content="${SITE_NAME}" />
<meta property="og:title" content="${escapeHtml(doc.title)}" />
<meta property="og:description" lang="vi" content="${escapeHtml(doc.descriptionVi)}" />
<meta property="og:description" lang="en" content="${escapeHtml(doc.descriptionEn)}" />
<meta property="og:locale" content="vi_VN" />
<meta property="og:locale:alternate" content="en_US" />
<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:title" content="${escapeHtml(doc.title)}" />
<meta name="twitter:description" lang="vi" content="${escapeHtml(doc.descriptionVi)}" />
<meta name="twitter:description" lang="en" content="${escapeHtml(doc.descriptionEn)}" />
${image}
${doc.tags.styles}
${jsonLd(doc.graph)}
${CSS}
</head>
<body${doc.hydrate === "page" ? ' class="seo-page"' : ""}>
<div id="app" data-hydrate="${doc.hydrate}">
<main class="seo">
${doc.body}
</main>
</div>
${doc.tags.scripts}
</body>
</html>`;
}
