import { fetchFire } from "./api.ts";
import type { FireDetail } from "./parse.ts";
import type { FireHover, MapFire, SelectedFire } from "./map/adapter.ts";
import { renderFireEvidence, type EvidencePoint, type EvidenceState } from "./fire-evidence.ts";

/** Every detection is inspectable. News matching never confirms a forest fire. */
export function mountFireNewsPopup(map: HTMLElement, lang: () => "vi" | "en", demo: () => boolean = () => false) {
  const box = document.createElement("section");
  box.className = "map-news-popup"; box.dataset.testid = "map-news-popup"; box.hidden = true;
  box.setAttribute("role", "dialog"); box.setAttribute("aria-label", "Chi tiết điểm nhiệt / Hotspot details");
  const heading = document.createElement("strong"), close = document.createElement("button"), head = document.createElement("div");
  close.type = "button"; close.className = "chip"; close.textContent = "×"; close.setAttribute("aria-label", "Đóng / Close");
  head.className = "map-news-head"; head.append(heading, close);
  const body = document.createElement("div");
  const status = document.createElement("p"); status.setAttribute("role", "status");
  const retry = document.createElement("button"); retry.type = "button"; retry.className = "chip"; retry.hidden = true;
  box.append(head, status, retry, body); map.append(box);
  let current: SelectedFire | null = null, token = 0, pinned = false, timer = 0;
  let detail: FireDetail | null = null, state: EvidenceState = "loading", lastLang = lang();
  const cache = new Map<string, FireDetail>();
  let previousFocus: HTMLElement | null = null;
  function hide() {
    window.clearTimeout(timer); token++; current = null; pinned = false; box.hidden = true;
    if (box.contains(document.activeElement)) previousFocus?.focus();
  }
  function render() {
    if (!current) return;
    heading.textContent = lang() === "vi" ? "Chi tiết điểm nhiệt" : "Hotspot details";
    status.textContent = state === "loading" ? (lang() === "vi" ? "Đang tải bằng chứng…" : "Loading evidence…") : state === "missing" ? (lang() === "vi" ? "Không tải được hồ sơ chi tiết." : "Detailed record unavailable.") : "";
    retry.hidden = state !== "missing" || !current.id;
    retry.textContent = lang() === "vi" ? "Thử lại" : "Retry";
    renderFireEvidence(body, current as EvidencePoint, detail, lang(), state);
    lastLang = lang(); box.hidden = false;
  }
  async function load() {
    if (!current) return;
    const id = current.id, request = ++token;
    detail = null; state = demo() ? "demo" : id ? "loading" : "missing";
    render();
    if (demo() || !id) return;
    try {
      const result = cache.get(id) ?? await fetchFire(id);
      if (request !== token || current?.id !== id) return;
      detail = result?.id === id ? result : null; state = detail ? "ready" : "missing";
      if (detail) { if (cache.size >= 100) cache.delete(cache.keys().next().value!); cache.set(id, detail); }
    } catch { if (request !== token) return; state = "missing"; }
    render();
  }
  close.onclick = hide; retry.onclick = () => void load();
  box.addEventListener("pointerenter", () => window.clearTimeout(timer));
  box.addEventListener("pointerleave", () => { if (!pinned) timer = window.setTimeout(hide, 400); });
  document.addEventListener("keydown", event => { if (!box.hidden && event.key === "Escape") { event.stopPropagation(); hide(); } });
  map.addEventListener("pointerdown", event => { if (!box.contains(event.target as Node)) hide(); });
  const show: FireHover = (fire, _point, lock = false) => {
    if (pinned && !lock) return;
    if (!fire || (!lock && !fire.verified)) { if (!pinned) { window.clearTimeout(timer); timer = window.setTimeout(hide, 400); } return; }
    window.clearTimeout(timer);
    if (current && current.id === fire.id && current.lat === fire.lat && current.lon === fire.lon) {
      if (lock) { pinned = true; close.focus({preventScroll: true}); }
      return;
    }
    previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    current = fire; pinned = lock; box.scrollTop = 0;
    void load();
    if (lock) close.focus({preventScroll: true});
  };
  return {show, hide, reconcile(fires: MapFire[]) {
    if (current && !fires.some(fire => current?.id ? fire.id === current.id : fire.lat === current?.lat && fire.lon === current?.lon)) hide();
    else if (lastLang !== lang()) render();
  }};
}
