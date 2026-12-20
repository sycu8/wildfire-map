import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { handleRequest } from "../src/api/http.ts";
import { bundledArticles, parseArticleSource, type Article } from "../src/seo/articles.ts";
import { readArticleDirectory } from "../src/seo/articles-fs.ts";
import { CANONICAL_ORIGIN, DISCLAIMER, canonicalUrl } from "../src/seo/copy.ts";
import { sitemapPaths } from "../src/seo/files.ts";
import { articleBody, extractSpaTags } from "../src/seo/html.ts";
import { handleSite, type SiteAssets } from "../src/seo/routes.ts";
import { PROVINCE_UNITS } from "../src/province/units.ts";
import { PROVINCE_PAGES } from "../src/seo/provinces.ts";
import { validateGraph } from "../src/seo/schema.ts";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "../..");
const emptyRead = {
  api: {
    async queryFires() {
      return [];
    },
    async queryProvinceFires() {
      return [];
    },
    async countFires() {
      return 0;
    },
    async heat() {
      return [];
    },
    async counts() {
      return [];
    },
    async lastUpdated() {
      return null;
    },
    async provincesSince() {
      return [];
    },
    async lastRuns() {
      return [];
    },
    async freshness() {
      return {
        latest_detection_utc: null,
        backfill: null,
        crons: [],
      };
    },
  },
};

const shell = `<!doctype html><html><head>
<link rel="stylesheet" href="/assets/index-abc.css" />
</head><body>
<script type="module" src="/assets/index-abc.js"></script>
</body></html>`;

const assets: SiteAssets = {
  async fetch(request: Request) {
    const url = new URL(request.url);
    if (url.pathname === "/index.html") {
      return new Response(shell, { status: 200, headers: { "content-type": "text/html; charset=utf-8" } });
    }
    if (url.pathname === "/og/home.png") {
      return new Response(new Uint8Array([137, 80, 78, 71]), { headers: { "content-type": "image/png" } });
    }
    if (url.pathname === "/assets/app.js") {
      return new Response("export {}", { status: 200, headers: { "content-type": "text/javascript" } });
    }
    return new Response(shell, { status: 200, headers: { "content-type": "text/html; charset=utf-8" } });
  },
};

const sample: Article = {
  slug: "vi-du",
  titleVi: "Điểm nhiệt là gì",
  titleEn: "What a hotspot is",
  descriptionVi: "Giải thích ngắn.",
  descriptionEn: "A short explanation.",
  updated: "2026-10-18",
  bodyVi: "Đoạn một.\n\nĐoạn hai & <nhiệt>.",
  bodyEn: "Paragraph one.",
  faqs: [],
};

function graphs(html: string): unknown[] {
  const match = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  expect(match, html.slice(0, 200)).toBeTruthy();
  const parsed = JSON.parse(match?.[1] ?? "") as { "@context"?: string; "@graph"?: unknown };
  expect(parsed["@context"]).toBe("https://schema.org");
  expect(Array.isArray(parsed["@graph"])).toBe(true);
  return parsed["@graph"] as unknown[];
}

async function text(pathname: string, init?: RequestInit): Promise<Response> {
  return handleRequest(new Request(`${CANONICAL_ORIGIN}${pathname}`, init), { ...emptyRead, assets });
}

