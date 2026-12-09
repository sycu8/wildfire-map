import { profileHtml } from "../../../web/src/province-profile.ts";
import type { FirePoint } from "../store/read.ts";
import type { ProvinceNotice } from "../province/notices.ts";
import type { ProvincePageData, ProvinceWindowStats } from "../province/page.ts";
import { HEAT_LEVELS, SURE_LEVELS, heatLevel, plainDay, sureLevel } from "../../../web/src/plain.ts";
import { escapeHtml } from "./copy.ts";

/**
 * The province view rendered into the SEO page. The client hydrates this
 * markup; it does not replace it.
 */
export function provinceViewHtml(data: ProvincePageData): string {
  const heading = data.parent_province ? data.full_name_vi : data.name_vi;
  const headingEn = data.parent_province ? data.full_name_en : data.name_en;
  const note = data.note_vi
    ? `<p class="note" data-testid="province-note">${localized(data.note_vi,data.note_en ?? data.note_vi)}</p>`
    : `<p class="note" data-testid="province-note" hidden></p>`;
  const parent = data.parent_province
    ? `<p class="note" data-testid="parent-row"><a class="text-link" data-testid="parent-province" href="/tinh/${escapeHtml(data.parent_province)}">${localized(data.parent_label_vi ?? data.parent_province,data.parent_label_en ?? data.parent_province)}</a></p>`
    : `<p class="note" data-testid="parent-row" hidden><a class="text-link" data-testid="parent-province"></a></p>`;
  const hotspots = data.hotspots.map(hotspotItem).join("");
  const notices = data.notices.map(noticeItem).join("");
  return `<section class="province-shell" data-province-view data-testid="province-article">
    <div class="controls" role="group" data-i18n-aria="langLabel">
      <button type="button" class="chip" data-lang="vi" aria-pressed="true" data-i18n-aria="langVi" data-testid="lang-vi">VI</button>
      <button type="button" class="chip" data-lang="en" aria-pressed="false" data-i18n-aria="langEn" data-testid="lang-en">EN</button>
    </div>
    <p class="disclaimer" data-testid="disclaimer"><strong><span data-province-lang="vi" lang="vi">Điểm nhiệt không phải đám cháy đã xác nhận</span><span data-province-lang="en" lang="en" hidden>A hotspot is not a confirmed fire</span></strong>
      <button type="button" class="info" data-info="hotspot" data-i18n-aria="infoHotspotLabel" data-testid="info-hotspot" aria-expanded="false" aria-haspopup="dialog"><span aria-hidden="true">ⓘ</span></button>
    </p>
    <p class="status" data-testid="status" role="status"></p>
    <h2 data-testid="province-name">${localized(heading,headingEn)}</h2>
    ${note}
    ${parent}
    <div data-testid="profile-overview">${profileHtml(data.slug,"vi")}</div>
    <section data-testid="province-weather" class="profile-panel" hidden></section>
    <div class="call-row">
      <a class="call-card" data-testid="call-114" href="tel:114">
        <span class="call-number">114</span>
        <span class="call-copy">
          <strong data-i18n="call114Title">Gọi cứu hỏa</strong>
          <span data-i18n="call114Body">Cảnh sát phòng cháy, chữa cháy và cứu nạn, cứu hộ.</span>
        </span>
      </a>
      <button type="button" class="info" data-info="call114" data-i18n-aria="infoCall114Label" data-testid="info-call114" aria-expanded="false" aria-haspopup="dialog"><span aria-hidden="true">ⓘ</span></button>
    </div>
    <section class="stat-grid" data-testid="stats">
      <h2><span data-i18n="stats7">7 ngày</span> · <span data-i18n="stats30">30 ngày</span>
        <button type="button" class="info" data-info="stats" data-i18n-aria="infoStatsLabel" data-testid="info-stats" aria-expanded="false" aria-haspopup="dialog"><span aria-hidden="true">ⓘ</span></button>
      </h2>
      <div class="stat-card"><p data-i18n="stats7">7 ngày</p><strong data-testid="stat-7">${data.stats.days_7.count}</strong><p class="stat-extra" data-testid="stat-7-extra">${levelChip(data.stats.days_7)}</p><span data-testid="stat-7-window">${windowLabel(data.stats.days_7)}</span></div>
      <div class="stat-card"><p data-i18n="stats30">30 ngày</p><strong data-testid="stat-30">${data.stats.days_30.count}</strong><p class="stat-extra" data-testid="stat-30-extra">${levelChip(data.stats.days_30)}</p><span data-testid="stat-30-window">${windowLabel(data.stats.days_30)}</span></div>
    </section>
    <div class="province-layout">
      <div><div id="province-map" data-testid="province-map"></div><div data-testid="protected-controls"></div></div>
      <div>
        <section data-testid="hotspot-section"${data.hotspots.length ? "" : " hidden"}>
          <h2 data-i18n="recentHotspots">Điểm nhiệt 7 ngày gần đây</h2>
          <p class="empty" data-testid="no-hotspots" hidden></p>
          <ul data-testid="hotspot-list">${hotspots}</ul>
        </section>
        <section data-testid="notice-section"${data.notices.length ? "" : " hidden"}>
          <h2 data-i18n="notices">Thông báo</h2>
          <p class="empty" data-testid="no-notices" hidden></p>
          <ul data-testid="notice-list">${notices}</ul>
        </section>
        <p class="checklist-link"><a data-testid="checklist-link" href="/lam-gi" data-i18n="checklistLink">Việc nên làm khi ở gần cháy rừng</a></p>
      </div>
    </div>
    <div data-testid="profile-details">${profileHtml(data.slug,"vi","details")}</div>
    <div class="popover" data-testid="popover" role="dialog" hidden>
      <p data-testid="popover-body"></p>
      <button type="button" class="chip" data-testid="popover-close" data-i18n="close">Đóng</button>
    </div>
  </section>`;
}

