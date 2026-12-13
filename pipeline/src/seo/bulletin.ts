import { PROVINCE_CATALOG } from "../admin/provinces.ts";
import { fold } from "../news/match.ts";
import { cleanUrl, groupNews, sections, type Bulletin, type Group, type Section } from "../news/bulletin.ts";
import { canonicalUrl, escapeHtml as esc } from "./copy.ts";
import { localizedShell, pageLang as lang, type DocumentModel, type SpaTags } from "./html.ts";

const names = new Map(PROVINCE_CATALOG.map((p) => [p.code, p.name_vi]));
const dateFormat = new Intl.DateTimeFormat("vi-VN", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Asia/Ho_Chi_Minh",
});
const date = (time: string) => `<time datetime="${esc(time)}">${dateFormat.format(new Date(time))}</time>`;
const english = {
  fire: "Wildfires",
  prevent: "Prevention",
  protect: "Forest protection",
  grow: "Restoration",
  forest: "Forestry",
};
const topicLabel = (topic: Section) => lang(sections[topic], english[topic]);
function story({ lead: s, others }: Group) {
  const province = names.get(s.province ?? "");
  const related = others.length
    ? `<details><summary>${lang("Đối chiếu thêm " + others.length + " bài", others.length + " related reports")}</summary>
 <ul>${others.map((o) => `<li><a rel="noopener noreferrer" href="${esc(o.url)}" target="_blank">${esc(o.source)} · ${esc(o.title)} ↗</a></li>`).join("")}</ul></details>`
    : "";
  return `<article class="forest-story">
 <div class="forest-byline"><strong>${esc(s.source)}</strong>${date(s.publishedAt)}</div>
 <div><div class="forest-labels"><span data-topic="${s.topic}">${topicLabel(s.topic)}</span>${province ? esc(province) : ""}</div>
 <h2><a target="_blank" rel="noopener noreferrer" href="${esc(s.url)}">${esc(s.title)} <span aria-hidden="true">↗</span></a></h2>${related}</div></article>`;
}
export function bulletinDocument(
  data: Bulletin | null | undefined,
  params: URLSearchParams,
  tags: SpaTags,
): DocumentModel {
  const topic = params.get("topic") ?? "";
  const province = params.get("province") ?? "";
  const q = (params.get("q") ?? "").trim().slice(0, 100);
  const search = fold(q);
  const all = groupNews(
    (data?.stories ?? []).filter(
      (s) => cleanUrl(s.url) && Object.hasOwn(sections, s.topic) && Number.isFinite(Date.parse(s.publishedAt)),
    ),
  );
  const filtered = all.filter(
    ({ lead, others }) =>
      (!Object.hasOwn(sections, topic) || lead.topic === topic) &&
      (!names.has(province) || [lead, ...others].some((s) => s.province === province)) &&
      (!search ||
        [lead, ...others].some((s) =>
          fold(s.title + " " + s.source + " " + (names.get(s.province ?? "") ?? "")).includes(search),
        )),
  );
  const size = 15;
  const last = Math.max(1, Math.ceil(filtered.length / size));
  const page = Math.min(last, Math.max(1, Math.trunc(Number(params.get("page"))) || 1));
  function link(section: string, p = 1) {
    const args = new URLSearchParams();
    if (section) args.set("topic", section);
    if (names.has(province)) args.set("province", province);
    if (q) args.set("q", q);
    if (p > 1) args.set("page", String(p));
    return esc("/ban-tin" + (args.size ? "?" + args : ""));
  }
  const rows = filtered.slice((page - 1) * size, page * size);
  const options = [...names]
    .sort((a, b) => a[1].localeCompare(b[1], "vi"))
    .map(([code, name]) => `<option value="${code}"${province === code ? " selected" : ""}>${esc(name)}</option>`)
    .join("");
  const topics = ["", ...Object.keys(sections)]
    .map(
      (key) =>
        `<a href="${link(key)}"${key === topic ? ' aria-current="page"' : ""}>${key ? topicLabel(key as Section) : lang("Tất cả", "All")}</a>`,
    )
    .join("");
  const heading = lang("Bản tin rừng Việt Nam", "Vietnam forest news");
  const main = `<section class="forest-news">
 <div class="forest-mast"><p>FIRETRACE &nbsp; / &nbsp; ${lang("ĐIỂM BÁO", "PRESS REVIEW")}</p><h1>${heading}</h1>
 <div>${data?.updated ? lang("Cập nhật lúc ", "Updated ") + date(data.updated) + " · UTC+7" : lang("Đang cập nhật nguồn tin", "Updating feeds")}</div>
 <svg aria-hidden="true" viewBox="0 0 400 180" preserveAspectRatio="xMaxYMax slice">
 <circle cx="300" cy="59" r="30" fill="#f6c782"/>
 <path d="M0 156Q60 113 123 117T247 86Q305 48 400 94V180H0Z" fill="#51846d"/>
 <path d="M0 180Q130 158 186 130T294 106Q350 96 400 53V180Z" fill="#35664e"/>
 <path d="M0 180Q195 162 250 142T400 95V180Z" fill="#0b3028"/>
 <path id="fir-tree" d="M0 0l-10 24h5l-10 20h7l-13 20h18v12h6V64h18L8 44h7L5 24h5Z" fill="#0b3028" transform="translate(356 39) scale(1.25)"/>
 <use href="#fir-tree" x="-45" y="28"/><use href="#fir-tree" x="-112" y="65"/><use href="#fir-tree" x="36" y="-12"/></svg></div>
 <nav class="forest-tabs" aria-label="Chủ đề">${topics}</nav>
 <form method="get" action="/ban-tin" class="forest-filter">
 ${Object.hasOwn(sections, topic) ? `<input type="hidden" name="topic" value="${esc(topic)}">` : ""}
 <input name="q" type="search" maxlength="100" placeholder="Tìm tiêu đề, tên báo…" aria-label="Tìm tin" value="${esc(q)}">
 <select name="province" aria-label="Tỉnh, thành phố"><option value="">Tất cả địa phương</option>${options}</select>
 <button type="submit">${lang("Lọc tin", "Filter")}</button></form>
 <div class="forest-count"><strong>${filtered.length} ${lang("tin", "stories")}</strong>
 <details><summary>${lang("Cách chọn tin", "Selection criteria")}</summary>
 <p>${lang("FireTrace quét nguồn báo mỗi 6 giờ. Trong vòng 72 giờ, hệ thống so sánh tiêu đề, phần mở đầu và nội dung bài khi có thể, đồng thời xét địa bàn và diễn biến để nhóm tin trùng. Bài chính được chọn theo nguồn, dữ kiện địa phương, số liệu và cơ quan được dẫn. Bấm tiêu đề để đọc bài gốc. Tin báo không tự xác nhận cháy trên bản đồ.", "Feeds are checked every six hours. Related reports are grouped by wording, location, date and developments. The primary link reflects publisher, supporting facts and attribution. News alone does not verify a fire on the map.")}</p></details></div>
 ${rows.length ? rows.map(story).join("") : `<p>${!all.length ? lang("Chưa tải được bản tin. Vui lòng quay lại sau.", "News is currently unavailable.") : lang("Không tìm thấy tin phù hợp.", "No matching stories.")} <a href="/ban-tin">${lang("Xem tất cả", "View all")}</a></p>`}
 ${last > 1 ? `<nav class="forest-pages">${page > 1 ? `<a href="${link(topic, page - 1)}">← ${lang("Tin mới hơn", "Newer")}</a>` : ""} <span>${page} / ${last}</span> ${page < last ? `<a href="${link(topic, page + 1)}">${lang("Tin cũ hơn", "Older")} →</a>` : ""}</nav>` : ""}
 </section>`;
  return {
    path: "/ban-tin",
    title: "Bản tin rừng Việt Nam · FireTrace",
    descriptionVi:
      "Tin cháy rừng, phòng cháy, bảo vệ và phục hồi rừng tại Việt Nam. Tra cứu theo tỉnh, thành và đọc bài báo gốc.",
    descriptionEn: "Vietnamese reporting on forest fires, prevention, forestry and restoration by province.",
    hydrate: "page",
    status: 200,
    ogType: "website",
    noindex: params.size > 0,
    body: localizedShell(main, false),
    tags,
    graph: [
      {
        "@type": "CollectionPage",
        name: "Bản tin rừng Việt Nam",
        url: canonicalUrl("/ban-tin"),
        inLanguage: "vi",
        mainEntity: {
          "@type": "ItemList",
          itemListElement: rows.map(({ lead }, i) => ({
            "@type": "ListItem",
            position: i + 1,
            name: lead.title,
            url: lead.url,
          })),
        },
      },
    ],
  };
}