describe("public SEO files", () => {
  it("renders the credited inline art for both languages", () => {
    for (const [slug, name] of [["cach-doc-firetrace","chia-se-ban-do"],["cap-du-bao-chay-rung","loi-vao-rung"],["diem-nhiet-ve-tinh","may-che-tan-rung"],["khi-o-gan-chay-rung","cau-qua-suoi"],["mua-chay-rung","hai-suon-doi"],["nguon-du-lieu-va-gioi-han","doi-chieu-anh"]]) {
      const article = bundledArticles.find((a) => a.slug === slug)!;
      const html = articleBody(article);
      const src = "/article-media/" + name + ".webp";
      expect(html.split('src="' + src + '"')).toHaveLength(3);
      expect(html).toContain("Tranh minh họa do Workers AI tạo.");
      expect(html).toContain("Illustration generated with Workers AI.");
      expect(readFileSync(join(repoRoot, "web/public", src), "utf8").slice(0, 16)).toMatch(/^RIFF.*WEBP/s);
    }
  });
  it("embeds bilingual map screenshots with dimensions, captions and a full-size link", async () => {
    const html = await (await text("/bai-viet/cach-doc-firetrace")).text();
    for (const lang of ["vi", "en"]) {
      for (const view of ["range", "province"]) {
        const src = `/article-media/${view}-${lang}.webp`;
        expect(html).toContain(`<a href="${src}"><img src="${src}" width="1260" height="825"`);
        const bytes = readFileSync(join(repoRoot, "web/public", src));
        expect(new TextDecoder().decode(bytes.subarray(8, 12))).toBe("WEBP");
      }
    }
    expect(html).toContain("www.openstreetmap.org/copyright");
  });

  it("uses the published guide cover in search and sharing metadata", async () => {
    const response = await text("/bai-viet/mua-chay-rung");
    expect(response.status).toBe(200);
    const html = await response.text();
    const cover = canonicalUrl("/article-covers/mua-chay-rung.webp");
    expect(html).toContain(`property="og:image" content="${cover}"`);
    expect(html).toContain(`name="twitter:image" content="${cover}"`);
    expect(graphs(html)).toContainEqual(expect.objectContaining({ "@type": "Article", image: cover }));
  });

  it("reads the Vite production module and stylesheet tags", () => {
    const tags = extractSpaTags(
      '<script type="module" crossorigin src="/assets/index-CT-KMEFJ.js"></script><link rel="stylesheet" crossorigin href="/assets/index-CICQR6uN.css">',
    );
    expect(tags.scripts).toContain('src="/assets/index-CT-KMEFJ.js"');
    expect(tags.styles).toContain('href="/assets/index-CICQR6uN.css"');
  });

  it("serves robots.txt that allows search and AI crawlers and points at the sitemap", async () => {
    const response = await text("/robots.txt");
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/plain");
    const body = await response.text();
    expect(body).toContain("User-agent: *\nAllow: /");
    expect(body).toContain("User-agent: GPTBot\nAllow: /");
    expect(body).toContain("User-agent: ClaudeBot\nAllow: /");
    expect(body).toContain("User-agent: Googlebot\nAllow: /");
    expect(body).toContain("User-agent: Bingbot\nAllow: /");
    expect(body).toContain(`Sitemap: ${CANONICAL_ORIGIN}/sitemap.xml`);
    expect(body).not.toMatch(/Disallow:\s+\//);
    expect(body).not.toMatch(/(?:firetrace|chayrung)\.orangecloud\.vn/);
  });

  it("lists the home page, about, and every province in the sitemap", async () => {
    const response = await text("/sitemap.xml");
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("application/xml");
    const body = await response.text();
    const locs = [...body.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);
    expect(locs).toEqual(sitemapPaths(bundledArticles).map((pathname) => canonicalUrl(pathname)));
    expect(locs).toContain(`${CANONICAL_ORIGIN}/`);
    expect(locs).toContain(`${CANONICAL_ORIGIN}/about`);
    expect(locs).toContain("https://chayrung.vn/lam-gi");
    expect(locs.every((loc) => new URL(loc).origin === "https://chayrung.vn")).toBe(true);
    expect(locs).toContain(`${CANONICAL_ORIGIN}/bai-viet`);
    expect(locs.filter((loc) => loc.includes("/tinh/"))).toHaveLength(36);
    const daNangAt = locs.indexOf(`${CANONICAL_ORIGIN}/tinh/da-nang`);
    const hoangSaAt = locs.indexOf(`${CANONICAL_ORIGIN}/tinh/hoang-sa`);
    const khanhHoaAt = locs.indexOf(`${CANONICAL_ORIGIN}/tinh/khanh-hoa`);
    const truongSaAt = locs.indexOf(`${CANONICAL_ORIGIN}/tinh/truong-sa`);
    expect(hoangSaAt).toBe(daNangAt + 1);
    expect(truongSaAt).toBe(khanhHoaAt + 1);
    expect(body).toContain("<!-- /tinh/hoang-sa nested under /tinh/da-nang -->");
    expect(body).toContain("<!-- /tinh/truong-sa nested under /tinh/khanh-hoa -->");
    for (const unit of PROVINCE_UNITS) {
      expect(locs).toContain(`${CANONICAL_ORIGIN}/tinh/${unit.slug}`);
    }
    for (const slug of [
      "cach-doc-firetrace",
      "cap-du-bao-chay-rung",
      "diem-nhiet-ve-tinh",
      "khi-o-gan-chay-rung",
      "mua-chay-rung",
      "nguon-du-lieu-va-gioi-han",
    ]) {
      expect(locs).toContain(`${CANONICAL_ORIGIN}/bai-viet/${slug}`);
    }
    expect(new Set(locs).size).toBe(locs.length);
    expect(body).not.toMatch(/(?:firetrace|chayrung)\.orangecloud\.vn/);
    expect(PROVINCE_PAGES).toHaveLength(36);
  });

  it("serves llms.txt in plain language with the disclaimer", async () => {
    const response = await text("/llms.txt");
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/plain");
    const body = await response.text();
    expect(body.startsWith("# FireTrace")).toBe(true);
    expect(body).toContain(DISCLAIMER);
    expect(body).toContain(`${CANONICAL_ORIGIN}/sitemap.xml`);
    expect(body).toContain(`${CANONICAL_ORIGIN}/tinh/ha-noi`);
    expect(body).toContain("NASA FIRMS");
    expect(body).toContain("Đặc khu Hoàng Sa (TP Đà Nẵng) / Hoang Sa Special Zone (Da Nang)");
    expect(body).toContain("Đặc khu Trường Sa (tỉnh Khánh Hòa) / Truong Sa Special Zone (Khanh Hoa)");
    expect(body).toMatch(/\/tinh\/da-nang\):[^\n]*\n  - \[Đặc khu Hoàng Sa/);
    expect(body).toMatch(/\/tinh\/khanh-hoa\):[^\n]*\n  - \[Đặc khu Trường Sa/);
    expect(body).not.toMatch(/island group/i);
    expect(body).toContain(`${CANONICAL_ORIGIN}/bai-viet/diem-nhiet-ve-tinh`);
    expect(body).not.toMatch(/(?:firetrace|chayrung)\.orangecloud\.vn/);
  });

  it("serves a published article with the disclaimer as text, not raw markdown", async () => {
    const response = await text("/bai-viet/diem-nhiet-ve-tinh");
    expect(response.status).toBe(200);
    const html = await response.text();
    expect(html).toContain("<strong>Điểm nhiệt không phải đám cháy đã xác nhận.</strong>");
    const faqUrl = "https://www.earthdata.nasa.gov/data/tools/firms/faq";
    const viSource = `<a href="${faqUrl}">Hỏi đáp NASA FIRMS</a>`;
    expect(html).toContain(`<li>${viSource}</li>`);
    expect(html).toContain(`Nguồn: ${viSource}</p>`);
    expect(html).toContain(`Source: <a href="${faqUrl}">NASA FIRMS FAQ</a></p>`);
    expect(html).toContain(DISCLAIMER);
    expect(html).not.toContain("[cần kiểm chứng]");
    const article = html.slice(html.indexOf("<article>"), html.indexOf("</article>"));
    expect(article).not.toContain("**");
    expect(article).not.toMatch(/<a\b[^>]*>\s*\d+\s*<\/a>/);
    expect(article).toContain('<a href="https://www.earthdata.nasa.gov/data/tools/firms/faq">');
    expect(article).not.toMatch(/\[[a-z0-9]+(?:-[a-z0-9]+)*\]/);
    expect(article).not.toContain("`");
    expect(html).toContain("overflow-wrap: anywhere");
    expect(html).toContain("Điểm nhiệt có phải đám cháy đã xác nhận không?");
    expect(html).toContain("Is a hotspot a confirmed fire?");
    expect(html).not.toContain("Điểm nhiệt tại Điểm nhiệt vệ tinh là gì");
    expect(html).not.toContain("Is a hotspot in What a satellite hotspot is");
    const graph = graphs(html) as { "@type"?: string; articleBody?: string; mainEntity?: { name?: string }[] }[];
    const faq = graph.find((node) => node["@type"] === "FAQPage");
    expect(faq?.mainEntity?.[0]?.name).toContain("Điểm nhiệt có phải đám cháy đã xác nhận không?");
    const schemaBody = graph.find((node) => node["@type"] === "Article")?.articleBody ?? "";
    expect(schemaBody).not.toContain("**");
    expect(schemaBody).not.toMatch(/\[[a-z0-9]+(?:-[a-z0-9]+)*\]/);
    expect(validateGraph(graph, true)).toEqual([]);
  });

  it("links the Sơn La DOI and cites the consolidated Penal Code", async () => {
    const season = await text("/bai-viet/mua-chay-rung");
    const seasonHtml = await season.text();
    expect(seasonHtml).toContain('href="https://doi.org/10.25073/2588-1094/vnuees.4088"');
    const doi = "https://doi.org/10.25073/2588-1094/vnuees.4088";
    expect(seasonHtml).toContain(`Nguồn: <a href="${doi}">Nghiên cứu Sơn La (2017)</a>`);
    expect(seasonHtml).toContain(`Source: <a href="${doi}">Sơn La study (2017)</a>`);
    expect(seasonHtml).toContain("Nguyễn Ngọc Thạch");
    expect(seasonHtml).toContain("Đặng Ngô Bảo Toàn");
    expect(seasonHtml).toContain("Phạm Xuân Cảnh");
    const sources = await text("/bai-viet/nguon-du-lieu-va-gioi-han");
    expect(await sources.text()).toContain('href="https://doi.org/10.25073/2588-1094/vnuees.4088"');
    const law = await text("/bai-viet/khi-o-gan-chay-rung");
    const lawHtml = await law.text();
    expect(lawHtml).toContain("văn bản hợp nhất 135/VBHN-VPQH");
    expect(lawHtml).not.toContain("sửa đổi năm 2017");
    expect(lawHtml).not.toContain("as amended in 2017");
  });

  it("omits the FAQ block when the article front matter has none", async () => {
    const response = await handleSite(new Request(`${CANONICAL_ORIGIN}/bai-viet/vi-du`), assets, [
      { ...sample, bodyVi: "Thân **đậm** [nguon].", bodyEn: "Body **bold** [source]." },
    ]);
    const html = await response.text();
    expect(html).not.toContain("Câu hỏi thường gặp");
    expect(html).not.toContain("Điểm nhiệt tại");
    const graph = graphs(html) as { "@type"?: string; articleBody?: string }[];
    expect(graph.some((node) => node["@type"] === "FAQPage")).toBe(false);
    const schemaBody = graph.find((node) => node["@type"] === "Article")?.articleBody ?? "";
    expect(schemaBody).toBe("Thân đậm.\n\nBody bold.");
    expect(validateGraph(graph, true, false)).toEqual([]);
  });

  it("renders matching editorial page layouts without removing bilingual content", async () => {
    const index = await text("/bai-viet");
    const listing = await index.text();
    expect(listing).toContain('class="editorial-articles"');
    expect(listing).toContain('class="seo editorial-subpage"');
    const article = await text("/bai-viet/diem-nhiet-ve-tinh");
    expect(await article.text()).toContain('class="editorial-reading"');
    const province = await text("/tinh/lang-son");
    const provinceHtml = await province.text();
    expect(provinceHtml).toContain('class="seo editorial-subpage"');
    expect(provinceHtml).toContain('href="/?province=20"');
  });

  it("lists every article at /bai-viet without an Article node", async () => {
    const response = await text("/bai-viet");
    expect(response.status).toBe(200);
    const html = await response.text();
    expect(html).toContain('href="/bai-viet"');
    expect(html).toContain("overflow-wrap: anywhere");
    for (const slug of [
      "cach-doc-firetrace",
      "cap-du-bao-chay-rung",
      "diem-nhiet-ve-tinh",
      "khi-o-gan-chay-rung",
      "mua-chay-rung",
      "nguon-du-lieu-va-gioi-han",
    ]) {
      expect(html).toContain(`href="/bai-viet/${slug}"`);
    }
    expect(validateGraph(graphs(html), false)).toEqual([]);
    const graph = graphs(html) as { "@type"?: string }[];
    expect(graph.some((node) => node["@type"] === "Article")).toBe(false);
  });
});

describe("server-rendered pages", () => {
  it("renders the home page with canonical, social tags, hreflang vi, and schema", async () => {
    const response = await handleRequest(new Request("https://chayrung.orangecloud.vn/"), { ...emptyRead, assets });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/html");
    const html = await response.text();
    expect(html).toContain(`<link rel="canonical" href="${CANONICAL_ORIGIN}/" />`);
    expect(response.headers.get("X-Robots-Tag")).toBe("noindex");
    expect(html).toContain(`<link rel="alternate" hreflang="vi" href="${CANONICAL_ORIGIN}/" />`);
    expect(html).toContain(`<link rel="alternate" hreflang="en" href="${CANONICAL_ORIGIN}/" />`);
    expect(html).toContain(`hreflang="x-default" href="${CANONICAL_ORIGIN}/"`);
    expect(html).toContain('name="description" lang="vi" content="Tra cứu điểm nhiệt vệ tinh tại Việt Nam, cấp cảnh báo cháy rừng theo xã và các vụ việc đã xác minh. Đối chiếu dữ liệu NASA FIRMS và PCCCR."');
    expect(html).toContain('name="description" lang="en" content="Explore satellite hotspots, local wildfire danger levels and verified incidents in Vietnam. Compare NASA FIRMS and PCCCR data."');
    expect(html).toContain('property="og:description" lang="en"');
    expect(html).toContain('name="twitter:description" lang="vi"');
    expect(html).toContain('<title>FireTrace — Bản đồ điểm nhiệt và nguy cơ cháy rừng Việt Nam</title>');
    expect(html).toContain('Theo dõi điểm nhiệt, cùng giữ rừng.');
    expect(html).toContain('name="keywords" content="bản đồ cháy rừng Việt Nam, điểm nhiệt vệ tinh, nguy cơ cháy rừng, cấp cảnh báo cháy rừng theo xã, NASA FIRMS, PCCCR, ghi nhận hiện trường, xác minh cháy rừng"');
    expect(html).toContain('property="og:locale:alternate" content="en_US"');
    expect(html).toContain('href="https://orangecloud.vn/"');
    expect(html).toContain("https://www.linkedin.com/in/sycule/");
    expect(html).toContain("Dự án phi lợi nhuận");
    expect(html).not.toContain("https://lookup.orangecloud.vn/");
    expect(html).not.toContain("https://onboarding.orangecloud.vn/");
    expect(html).not.toContain("https://ready.orangecloud.vn/");
    expect(html).toContain('"@id":"https://orangecloud.vn/#person"');
    expect(html).toContain("Không. Điểm nhiệt là chỗ vệ tinh thấy nhiệt, chưa phải đám cháy đã có người kiểm tra.");
    expect(html).toContain("No. A hotspot is a place a satellite saw heat, not a fire someone has checked.");
    const canonicalHome = await text("/");
    expect(canonicalHome.headers.get("X-Robots-Tag")).toBeNull();
    expect(html).toContain('property="og:title"');
    expect(html).toContain('property="og:url" content="https://chayrung.vn/"');
    expect(html).toContain('name="twitter:card" content="summary_large_image"');
    expect(html.match(/name="twitter:card"/g)).toHaveLength(1);
    expect(html).toContain("a.brand { display: inline-flex; flex-direction: row;");
    expect(html).toContain('property="og:image" content="https://chayrung.vn/og/home.png"');
    expect(html).toContain('name="twitter:image" content="https://chayrung.vn/og/home.png"');
    expect(html).toContain('property="og:image:width" content="1200"');
    expect(html).toContain('property="og:image:height" content="630"');
    expect(html).toContain('property="og:image:type" content="image/png"');
    expect(html).toContain('href="/favicon.svg"');
    expect(html).toContain('href="/favicon.ico"');
    expect(html).toContain('rel="apple-touch-icon" href="/apple-touch-icon.png"');
    expect(html).toContain('href="/site.webmanifest"');
    expect(html).toContain('name="theme-color" content="#f3f0e8"');
    expect(html).toContain('src="/brand/mark.svg"');
    expect(html).not.toContain("data:image/svg+xml");
    expect(html).toContain("body.seo-page {");
    expect(html).not.toMatch(/body \{/);
    expect(html).not.toContain("tiles.openfreemap.org");
    expect(html).toContain(DISCLAIMER);
    expect(html).toContain('data-hydrate="map"');
    expect(html).not.toContain('class="seo-page"');
    expect(html).toContain('src="/assets/index-abc.js"');
    expect(html).toContain('href="/tinh/ha-noi"');
    expect(html).not.toMatch(/(?:firetrace|chayrung)\.orangecloud\.vn/);
    expect(html).not.toContain('id="app"></div>');
    expect(validateGraph(graphs(html), false)).toEqual([]);
  });

  it("marks workers.dev and preview hosts noindex", async () => {
    const workers = await handleRequest(new Request("https://vn-wildfire.example.workers.dev/"), { ...emptyRead, assets });
    expect(workers.status).toBe(200);
    expect(workers.headers.get("X-Robots-Tag")).toBe("noindex");
    const preview = await handleRequest(new Request("https://vn-wildfire.pages.dev/about"), { ...emptyRead, assets });
    expect(preview.headers.get("X-Robots-Tag")).toBe("noindex");
    const robots = await handleRequest(new Request("https://vn-wildfire.example.workers.dev/robots.txt"), { ...emptyRead, assets });
    expect(robots.headers.get("X-Robots-Tag")).toBe("noindex");
    const canonicalRobots = await text("/robots.txt");
    expect(canonicalRobots.headers.get("X-Robots-Tag")).toBeNull();
  });

  it("renders about and every kind of province page", async () => {
    for (const pathname of ["/about", "/tinh/ha-noi", "/tinh/hoang-sa", "/tinh/truong-sa", "/tinh/dak-lak"]) {
      const response = await text(pathname);
      expect(response.status, pathname).toBe(200);
      const html = await response.text();
      expect(html, pathname).toContain(DISCLAIMER);
      expect(html, pathname).toContain(`href="${CANONICAL_ORIGIN}${pathname}"`);
      expect(html, pathname).toContain('data-hydrate="page"');
      expect(html, pathname).toContain('class="seo-page"');
      expect(html, pathname).toContain('hreflang="en"');
      expect(html, pathname).toContain('name="description" lang="vi"');
      expect(html, pathname).toContain('name="description" lang="en"');
      expect(html, pathname).toContain('href="https://orangecloud.vn/"');
      expect(validateGraph(graphs(html), false), pathname).toEqual([]);
    }
    const about = await (await text("/about")).text();
    expect(about).toContain("DỰ ÁN PHI LỢI NHUẬN · ORANGE CLOUD");
    expect(about).toContain("<h1>Mình vừa làm một cái bản đồ theo dõi cháy rừng ở Việt Nam</h1>");
    expect(about).toContain('href="#contact-vi"');
    expect(about).toContain('id="contact-vi"');
    expect(about).toContain("Chấm đỏ ấy có phải là cháy rừng?");
    expect(about).toContain("Is that red dot a forest fire?");
    expect(about).toContain("Màn hình kiểm lâm với dữ liệu mẫu");
    const gallery = [...about.matchAll(/class="story-image" href="([^"]+)"/g)].map(match => match[1]);
    expect(gallery).toHaveLength(16);
    expect(new Set(gallery).size).toBe(8);
    expect(gallery.slice(0, 8)).toEqual(gallery.slice(8));
    expect(about).toContain("NONPROFIT PROJECT · ORANGE CLOUD");
    expect(about.match(/href="https:\/\/buymeacoffee\.com\/sycule"/g)).toHaveLength(2);
    expect(about.match(/href="mailto:info@orangecloud\.vn"/g)).toHaveLength(2);
    expect(about).not.toContain("Trang này không có hộp thư riêng");
    expect(about).toContain("Đây không phải dịch vụ cảnh báo chính thức");
    expect(about).toContain("This is not an official warning service");
    expect(about).toContain("We acknowledge the use of imagery provided by services from NASA's Global Imagery Browse Services (GIBS), part of NASA's Earth Science Data and Information System (ESDIS).");
    expect(about).toContain("Fire Information for Resource Management System (FIRMS)");
    expect(about).toContain("© OpenStreetMap contributors © OpenMapTiles © OpenFreeMap");
    expect(about).toContain("114 (cứu hỏa)");
    expect(about).toContain("Phương pháp");
    expect(about).toContain("Methodology");
    expect(about).toContain("10.25073/2588-1094/vnuees.4088");
    expect(about).toContain("AUC 0.461");
    expect(about).toContain("AUC 0.825");
    expect(about).toContain("call 114 (fire)");
    expect(about).not.toContain("114 (cứu hỏa / fire)");
    expect(about).not.toContain("Đây không phải dịch vụ cảnh báo chính thức. This is not an official warning service.");
    expect(about).toContain('data-lang="en" hidden');
    expect(about).toContain('data-testid="about-lang"');
    const haNoi = await (await text("/tinh/ha-noi")).text();
    expect(haNoi).toContain("Thành phố Hà Nội");
    expect(haNoi).toContain("Ha Noi City");
    expect(haNoi).toContain("Nghị quyết 202/2025/QH15");
    const home = await (await text("/")).text();
    const idOf = (html: string, type: string) => {
      const graph = graphs(html) as { "@type"?: string; "@id"?: string }[];
      return graph.find((node) => node["@type"] === type)?.["@id"];
    };
    expect(idOf(home, "Dataset")).toBe(`${CANONICAL_ORIGIN}/#dataset`);
    expect(idOf(about, "Dataset")).toBe(`${CANONICAL_ORIGIN}/about#dataset`);
    expect(idOf(haNoi, "Dataset")).toBe(`${CANONICAL_ORIGIN}/tinh/ha-noi#dataset`);
    expect(idOf(home, "FAQPage")).toBe(`${CANONICAL_ORIGIN}/#faq`);
    expect(idOf(about, "FAQPage")).toBe(`${CANONICAL_ORIGIN}/about#faq`);
    expect(idOf(haNoi, "FAQPage")).toBe(`${CANONICAL_ORIGIN}/tinh/ha-noi#faq`);
    expect(haNoi).toContain('property="og:image" content="https://chayrung.vn/og/province.png"');
    expect(about).toContain('property="og:image" content="https://chayrung.vn/og/home.png"');
    expect(home).toContain("Điểm nhiệt tại Việt Nam");
    expect(about).toContain("Điểm nhiệt trên FireTrace");
    expect(about).not.toContain("tại FireTrace");
    expect(haNoi).toContain("Điểm nhiệt tại Thành phố Hà Nội");
    expect(home).not.toContain("Điểm nhiệt tại Thành phố Hà Nội");
    expect(haNoi).toContain('href="tel:114"');
    expect(haNoi).toContain("ⓘ");
    expect(haNoi).toContain('data-testid="stat-7"');
    expect(haNoi).toContain('data-testid="stat-30"');
    expect(haNoi).toContain('data-testid="hotspot-list"');
    expect(haNoi).toContain('<span data-province-lang="vi" lang="vi">Bản đồ</span><span data-province-lang="en" lang="en" hidden>Map</span>');
    expect(haNoi).toContain('<span data-province-lang="en" lang="en" hidden>A hotspot is not a confirmed fire</span>');
    expect(haNoi).not.toContain('>Gọi cứu hỏa / Call fire and rescue<');
    expect(haNoi).toContain('data-testid="notice-list"');
    expect(haNoi).toContain("data-province-view");
    const hoangSa = await (await text("/tinh/hoang-sa")).text();
    expect(hoangSa).toContain('<h1><span data-province-lang="vi" lang="vi">Đặc khu Hoàng Sa (TP Đà Nẵng)</span><span data-province-lang="en" lang="en" hidden>Hoang Sa Special Zone (Da Nang)</span></h1>');
    expect(hoangSa).toContain("Hoang Sa Special Zone (Da Nang)");
    expect(hoangSa).toContain('href="/tinh/da-nang"');
    expect(hoangSa).toContain("Thành phố Đà Nẵng");
    expect(hoangSa).not.toMatch(/island group/i);
    expect(hoangSa).not.toContain("Quần đảo");
    const hoangGraph = graphs(hoangSa) as { "@type"?: string; spatialCoverage?: { containedInPlace?: { name?: string; url?: string } }; itemListElement?: { item?: string }[] }[];
    const hoangPlace = hoangGraph.find((node) => node["@type"] === "Dataset")?.spatialCoverage?.containedInPlace;
    expect(hoangPlace?.url).toBe(`${CANONICAL_ORIGIN}/tinh/da-nang`);
    expect(hoangPlace?.name).toBe("Thành phố Đà Nẵng / Da Nang");
    const hoangCrumbs = hoangGraph.find((node) => node["@type"] === "BreadcrumbList")?.itemListElement?.map((item) => item.item);
    expect(hoangCrumbs).toEqual([
      `${CANONICAL_ORIGIN}/`,
      `${CANONICAL_ORIGIN}/tinh/da-nang`,
      `${CANONICAL_ORIGIN}/tinh/hoang-sa`,
    ]);
    const truongSa = await (await text("/tinh/truong-sa")).text();
    expect(truongSa).toContain('<h1><span data-province-lang="vi" lang="vi">Đặc khu Trường Sa (tỉnh Khánh Hòa)</span><span data-province-lang="en" lang="en" hidden>Truong Sa Special Zone (Khanh Hoa)</span></h1>');
    expect(truongSa).toContain("Truong Sa Special Zone (Khanh Hoa)");
    expect(truongSa).toContain('href="/tinh/khanh-hoa"');
    expect(truongSa).toContain("Tỉnh Khánh Hòa");
    const truongGraph = graphs(truongSa) as { "@type"?: string; spatialCoverage?: { containedInPlace?: { name?: string; url?: string } }; itemListElement?: { item?: string }[] }[];
    expect(truongGraph.find((node) => node["@type"] === "Dataset")?.spatialCoverage?.containedInPlace).toMatchObject({
      name: "Tỉnh Khánh Hòa / Khanh Hoa",
      url: `${CANONICAL_ORIGIN}/tinh/khanh-hoa`,
    });
    expect(truongGraph.find((node) => node["@type"] === "BreadcrumbList")?.itemListElement?.map((item) => item.item)).toEqual([
      `${CANONICAL_ORIGIN}/`,
      `${CANONICAL_ORIGIN}/tinh/khanh-hoa`,
      `${CANONICAL_ORIGIN}/tinh/truong-sa`,
    ]);
    expect(home).toMatch(/href="\/tinh\/da-nang"[\s\S]*?<ul>[\s\S]*?href="\/tinh\/hoang-sa"/);
    expect(home).toMatch(/href="\/tinh\/khanh-hoa"[\s\S]*?<ul>[\s\S]*?href="\/tinh\/truong-sa"/);
    expect(home).toContain("Đặc khu Hoàng Sa (TP Đà Nẵng)");
    expect(home).not.toMatch(/island group/i);
  });

  it("serves the checklist at /lam-gi and redirects the .html address", async () => {
    let assetFetches = 0;
    const response = await handleRequest(new Request(`${CANONICAL_ORIGIN}/lam-gi`), {
      ...emptyRead,
      assets: {
        async fetch() {
          assetFetches += 1;
          return new Response(null, { status: 307, headers: { Location: `${CANONICAL_ORIGIN}/lam-gi` } });
        },
      },
    });
    expect(assetFetches).toBe(0);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/html");
    const html = await response.text();
    expect(html).toContain("Việc nên làm khi ở gần cháy rừng");
    expect(html).toContain('href="tel:114"');
    expect(html).toContain("Điểm nhiệt không phải đám cháy đã xác nhận");
    expect(html).toContain('data-lang="en" lang="en" hidden');
    expect(html).toContain('rel="canonical" href="https://chayrung.vn/lam-gi"');
    expect(html).toBe(readFileSync(join(repoRoot, "web/public/lam-gi.html"), "utf8"));
    const alias = await text("/lam-gi.html");
    expect(alias.status).toBe(301);
    expect(alias.headers.get("Location")).toBe(`${CANONICAL_ORIGIN}/lam-gi`);
    const slash = await text("/lam-gi/");
    expect(slash.status).toBe(301);
    expect(slash.headers.get("Location")).toBe(`${CANONICAL_ORIGIN}/lam-gi`);
  });

  it("renders an article from the content directory shape", async () => {
    const response = await handleSite(new Request(`${CANONICAL_ORIGIN}/bai-viet/vi-du`), assets, [sample]);
    expect(response.status).toBe(200);
    const html = await response.text();
    expect(html).toContain("Điểm nhiệt là gì");
    expect(html).toContain("What a hotspot is");
    expect(html).toContain("Đoạn một.");
    expect(html).toContain("Paragraph one.");
    expect(html).toContain("Đoạn hai &amp; &lt;nhiệt&gt;.");
    const marked = articleBody({
      ...sample,
      bodyVi: "**Đậm.**\n\n- Một\n- Hai & <ba>",
      bodyEn: "1. First\n2. Second",
    });
    expect(marked).toContain("<strong>Đậm.</strong>");
    expect(marked).toContain("<ul><li>Một</li><li>Hai &amp; &lt;ba&gt;</li></ul>");
    expect(marked).toContain("<ol><li>First</li><li>Second</li></ol>");
    expect(html).toContain(DISCLAIMER);
    expect(html).toContain('data-hydrate="page"');
    expect(html).toContain('name="description" lang="vi" content="Giải thích ngắn. Điểm nhiệt không phải đám cháy đã xác nhận."');
    expect(html).toContain('name="description" lang="en" content="A short explanation. A hotspot is not a confirmed fire."');
    expect(html).toContain('"author":{"@id":"https://orangecloud.vn/#person"}');
    expect(html).toContain('"publisher":{"@id":"https://orangecloud.vn/#person"}');
    expect(html).toContain('property="og:type" content="article"');
    expect(html.match(/name="twitter:card"/g)).toHaveLength(1);
    expect(html).toContain('name="twitter:card" content="summary_large_image"');
    expect(html).toContain('property="og:image" content="https://chayrung.vn/og/article.png"');
    expect(html).toContain('name="twitter:image" content="https://chayrung.vn/og/article.png"');
    expect(html).toContain(`"image":"${CANONICAL_ORIGIN}/og/article.png"`);
    expect(html).not.toMatch(/og:image" content="[^"]*(eox|googleapis|esri|bing\.com|openfreemap)/i);
    expect(html).not.toContain("Câu hỏi thường gặp");
    expect(html).not.toContain("Điểm nhiệt tại Điểm nhiệt là gì");
    expect(validateGraph(graphs(html), true, false)).toEqual([]);
    const sitemap = await handleSite(new Request(`${CANONICAL_ORIGIN}/sitemap.xml`), null, [sample]);
    expect(await sitemap.text()).toContain(`${CANONICAL_ORIGIN}/bai-viet/vi-du`);
  });

  it("returns real 404 and 405 statuses instead of the SPA shell", async () => {
    const missing = await text("/khong-co-trang");
    expect(missing.status).toBe(404);
    expect(missing.headers.get("content-type")).toContain("text/html");
    expect(missing.headers.get("X-Robots-Tag")).toBe("noindex");
    const missingHtml = await missing.text();
    expect(missingHtml).toContain("Không tìm thấy trang / Page not found");
    expect(missingHtml).toContain(DISCLAIMER);
    expect(missingHtml).toContain('content="noindex"');
    expect(missingHtml).not.toContain('rel="canonical"');
    expect(missingHtml).not.toContain("/assets/index-abc.js");

    const province = await text("/tinh/khong-co");
    expect(province.status).toBe(404);
    const article = await text("/bai-viet/khong-co");
    expect(article.status).toBe(404);
    const bare = await text("/tinh");
    expect(bare.status).toBe(404);

    let htmlFetches = 0;
    const unknownHtml = await handleRequest(new Request(`${CANONICAL_ORIGIN}/khong-co.html`), {
      ...emptyRead,
      assets: {
        async fetch() {
          htmlFetches += 1;
          return new Response(shell, { status: 200, headers: { "content-type": "text/html; charset=utf-8" } });
        },
      },
    });
    expect(htmlFetches).toBe(0);
    expect(unknownHtml.status).toBe(404);
    expect(unknownHtml.headers.get("X-Robots-Tag")).toBe("noindex");
    const unknownHtmlBody = await unknownHtml.text();
    expect(unknownHtmlBody).toContain("Không tìm thấy trang / Page not found");
    expect(unknownHtmlBody).toContain("This address is not on FireTrace");
    expect(unknownHtmlBody).toContain(DISCLAIMER);
    expect(unknownHtmlBody).not.toContain("/assets/index-abc.js");
    expect(unknownHtmlBody).not.toContain('rel="canonical"');

    let fetches = 0;
    const soft = await handleRequest(new Request(`${CANONICAL_ORIGIN}/khong-co-trang`), {
      ...emptyRead,
      assets: {
        async fetch() {
          fetches += 1;
          return new Response("<html><div id=\"app\"></div></html>", {
            status: 200,
            headers: { "content-type": "text/html; charset=utf-8" },
          });
        },
      },
    });
    expect(fetches).toBe(0);
    expect(soft.status).toBe(404);

    const leaked = await text("/missing.js");
    expect(leaked.status).toBe(404);
    expect(await leaked.text()).not.toContain("/assets/index-abc.js");

    const script = await text("/assets/app.js");
    expect(script.status).toBe(200);
    expect(script.headers.get("content-type")).toContain("javascript");

    const head = await text("/sitemap.xml", { method: "HEAD" });
    expect(head.status).toBe(200);
    expect(head.headers.get("content-type")).toContain("application/xml");
    expect(await head.text()).toBe("");

    const options = await text("/robots.txt", { method: "OPTIONS" });
    expect(options.status).toBe(204);
    expect(options.headers.get("Allow")).toContain("GET");

    const posted = await text("/", { method: "POST" });
    expect(posted.status).toBe(405);

    const slash = await text("/about/");
    expect(slash.status).toBe(301);
    expect(slash.headers.get("Location")).toBe(`${CANONICAL_ORIGIN}/about`);
    const articlesSlash = await text("/bai-viet/");
    expect(articlesSlash.status).toBe(301);
    expect(articlesSlash.headers.get("Location")).toBe(`${CANONICAL_ORIGIN}/bai-viet`);
    const index = await text("/index.html");
    expect(index.status).toBe(301);
    expect(index.headers.get("Location")).toBe(`${CANONICAL_ORIGIN}/`);
    const oldHost = await handleRequest(new Request("https://chayrung.orangecloud.vn/index.html"), { ...emptyRead, assets });
    expect(oldHost.status).toBe(301);
    expect(oldHost.headers.get("Location")).toBe("https://chayrung.orangecloud.vn/");

    const projectCard = await text("/og/home.png");
    expect(projectCard.status).toBe(200);
    expect(projectCard.headers.get("Content-Type")).toBe("image/png");
    const legacyOg = await text("/og.png");
    expect(legacyOg.status).toBe(301);
    expect(legacyOg.headers.get("Location")).toBe(`${CANONICAL_ORIGIN}/og/home.png`);
    const legacyOgSlash = await text("/og.png/");
    expect(legacyOgSlash.status).toBe(301);
    expect(legacyOgSlash.headers.get("Location")).toBe(`${CANONICAL_ORIGIN}/og/home.png`);
  });

  it("rejects a dataset graph that omits the licence", () => {
    const problems = validateGraph(
      [
        { "@type": "WebSite", name: "FireTrace", url: `${CANONICAL_ORIGIN}/`, inLanguage: "vi" },
        { "@type": "Organization", name: "FireTrace", url: `${CANONICAL_ORIGIN}/` },
        { "@type": "Dataset", name: "NASA FIRMS", description: DISCLAIMER, citation: "FIRMS", isAccessibleForFree: true, creator: { "@type": "Organization", name: "NASA FIRMS", url: "https://www.earthdata.nasa.gov/data/tools/firms" }, spatialCoverage: { "@type": "Place", name: "Việt Nam" } },
        { "@type": "FAQPage", mainEntity: [{ "@type": "Question", name: "Q", acceptedAnswer: { "@type": "Answer", text: DISCLAIMER } }] },
        { "@type": "BreadcrumbList", itemListElement: [{ "@type": "ListItem", position: 1, name: "FireTrace", item: `${CANONICAL_ORIGIN}/` }] },
      ],
      false,
    );
    expect(problems).toContain("Dataset missing license");
  });
});

describe("article content directory", () => {
  it("reads markdown from a directory and matches the bundled list", async () => {
    const dir = mkdtempSync(join(tmpdir(), "firetrace-articles-"));
    try {
      writeFileSync(
        join(dir, "vi-du.md"),
        `---
title_vi: Điểm nhiệt là gì
title_en: What a hotspot is
description_vi: Giải thích ngắn.
description_en: A short explanation.
updated: 2026-10-18
---
Đoạn một.

---en---
Paragraph one.
`,
      );
      const articles = readArticleDirectory(dir);
      expect(articles).toEqual([
        {
          slug: "vi-du",
          titleVi: "Điểm nhiệt là gì",
          titleEn: "What a hotspot is",
          descriptionVi: "Giải thích ngắn.",
          descriptionEn: "A short explanation.",
          updated: "2026-10-18",
          bodyVi: "Đoạn một.",
          bodyEn: "Paragraph one.",
          faqs: [],
        },
      ]);
      expect(parseArticleSource("note.json", JSON.stringify({
        title_vi: "Một",
        title_en: "One",
        description_vi: "Mô tả",
        description_en: "Description",
        updated: "2026-10-18",
        body_vi: "Nội dung",
        body_en: "Body",
      })).slug).toBe("note");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }

    const bundled = readArticleDirectory(join(repoRoot, "web/content/articles"));
    expect(bundled).toEqual(bundledArticles);
  });

  it("keeps canonical tags on the Vite shell", () => {
    const html = readFileSync(join(repoRoot, "web/index.html"), "utf8");
    expect(html).toContain('rel="canonical" href="https://chayrung.vn/"');
    expect(html).toContain('hreflang="vi"');
    expect(html).toContain('hreflang="en"');
    expect(html).toMatch(/name="description"\s+lang="vi"/);
    expect(html).toMatch(/name="description"\s+lang="en"/);
    expect(html).toContain('href="https://orangecloud.vn/"');
    expect(html).toContain('property="og:title"');
    expect(html).toContain('name="twitter:card" content="summary_large_image"');
    expect(html).toContain(DISCLAIMER);
    expect(html).toContain('data-hydrate="map"');
    expect(html).not.toContain("<div id=\"app\"></div>");
    expect(html).not.toMatch(/(?:firetrace|chayrung)\.orangecloud\.vn/);
    expect(html).not.toContain("fonts.googleapis.com");
    expect(html).not.toContain("tiles.openfreemap.org");
    expect(html).toContain('property="og:image" content="https://chayrung.vn/og/home.png"');
    expect(html.match(/name="twitter:card"/g)).toHaveLength(1);
    expect(html).not.toContain("data:image/svg+xml");
    expect(html).toContain('name="twitter:image:alt"');
    const photo = readFileSync(join(repoRoot, "web/public/og/home.png"));
    expect([...photo.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
    const size = new DataView(photo.buffer, photo.byteOffset, photo.byteLength);
    expect(size.getUint32(16)).toBe(1200);
    expect(size.getUint32(20)).toBe(630);
  });
});

describe("public Google Tag Manager", () => {
  it.each(["/", "/about", "/bai-viet", "/bai-viet/cach-doc-firetrace", "/ban-tin", "/tinh/ha-noi", "/fire/evt_123"])(
    "includes one async loader and initializes the data layer on %s", async path => {
      const res = await text(path);
      expect(res.status).toBe(200);
      const html = await res.text();
      const head = html.split("</head>")[0];
      expect(html.split("GTM-5HGLWWD5")).toHaveLength(2);
      expect(head).toContain('<script async src="https://www.googletagmanager.com/gtm.js?id=GTM-5HGLWWD5"></script>');
      expect(head).toContain("window.dataLayer = window.dataLayer || [];");
      expect(head).toContain("gtag('js', new Date());");
    },
  );

  it("keeps private shells, local pages, offline help and errors free of the tag", async () => {
    const { appShell } = await import("../src/incidents/routes.ts");
    const get = (path: string) => new Request(CANONICAL_ORIGIN + path);
    const publicPage = await appShell(get("/vu-viec"), {WEB: assets});
    expect((await publicPage.text()).split("GTM-5HGLWWD5")).toHaveLength(2);
    for (const path of ["/kiem-lam", "/ghi-nhan", "/theo-doi"]) {
      expect(await (await appShell(get(path), {WEB: assets})).text()).toBe(shell);
    }
    for (const response of [await handleSite(new Request("http://localhost/"),assets),
      await text("/lam-gi"), await text("/missing"), await text("/robots.txt"), await text("/assets/app.js")]) {
      expect(await response.text()).not.toContain("googletagmanager");
    }
    expect(await (await text("/", {method:"HEAD"})).text()).toBe("");
  });
});