function localized(vi: string, en: string): string {
  return `<span data-province-lang="vi" lang="vi">${escapeHtml(vi)}</span><span data-province-lang="en" lang="en" hidden>${escapeHtml(en)}</span>`;
}

function windowLabel(stat: ProvinceWindowStats): string {
  return localized(`${plainDay(stat.from, "vi")} – ${plainDay(stat.to, "vi")}`, `${plainDay(stat.from, "en")} – ${plainDay(stat.to, "en")}`);
}

function levelChip(stat: ProvinceWindowStats): string {
  const level = heatLevel(stat.frp_max);
  if (!level) return "";
  const words = HEAT_LEVELS[level];
  return `<span class="level-chip"><span class="swatch" style="background:${words.color}"></span>${localized(words.vi,words.en)}</span>`;
}

function hotspotItem(point: FirePoint): string {
  const level = heatLevel(point.frp);
  const sure = sureLevel(point.confidence);
  const bits = [
    localized(plainDay(point.acq_datetime_utc, "vi"),plainDay(point.acq_datetime_utc, "en")),
    level ? localized(HEAT_LEVELS[level].vi,HEAT_LEVELS[level].en) : "",
    sure ? localized(SURE_LEVELS[sure].vi,SURE_LEVELS[sure].en) : "",
  ].filter(Boolean);
  return `<li><div class="hotspot-main"><time datetime="${escapeHtml(point.acq_datetime_utc)}">${bits[0] ?? ""}</time>${bits.length > 1 ? ` · ${bits.slice(1).join(" · ")}` : ""}</div></li>`;
}

function noticeItem(notice: ProvinceNotice): string {
  return `<li><strong>${localized(notice.title_vi,notice.title_en)}</strong><p>${localized(notice.body_vi,notice.body_en)}</p><a href="${escapeHtml(notice.source_url)}">${escapeHtml(notice.source_name)}</a></li>`;
}
