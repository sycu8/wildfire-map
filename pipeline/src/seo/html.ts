import { storyVi, storyEn, storyStyle, storyViewer } from "./about-story.ts";
import { identity, projectKeywords } from "../../../shared/identity.ts";
import { illustratedBlocks, illustrationCredit } from "../../../shared/article-images.ts";
import { FIRMS_ATTRIBUTION } from "../config.ts";
import { articleCoverUrl, type Article } from "./articles.ts";
import {
  DISCLAIMER,
  PROJECT_CARD_ALT,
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
  coverUrl?: string;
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
/* Editorial layout scoped to /about; map and province pages retain their own layout. */
body.seo-page .seo.about-page { max-width: 70rem; padding: 1.5rem clamp(1rem, 4vw, 3rem) 3rem; }
body.seo-page .about-page .about-nav { align-items: center; padding-bottom: 1.25rem; border-bottom: 1px solid #a8a29e; }
body.seo-page .about-nav .brand { font-weight: 700; text-decoration: none; color: inherit; }
body.seo-page .about-nav nav { align-items: center; gap: clamp(0.65rem, 2vw, 1.5rem); }
body.seo-page .about-nav nav a { text-decoration: none; font-size: 0.9rem; font-weight: 600; }
body.seo-page .about-nav nav button { min-height: 44px; padding: 0 0.9rem; border: 1px solid #a8a29e; border-radius: 999px; color: inherit; background: transparent; font: inherit; font-size: 0.85rem; cursor: pointer; }
body.seo-page .about-hero { position: relative; overflow: hidden; isolation: isolate; display: grid; grid-template-columns: minmax(0, 1.15fr) minmax(0, 0.85fr); align-items: center; margin: 1.5rem 0 2rem; padding: clamp(1.5rem, 5vw, 3.5rem); min-height: 20rem; background: #123e32; color: #fff; border-radius: 1.2rem; }
body.seo-page .about-hero h1 { margin: 0.75rem 0 1rem; font-size: clamp(2rem, 4.8vw, 3.75rem); line-height: 1.12; letter-spacing: -0.045em; color: inherit; }
body.seo-page .about-kicker { margin: 0; color: #bce4cd; font-size: 0.75rem; font-weight: 600; letter-spacing: 0.08em; }
body.seo-page .about-lead { margin-bottom: 0; color: #e3f1e8; font-size: clamp(1rem, 2vw, 1.15rem); max-width: 36rem; }
body.seo-page .about-art { width: 100%; height: auto; display: block; align-self: stretch; }
body.seo-page .about-page h2 { font-size: clamp(1.4rem, 2.7vw, 2rem); line-height: 1.25; letter-spacing: -0.025em; }
body.seo-page .about-mission { display: grid; grid-template-columns: minmax(0, 0.8fr) minmax(0, 1.2fr); gap: 1.25rem 2rem; padding: 1rem 0 1.5rem; align-items: start; }
body.seo-page .about-mission h2, body.seo-page .about-mission p { margin: 0; }
body.seo-page .about-features { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 1.5rem; list-style: none; padding: 0; margin: 1rem 0 2rem; }
body.seo-page .about-features li { border-top: 3px solid #51846a; padding-top: 0.8rem; }
body.seo-page .about-features strong { display: block; font-size: 1.05rem; margin-bottom: 0.4rem; }
body.seo-page .about-feature-number { display: block; color: #477359; font-size: 0.8rem; font-weight: 700; margin-bottom: 0.5rem; }
body.seo-page .about-safety { border-left: 4px solid #c2410c; border-radius: 0.65rem; background: #fff7ed; padding: 1rem 1.25rem; margin: 1.25rem 0; }
body.seo-page .about-safety p { margin: 0.3rem 0; }
body.seo-page .about-support { display: grid; grid-template-columns: 1fr 1fr; gap: 1.5rem 2rem; margin: 2.5rem 0; padding: clamp(1.25rem, 4vw, 2.5rem); background: #e5eee4; color: #17382c; border-radius: 1rem; }
body.seo-page .about-support h2 { margin: 0 0 0.6rem; }
body.seo-page .about-support p { margin-top: 0; }
body.seo-page .about-support a:not(.about-coffee) { color: #215c43; font-weight: 600; }
body.seo-page a.about-coffee { display: inline-flex; align-items: center; gap: 0.5rem; min-height: 44px; padding: 0.5rem 1rem; background: #ffdd00; color: #171717; font-weight: 700; border-radius: 0.6rem; text-decoration: none; }
body.seo-page a.about-coffee:hover { background: #f0c900; }
body.seo-page .about-page a:focus-visible, body.seo-page .about-page button:focus-visible { outline: 3px solid currentColor; outline-offset: 3px; }
body.seo-page .about-evidence { max-width: 48rem; margin: 2rem auto 0; font-size: 0.94rem; overflow-wrap: anywhere; }
body.seo-page .about-evidence h2 { margin-top: 2rem; }
body.seo-page .about-evidence h3 { font-size: 1rem; margin-bottom: 0.3rem; }
body.seo-page .about-evidence p, body.seo-page .about-evidence li { line-height: 1.65; }
body.seo-page .about-page .plain-answer { max-width: 48rem; margin: 1.5rem auto; }
@media (max-width: 640px) {
  body.seo-page .about-page .about-nav { gap: 0.5rem; }
  body.seo-page .about-hero { grid-template-columns: minmax(0, 1fr); padding: 1.5rem; min-height: 0; }
  body.seo-page .about-art { max-height: 12rem; margin-top: 0.75rem; }
  body.seo-page .about-mission, body.seo-page .about-features, body.seo-page .about-support { grid-template-columns: minmax(0, 1fr); gap: 1rem; }
  body.seo-page .about-features li { padding-top: 0.65rem; }
}
@media (prefers-color-scheme: dark) {
  body.seo-page .about-support { background: #223c30; color: #edf6ef; }
  body.seo-page .about-support a:not(.about-coffee), body.seo-page .about-feature-number { color: #a4d4b6; }
  body.seo-page .about-safety { background: #3a2c24; }
}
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

/* Shared editorial design for reading and province routes. */
body.seo-page .editorial-lead { font-size:1.2rem; line-height:1.6; color:var(--editorial-muted); }
body.seo-page .editorial-reading article ul { padding-left:1.4rem; }
body.seo-page .editorial-reading article h2 { border-top:1px solid var(--editorial-line); padding-top:1rem; }
body.seo-page .site-footer p { line-height:1.8; overflow-wrap:anywhere; }
body.seo-page .seo.editorial-subpage { --editorial-green:#123e32; --editorial-muted:#477359; --editorial-line:#cbd9cb; max-width:70rem; padding:1.5rem clamp(1rem,4vw,3rem) 3rem; }
body.seo-page .seo.editorial-subpage > header { align-items:center; border-bottom:1px solid var(--editorial-line); padding-bottom:1rem; gap:.75rem; }
body.seo-page .editorial-subpage > header .brand { color:var(--editorial-green); text-decoration:none; font-weight:700; }
body.seo-page .editorial-subpage > header nav { align-items:center; gap:clamp(.75rem,2vw,1.5rem); }
body.seo-page .editorial-subpage > header nav a { font-size:.9rem; font-weight:600; text-decoration:none; }
body.seo-page .editorial-subpage > header nav button { min-height:44px; padding:0 .85rem; border:1px solid var(--editorial-line); border-radius:999px; background:transparent; color:inherit; font:600 .85rem var(--ft-font, sans-serif); cursor:pointer; }
body.seo-page .editorial-subpage a:not(.call-card):not(.chip) { color:var(--editorial-green); }
body.seo-page .editorial-subpage .crumbs { font-size:.85rem; margin:1.25rem 0 .75rem; }
body.seo-page .editorial-subpage h1 { font-size:clamp(2rem,4.5vw,3.5rem); letter-spacing:-.045em; line-height:1.15; color:var(--editorial-green); }
body.seo-page .editorial-subpage .disclaimer { border-radius:.7rem; font-size:.9rem; }
body.seo-page .editorial-subpage .plain-answer { max-width:48rem; margin:2rem auto; padding:1rem 1.25rem; border-top:1px solid var(--editorial-line); font-size:.9rem; }
body.seo-page .editorial-subpage .site-footer { border-color:var(--editorial-line); font-size:.8rem; background:transparent; }
body.seo-page .editorial-subpage .editorial-banner { background:#123e32; color:#fff; border-radius:1.2rem; padding:clamp(1.5rem,4vw,3rem); margin:1.25rem 0; }
body.seo-page .editorial-subpage .editorial-banner h1 { color:inherit; margin:.4rem 0; }
body.seo-page .editorial-banner p { color:#dcece2; margin:.5rem 0 0; max-width:48rem; }
body.seo-page .editorial-kicker { font-size:.75rem; letter-spacing:.1em; font-weight:700; }
body.seo-page .editorial-articles { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:1.25rem; list-style:none; padding:0; margin:1.5rem 0; }
body.seo-page .editorial-articles li { min-width:0; border-bottom:1px solid var(--editorial-line); padding-bottom:1rem; }
body.seo-page .editorial-articles a { display:block; text-decoration:none; }
body.seo-page .article-cover { display:block; width:100%; height:auto; border-radius:.65rem; }
body.seo-page .article-illustration, .article-evidence { margin:1.25rem 0; }
.article-evidence a:has(>img) { display:block; }
.article-evidence img { width:100%; max-height:36rem; object-fit:contain; display:block; height:auto; border-radius:.45rem; }
.article-evidence figcaption { font-size:.9rem; line-height:1.5; color:var(--editorial-muted); margin-top:.5rem; }
body.seo-page .article-illustration figcaption { color:var(--editorial-muted); font-size:.8rem; margin-top:.3rem; }
body.seo-page .editorial-articles a:hover strong { text-decoration:underline; }
body.seo-page .editorial-articles strong { display:block; font-size:1.15rem; line-height:1.35; margin:.8rem 0 .4rem; }
body.seo-page .editorial-articles p { font-size:.86rem; margin:0; line-height:1.6; }
body.seo-page .editorial-art { display:block; aspect-ratio:16/8; border-radius:.8rem; background:radial-gradient(circle at 80% 24%,#f7c36a 0 8%,transparent 8.5%),linear-gradient(145deg,transparent 40%,#8db99a 40% 65%,transparent 65.5%),linear-gradient(40deg,#123e32 0 45%,#376b61 45.5%); }
body.seo-page .editorial-reading { max-width:46rem; margin:auto; }
body.seo-page .editorial-reading h1 { margin-bottom:.75rem; }
body.seo-page .editorial-reading article time { font-size:.85rem; color:var(--editorial-muted); }
body.seo-page .editorial-reading article p, body.seo-page .editorial-reading article li { line-height:1.75; overflow-wrap:anywhere; }
body.seo-page .editorial-reading article h2 { font-size:1.5rem; letter-spacing:-.025em; margin-top:2rem; }
body.seo-page .editorial-reading > section { border-top:1px solid var(--editorial-line); margin-top:2rem; padding-top:1rem; }
body.seo-page .editorial-subpage .province-shell .profile-intro { background:#123e32; color:#fff; margin:12px 0; }
body.seo-page .editorial-subpage .province-shell .profile-intro a { color:#e1f7e8; }
body.seo-page .editorial-subpage .province-shell .profile-panel { border-color:var(--editorial-line); border-radius:1rem; padding:clamp(1rem,2.5vw,1.5rem); }
body.seo-page .editorial-subpage .province-shell .profile-panel h2 { color:var(--editorial-green); font-size:clamp(1.15rem,2vw,1.5rem); letter-spacing:-.025em; }
body.seo-page .editorial-subpage .province-shell [data-testid=province-name] { position:absolute; width:1px; height:1px; margin:0; padding:0; overflow:hidden; clip-path:inset(50%); white-space:nowrap; }
body.seo-page .editorial-subpage .province-shell .controls { margin-bottom:.65rem; }
body.seo-page .editorial-subpage .province-shell .controls .chip[aria-pressed=true] { background:#123e32; color:#fff; border-color:#123e32; }
@media(max-width:760px) { body.seo-page .editorial-articles { grid-template-columns:repeat(2,minmax(0,1fr)); } }
@media(max-width:480px) { body.seo-page .editorial-articles { grid-template-columns:1fr; } body.seo-page .editorial-subpage > header { align-items:flex-start; } body.seo-page .editorial-subpage > header nav { gap:.55rem; } }
@media(prefers-color-scheme:dark) {
body.seo-page .seo.editorial-subpage { --editorial-green:#bce4cd; --editorial-muted:#a4d4b6; --editorial-line:#466451; }
body.seo-page .editorial-subpage .province-shell .controls .chip[aria-pressed=true] { background:#a4d4b6; color:#123e32; }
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
  return `<footer class="site-footer"><p>${links} · ${province ? provinceLang("Dự án phi lợi nhuận","Nonprofit project") : "Dự án phi lợi nhuận"}</p></footer>`;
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
    <p>${identity.vi.tagline} / ${identity.en.tagline}</p>
    ${disclaimer()}
    <p>${identity.vi.description}</p>
    <p lang="en">${identity.en.description}</p>
    <p>Địa giới ngày 01/7/2025 gồm 34 tỉnh, thành phố (28 tỉnh và 6 thành phố). Bản đồ thể hiện riêng Đặc khu Hoàng Sa (TP Đà Nẵng) và Đặc khu Trường Sa (tỉnh Khánh Hòa). Ranh giới lấy từ OpenStreetMap, giấy phép ODbL 1.0. The 1 July 2025 map covers 34 provincial-level units (28 provinces and six cities). Separate entries identify Hoang Sa Special Zone (Da Nang) and Truong Sa Special Zone (Khanh Hoa). Boundaries are OpenStreetMap under ODbL 1.0.</p>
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

export function pageLang(vi: string, en: string): string {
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
  return `<footer class="site-footer"><p>${links} · ${pageLang("Dự án phi lợi nhuận","Nonprofit project")}</p></footer>`;
}

export function localizedShell(main: string, plain = true): string {
  const mark = `<picture><source srcset="/brand/mark-dark.svg" media="(prefers-color-scheme: dark)" /><img class="logo" src="/brand/mark.svg" alt="" width="32" height="32" /></picture>`;
  return `<header><a class="brand" href="/">${mark}${SITE_NAME}</a><nav aria-label="Site"><a href="/">${pageLang("Bản đồ", "Map")}</a><a href="/ban-tin">${pageLang("Bản tin","News")}</a><a href="/bai-viet">${pageLang("Bài viết", "Articles")}</a><a href="/about">${pageLang("Giới thiệu", "About")}</a><button type="button" data-lang-toggle="en" data-testid="page-lang">English</button></nav></header>${main}${plain ? localizedPlainAnswer() : ""}${localizedFooter()}${ABOUT_LANG_SCRIPT}`;
}

/** One language on screen. The other stays in the HTML so the switcher and search engines can read it. */
export function aboutBody(): string {
  const mark = `<picture><source srcset="/brand/mark-dark.svg" media="(prefers-color-scheme: dark)" /><img class="logo" src="/brand/mark.svg" alt="" width="32" height="32" /></picture>`;
  const gibs = escapeHtml(GIBS_ACKNOWLEDGEMENT);
  const firms = escapeHtml(FIRMS_ATTRIBUTION);
  const artistic = escapeHtml(ARTISTIC_ATTRIBUTION);
  return `
    <header class="about-nav"><a class="brand" href="/">${mark}${SITE_NAME}</a><nav aria-label="Site"><a href="/" data-testid="home-link">${pageLang("Bản đồ", "Map")}</a><a href="/ban-tin">${pageLang("Bản tin","News")}</a><a href="/bai-viet">${pageLang("Bài viết", "Articles")}</a><button type="button" data-testid="about-lang" data-lang-toggle="en">English</button></nav></header>
    <div data-lang="vi" data-testid="about">
      <section class="about-hero" lang="vi">
        <div>
        <p class="about-kicker">DỰ ÁN PHI LỢI NHUẬN · ORANGE CLOUD</p>
        <h1>Mình vừa làm một cái bản đồ theo dõi cháy rừng ở Việt Nam</h1>
        <p class="about-lead">Dạo này đọc báo thấy tin cháy rừng khá nhiều, mình cứ thắc mắc người ta phát hiện cháy bằng cách nào, nhất là ở những nơi có khi cả ngày chẳng có ai đi qua.</p>
        </div>
        <svg class="about-art" viewBox="0 0 420 300" aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg"><circle cx="310" cy="73" r="37" fill="#f7c36a"/><path fill="#306d58" d="M0 212 110 70 184 160 256 84 420 238V300H0Z"/><path fill="#44866b" d="M0 238 100 156 173 217 266 135 420 238V300H0Z"/><path fill="#0a3027" d="M0 266Q100 224 188 267T420 226V300H0Z"/><g fill="#9ac8a2"><path d="M40 253v-13H21l20-31H30l17-27 17 27H53l20 31H54v13Z"/><path d="M112 255v-9H97l15-25h-8l14-23 14 23h-8l15 25h-15v9Z"/><path d="M322 265v-13h-21l22-35h-12l18-29 18 29h-12l22 35h-21v13Z"/><path d="M376 248v-10h-16l17-27h-9l14-24 14 24h-9l17 27h-16v10Z"/></g><path d="M20 43Q168 2 392 118" fill="none" stroke="#bce4cd" stroke-width="1.5" stroke-dasharray="5 8" opacity=".7"/><circle cx="194" cy="51" r="5" fill="#f7c36a"/></svg>
      </section>
      ${storyVi()}
      <section class="about-mission"><h2>Vì sao FireTrace ra đời?</h2>
      <p>Rừng bảo vệ nguồn nước, đa dạng sinh học và sinh kế của người dân. FireTrace là dự án cộng đồng phi lợi nhuận của Orange Cloud, hướng đến việc đưa dữ liệu về cháy rừng và môi trường đến mọi người một cách dễ hiểu, miễn phí và minh bạch.</p></section>
      <h2>FireTrace giúp bạn làm gì?</h2>
      <ul class="about-features">
        <li><span class="about-feature-number">01</span><strong><a href="/">Quan sát</a></strong>Theo dõi điểm nhiệt vệ tinh và diễn biến theo thời gian trên bản đồ Việt Nam.</li>
        <li><span class="about-feature-number">02</span><strong><a href="/bai-viet">Hiểu về rừng</a></strong>Tìm hiểu đặc điểm rừng, thời tiết và thông tin bảo vệ rừng tại các địa phương.</li>
        <li><span class="about-feature-number">03</span><strong><a href="/ghi-nhan">Hành động</a></strong>Hỗ trợ tuyên truyền phòng cháy, chữa cháy rừng cho người dân, cộng đồng và lực lượng làm công tác bảo vệ rừng.</li>
      </ul>
      <section class="about-safety"><p><strong>Điểm nhiệt không phải đám cháy đã xác nhận.</strong> Đây không phải dịch vụ cảnh báo chính thức. Luôn đối chiếu thông tin với cơ quan chức năng.</p>
      <p data-testid="about-contact">Khi có việc khẩn, hãy gọi 114 (cứu hỏa).</p></section>
      <section class="about-support" id="contact-vi">
        <div><h2>Cùng bảo vệ rừng</h2>
        <p>FireTrace được xây dựng vì cộng đồng. Nếu dự án hữu ích với bạn, một khoản ủng hộ tự nguyện sẽ giúp duy trì và phát triển công cụ, cải thiện dữ liệu và nội dung giáo dục về rừng.</p>
        <a class="about-coffee" data-testid="about-donate-vi" href="https://buymeacoffee.com/sycule" target="_blank" rel="noopener noreferrer">☕ Buy Me a Coffee</a></div>
        <div><h2>Hợp tác và đóng góp</h2>
        <p>Chúng tôi chào đón sự hợp tác từ lực lượng biên phòng, kiểm lâm, nhà nghiên cứu, tổ chức bảo tồn, trường học và cộng đồng trong việc chia sẻ dữ liệu, kiến thức và sáng kiến bảo vệ rừng.</p>
        <p>Email: <a data-testid="about-email-vi" href="mailto:info@orangecloud.vn">info@orangecloud.vn</a></p></div>
      </section>
      <div class="about-evidence"><h2>Nguồn dữ liệu và tính minh bạch</h2>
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
      </section></div>
    </div>
    <div data-lang="en" hidden>
      <section class="about-hero" lang="en">
        <div>
        <p class="about-kicker">NONPROFIT PROJECT · ORANGE CLOUD</p>
        <h1>I built a map to track forest fires in Vietnam</h1>
        <p class="about-lead">I’ve been reading a lot about forest fires lately. How does anyone spot a fire in a place where a whole day might go by without a single person passing through?</p>
        </div>
        <svg class="about-art" viewBox="0 0 420 300" aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg"><circle cx="310" cy="73" r="37" fill="#f7c36a"/><path fill="#306d58" d="M0 212 110 70 184 160 256 84 420 238V300H0Z"/><path fill="#44866b" d="M0 238 100 156 173 217 266 135 420 238V300H0Z"/><path fill="#0a3027" d="M0 266Q100 224 188 267T420 226V300H0Z"/><g fill="#9ac8a2"><path d="M40 253v-13H21l20-31H30l17-27 17 27H53l20 31H54v13Z"/><path d="M112 255v-9H97l15-25h-8l14-23 14 23h-8l15 25h-15v9Z"/><path d="M322 265v-13h-21l22-35h-12l18-29 18 29h-12l22 35h-21v13Z"/><path d="M376 248v-10h-16l17-27h-9l14-24 14 24h-9l17 27h-16v10Z"/></g><path d="M20 43Q168 2 392 118" fill="none" stroke="#bce4cd" stroke-width="1.5" stroke-dasharray="5 8" opacity=".7"/><circle cx="194" cy="51" r="5" fill="#f7c36a"/></svg>
      </section>
      ${storyEn()}
      <section class="about-mission"><h2>Why FireTrace exists</h2>
      <p>Forests protect water resources, biodiversity and livelihoods. FireTrace is a nonprofit community project by Orange Cloud, making wildfire and environmental information accessible, free and transparent.</p></section>
      <h2>What FireTrace helps you do</h2>
      <ul class="about-features">
        <li><span class="about-feature-number">01</span><strong><a href="/">Observe</a></strong>Explore satellite hotspots and changes over time on a map of Vietnam.</li>
        <li><span class="about-feature-number">02</span><strong><a href="/bai-viet">Learn</a></strong>Learn about local forests, weather and forest protection.</li>
        <li><span class="about-feature-number">03</span><strong><a href="/ghi-nhan">Act</a></strong>Support wildfire prevention education for residents, communities and forest protection teams.</li>
      </ul>
      <section class="about-safety"><p><strong>A hotspot is not a confirmed fire.</strong> This is not an official warning service. Always check information with the relevant authorities.</p>
      <p>In an emergency, call 114 (fire).</p></section>
      <section class="about-support" id="contact-en">
        <div><h2>Help protect forests</h2>
        <p>FireTrace is built for the community. If you find it useful, a voluntary contribution helps maintain and develop the tools, improve data and expand forest education content.</p>
        <a class="about-coffee" data-testid="about-donate-en" href="https://buymeacoffee.com/sycule" target="_blank" rel="noopener noreferrer">☕ Buy Me a Coffee</a></div>
        <div><h2>Partnerships and contributions</h2>
        <p>We welcome collaboration with border guard and forest protection teams, researchers, conservation organizations, schools and communities to share data, knowledge and forest conservation initiatives.</p>
        <p>Email: <a data-testid="about-email-en" href="mailto:info@orangecloud.vn">info@orangecloud.vn</a></p></div>
      </section>
      <div class="about-evidence"><h2>Data sources and transparency</h2>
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
      </section></div>
    </div>
    ${localizedPlainAnswer()}
    ${localizedFooter()}
    ${ABOUT_LANG_SCRIPT}
    ${storyViewer}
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
    <p>${l("Từ ngày 01/7/2025, chính quyền địa phương vận hành theo hai cấp: cấp tỉnh và cấp xã. Tại thời điểm đó, cả nước có 34 đơn vị cấp tỉnh (28 tỉnh, 6 thành phố) và 3.321 đơn vị cấp xã. Cấp huyện kết thúc hoạt động.", "On 1 July 2025, Vietnam began operating a two-tier local government system with 34 provincial-level units (28 provinces and six cities) and 3,321 commune-level units. District-level administrations ceased operating.")}</p>
    <p><a href="https://datafiles.chinhphu.vn/cpp/files/vbpq/2025/6/202qh.signed.pdf">${l("Nghị quyết 202/2025/QH15","Resolution 202/2025/QH15")}</a> · <a href="https://datafiles.chinhphu.vn/cpp/files/vanban/sachcamnang-604212.pdf">${l("Cẩm nang chính quyền địa phương hai cấp","Two-tier local government handbook")}</a></p>
    ${parent}
    <p>${l("Tên theo Nghị quyết 202/2025/QH15 và Quyết định 19/2025/QĐ-TTg. Ranh giới lấy từ OpenStreetMap, giấy phép ODbL 1.0.","Names follow Resolution 202/2025/QH15 and Decision 19/2025/QĐ-TTg. Boundaries are OpenStreetMap under ODbL 1.0.")}</p>
    </details>
    ${provinceViewHtml(data)}
    <p><a href="/?province=${encodeURIComponent(page.code)}">${l(`Xem ${page.nameVi} trên bản đồ`, `View ${page.nameEn} on the map`)}</a></p>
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

function paragraphs(text: string, sourceLabel: string, article?: Article): string {
  const sources = new Map<string, string>();
  const lines = text.split("\n").map((line) => {
    const entry = /^- (.+):\s+(https:\/\/\S+)\s+\[([a-z0-9-]+)\]\s*$/.exec(line);
    if (!entry) return line;
    const [, title, url, id] = entry;
    const link = `[${title}](${url})`;
    // The first entry is the primary document. Also list any alternate editions.
    if (!sources.has(id)) sources.set(id, link);
    return `- ${link}`;
  });
  const cited = lines.map((line) =>
    line.replace(/\[[a-z0-9-]+\](?!\()(?:[ \t]+\[[a-z0-9-]+\](?!\())*/g, (group) => {
      const links = Array.from(group.matchAll(/\[([a-z0-9-]+)\]/g), ([, id]) => sources.get(id)).filter(Boolean);
      return links.length ? `${sourceLabel}: ${links.join(" · ")}` : group;
    }),
  ).join("\n");
  return illustratedBlocks(cited).map(({ part, slot }) => {
    const image = slot && article?.inlineImages?.[slot - 1];
    if (!image || !article) return block(part);
    const src = "/article-media/" + escapeHtml(article.slug) + "/" + slot + ".webp";
    return block(part) + articleFigure(src, [960, 540], image.alt, escapeHtml(image.caption + " " + illustrationCredit));
  }).join("");
}

const screenshotSize = [1260, 825] as const;
const mediaSizes = new Map<string, readonly [number, number]>([
  ["chia-se-ban-do", [960, 540]],
  ["loi-vao-rung", [960, 540]],
  ["may-che-tan-rung", [960, 540]],
  ["cau-qua-suoi", [960, 540]],
  ["hai-suon-doi", [960, 540]],
  ["doi-chieu-anh", [960, 540]],
  ["range-vi", screenshotSize],
  ["range-en", screenshotSize],
  ["province-vi", screenshotSize],
  ["province-en", screenshotSize],
  ["terra-20020402", [1043, 1350]],
  ["aqua-20050410", [1400, 874]],
  ["yellowstone-1988", [862, 1350]],
]);

function articleFigure(src: string, size: readonly [number, number], alt: string, captionHtml: string) {
  return `<figure class="article-evidence"><a href="${src}"><img src="${src}" width="${size[0]}" height="${size[1]}" alt="${escapeHtml(alt)}" loading="lazy" decoding="async"></a><figcaption>${captionHtml}</figcaption></figure>`;
}

function block(part: string): string {
  const figure = /^!\[([^\]\n]+)\]\(\/article-media\/([a-z0-9-]+)\.webp\)\n([^\n]+)$/.exec(part);
  const size = figure && mediaSizes.get(figure[2]);
  if (figure && size) {
    const src = `/article-media/${figure[2]}.webp`;
    return articleFigure(src, size, figure[1], inline(figure[3]));
  }
  if (/^## [^\n]+$/.test(part)) return `<h2>${inline(part.slice(3))}</h2>`;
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
    <div class="editorial-reading"><article>
      <h1>${pageLang(escapeHtml(article.titleVi), escapeHtml(article.titleEn))}</h1>
      <p class="editorial-kicker">${pageLang("Cập nhật", "Updated")} · <time datetime="${escapeHtml(article.updated)}">${escapeHtml(article.updated)}</time></p>
      <p class="editorial-lead">${pageLang(escapeHtml(article.descriptionVi), escapeHtml(article.descriptionEn))}</p>
      <figure class="article-illustration"><img class="article-cover" src="/article-covers/${escapeHtml(article.slug)}.webp" width="960" height="540" alt=""><figcaption>${pageLang("Minh họa bằng Workers AI", "Illustration generated with Workers AI")}</figcaption></figure>
      ${localizedDisclaimer()}
      ${article.topic ? `<p class="editorial-kicker">${escapeHtml(article.topic)} · ${pageLang("Bài có AI hỗ trợ, đã được biên tập viên duyệt", "AI-assisted, reviewed by an editor · In Vietnamese")}</p><div lang="vi">${paragraphs(article.bodyVi, "Nguồn", article)}</div>` : `<div data-lang="vi" lang="vi">${paragraphs(article.bodyVi, "Nguồn")}</div>
      <div data-lang="en" lang="en" hidden>${paragraphs(article.bodyEn, "Source")}</div>`}
    </article>
    ${faq}</div>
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

// Mirror the default map request. A different preset or a new five-minute
// cutoff uses its own URL and cannot consume stale preloaded data.
// Run before the entry tag so even failure of the first module can recover.
// Scope this to initial map navigation. Never reload a form or an active map.
const mapBootGuard = `<script>
(function(){
  var key="ft-map-boot-retry";
  function failure(e){
    var s=e.target;
    if(!s || s.tagName!=="SCRIPT" || s.type!=="module" || !s.src || new URL(s.src).origin!==location.origin || document.getElementById("map"))return;
    window.removeEventListener("error",failure,true);
    try{
      if(navigator.onLine && Date.now()-Number(sessionStorage.getItem(key)||0)>60000){
        sessionStorage.setItem(key,String(Date.now()));
        setTimeout(function(){if(!document.getElementById("map"))location.reload()},900);
        return;
      }
    }catch(_){}
    function retry(){
      var root=document.getElementById("app");
      if(!root || document.getElementById("map"))return;
      var button=document.createElement("button");
      button.type="button";
      button.textContent="Chưa tải được bản đồ · Thử lại";
      button.style.cssText="margin:16px;padding:12px 18px;background:#145541;color:white;border:0;border-radius:12px;cursor:pointer";
      button.onclick=function(){location.reload()};
      root.prepend(button);
    }
    if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",retry,{once:true});else retry();
  }
  window.addEventListener("error",failure,true);
  window.addEventListener("load",function(){window.removeEventListener("error",failure,true)},{once:true});
})();
</script>`;

function mapPreloads(now = Date.now()): string {
  const day = (offset: number) => new Date(now + 7 * 3600000 + offset * 86400000).toISOString().slice(0, 10);
  const window = `from=${day(-7)}&to=${day(0)}`;
  const cutoff = `period=7d&asof=${Math.floor(now / 300000) * 300000}&sources=combined`;
  return '<link rel="preload" as="image" href="/region-wide.webp" media="(max-width:1024px), (pointer:coarse) and (max-width:1366px)">'+
    '<link rel="preload" as="image" href="/region-v1.webp" media="(min-width:1025px) and (pointer:fine), (min-width:1367px)">'+
    ["/api/provinces", "/api/meta", `/api/stats?${window}&${cutoff}`,
    `/api/detections?${window}&bbox=102%2C6.5%2C117.5%2C23.5&limit=5000&${cutoff}`]
    .map(url => `<link rel="preload" as="fetch" href="${escapeHtml(url)}" crossorigin>`).join("");
}

export function homeDocument(tags: SpaTags): DocumentModel {
  return {
    title: identity.vi.title,
    descriptionVi: identity.vi.description,
    descriptionEn: identity.en.description,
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
    title: `Giới thiệu ${SITE_NAME} — Bản đồ theo dõi cháy rừng ở Việt Nam`,
    descriptionVi: "Vì sao mình làm FireTrace và cách người dân, kiểm lâm cùng đối chiếu điểm nhiệt vệ tinh với ghi nhận tại hiện trường. Xem ví dụ tại Gia Lai.",
    descriptionEn: "Why I built FireTrace and how residents and rangers compare satellite hotspots with observations on the ground. See an example from Gia Lai.",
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
    body: provinceBody(page, data) + `<script type="application/json" id="province-data">${JSON.stringify(data).replaceAll("<", "\\u003c")}</script>`,
    graph: provinceGraph(page),
    tags,
  };
}

export function articlesIndexDocument(articles: readonly Article[], tags: SpaTags): DocumentModel {
  const items = articles
    .map(
      (article) =>
        `<li><a href="/bai-viet/${escapeHtml(article.slug)}"><img class="article-cover" src="/article-covers/${escapeHtml(article.slug)}.webp" alt="" width="960" height="540" loading="lazy" decoding="async">${article.topic ? `<span class="editorial-kicker">${escapeHtml(article.topic)} · ${escapeHtml(article.updated)}</span>` : ""}<strong>${pageLang(escapeHtml(article.titleVi), escapeHtml(article.titleEn))}</strong></a><p>${pageLang(escapeHtml(article.descriptionVi),escapeHtml(article.descriptionEn))}</p></li>`,
    )
    .join("");
  return {
    title: `Bài viết / Articles — ${SITE_NAME}`,
    descriptionVi: "Bài viết cộng đồng về trồng và bảo vệ rừng, phòng cháy rừng, lâm nghiệp và ứng dụng công nghệ.",
    descriptionEn: "Community articles on forestry, restoration, wildfire prevention and technology.",
    path: "/bai-viet",
    hydrate: "page",
    status: 200,
    ogType: "website",
    body: localizedShell(`
      <nav aria-label="Breadcrumb"><ol class="crumbs"><li><a href="/">FireTrace</a></li><li>${pageLang("Bài viết", "Articles")}</li></ol></nav>
      <section class="editorial-banner"><p class="editorial-kicker">${pageLang("CÙNG NHAU BẢO VỆ RỪNG", "PROTECTING FORESTS TOGETHER")}</p><h1>${pageLang("Bài viết", "Articles")}</h1><p>${pageLang("Cùng tìm hiểu cách trồng và bảo vệ rừng, phòng cháy mùa khô và những công nghệ đang được ứng dụng trên thế giới.", "Explore forest restoration, wildfire prevention and technologies used to protect forests around the world.")}</p></section>
      ${localizedDisclaimer()}
      <ul class="editorial-articles">${items}</ul>
    `),
    graph: articlesIndexGraph(),
    tags,
  };
}

export function articleDocument(article: Article, tags: SpaTags): DocumentModel {
  return {
    title: `${article.titleVi} — ${SITE_NAME}`,
    descriptionVi: article.topic ? article.descriptionVi : `${article.descriptionVi} Điểm nhiệt không phải đám cháy đã xác nhận.`,
    descriptionEn: article.topic ? article.descriptionEn : `${article.descriptionEn} A hotspot is not a confirmed fire.`,
    path: `/bai-viet/${article.slug}`,
    hydrate: "page",
    status: 200,
    ogType: "article",
    body: articleBody(article),
    coverUrl: articleCoverUrl(article.slug),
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
  const card = doc.path == null ? null : doc.coverUrl ?? ogImageUrl(ogCardForPath(doc.path));
  const projectCard = card === ogImageUrl("home");
  const imageAlt = projectCard ? PROJECT_CARD_ALT : doc.coverUrl ? doc.title : DISCLAIMER;
  const projectImageMeta = projectCard
    ? `<meta property="og:image:type" content="image/png" />
<meta property="og:image:width" content="1200" />
<meta property="og:image:height" content="630" />`
    : "";
  const image =
    card == null
      ? ""
      : `<meta property="og:image" content="${escapeHtml(card)}" />
${projectImageMeta}
<meta property="og:image:alt" content="${escapeHtml(imageAlt)}" />
<meta name="twitter:image" content="${escapeHtml(card)}" />
<meta name="twitter:image:alt" content="${escapeHtml(imageAlt)}" />`;
  return `<!doctype html>
<html lang="vi">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
${BRAND_HEAD}
<title>${escapeHtml(doc.title)}</title>
${doc.path === "/" ? `<meta name="keywords" content="${escapeHtml(projectKeywords.join(", "))}" />` : ""}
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
${doc.hydrate === "map" ? mapBootGuard : ""}
${doc.tags.scripts}
${doc.hydrate === "map" ? mapPreloads() : ""}
${jsonLd(doc.graph)}
${CSS}
${doc.path === "/about" ? storyStyle : ""}
</head>
<body${doc.hydrate === "page" ? ' class="seo-page"' : ""}>
<div id="app" data-hydrate="${doc.hydrate}">
<main class="seo${doc.path === "/about" ? " about-page" : doc.path === "/ban-tin" || doc.path?.startsWith("/tinh/") || doc.path?.startsWith("/bai-viet") ? " editorial-subpage" : ""}">
${doc.body}
</main>
</div>
</body>
</html>`;
}
