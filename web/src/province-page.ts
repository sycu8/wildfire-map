import { track } from "./tracking.ts";
import { profileHtml } from "./province-profile.ts";
import { callCardHtml } from "./call114.ts";
import { ARTISTIC_STYLE, reliefTiles, satelliteView } from "./config.ts";
import { copy, loadLang, saveLang, type CopyKey, type Lang } from "./i18n.ts";
import type { MapViewState, WildfireMapAdapter } from "./map/adapter.ts";
import { HEAT_LEVELS, heatLevel, plainDay, relativeText, sureLevel, trendOfTimes, type HeatLevel, type SureLevel, type Trend } from "./plain.ts";
import { type Geometry } from "./parse.ts";

const DISCLAIMER = { vi: "Điểm nhiệt không phải đám cháy đã xác nhận", en: "A hotspot is not a confirmed fire" };

type InfoId = "hotspot" | "stats" | "call114";

const INFO: Record<InfoId, { body: CopyKey; label: CopyKey }> = {
  hotspot: { body: "infoHotspot", label: "infoHotspotLabel" },
  stats: { body: "infoStats", label: "infoStatsLabel" },
  call114: { body: "infoCall114", label: "infoCall114Label" },
};

type Hotspot = {
  lat: number;
  lon: number;
  frp: number | null;
  confidence: string;
  satellite: string;
  time: string;
};

type WindowStat = { from: string; to: string; count: number; frpSum: number; frpMax: number | null };

type Notice = {
  titleVi: string;
  titleEn: string;
  bodyVi: string;
  bodyEn: string;
  sourceUrl: string;
  sourceName: string;
  publishedAt: string;
};

export type ProvinceView = {
  slug: string;
  code: string;
  nameVi: string;
  nameEn: string;
  fullNameVi: string;
  fullNameEn: string;
  parentProvince: string | null;
  parentLabelVi: string | null;
  parentLabelEn: string | null;
  noteVi: string | null;
  noteEn: string | null;
  center: [number, number] | null;
  zoom: number | null;
  geometry: Geometry | null;
  days7: WindowStat;
  days30: WindowStat;
  hotspots: Hotspot[];
  notices: Notice[];
  updated: string | null;
};

export function parseProvincePage(body: unknown): ProvinceView | null {
  if (!body || typeof body !== "object") return null;
  const row = body as Record<string, unknown>;
  const slug = String(row.slug ?? "");
  const code = String(row.code ?? "");
  if (!slug || !code) return null;
  const disclaimer = row.disclaimer as { vi?: unknown; en?: unknown } | undefined;
  if (disclaimer?.vi !== "Điểm nhiệt không phải đám cháy đã xác nhận") return null;
  if (disclaimer?.en !== "A hotspot is not a confirmed fire") return null;
  const stats = row.stats as { days_7?: unknown; days_30?: unknown } | undefined;
  const days7 = windowStat(stats?.days_7);
  const days30 = windowStat(stats?.days_30);
  if (!days7 || !days30) return null;
  const front = row.front_matter as { updated?: unknown } | undefined;
  return {
    slug,
    code,
    nameVi: String(row.name_vi ?? slug),
    nameEn: String(row.name_en ?? slug),
    fullNameVi: String(row.full_name_vi ?? row.name_vi ?? slug),
    fullNameEn: String(row.full_name_en ?? row.name_en ?? slug),
    parentProvince: typeof row.parent_province === "string" && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(row.parent_province) ? row.parent_province : null,
    parentLabelVi: typeof row.parent_label_vi === "string" ? row.parent_label_vi : null,
    parentLabelEn: typeof row.parent_label_en === "string" ? row.parent_label_en : null,
    noteVi: typeof row.note_vi === "string" ? row.note_vi : null,
    noteEn: typeof row.note_en === "string" ? row.note_en : null,
    center: pair(row.center),
    zoom: typeof row.zoom === "number" ? row.zoom : null,
    geometry: geometryOf(row.geometry),
    days7,
    days30,
    hotspots: hotspotsOf(row.hotspots),
    notices: noticesOf(row.notices),
    updated: typeof front?.updated === "string" ? front.updated : null,
  };
}

export function startProvince(root: HTMLElement, slug: string): void {
  openProvince(root, slug, false);
}

/** Attach the map, language switch, and ⓘ bubbles to the server-rendered view. */
export function hydrateProvince(root: HTMLElement, slug: string): void {
  openProvince(root, slug, true);
}

function displayName(page: ProvinceView, lang: Lang): string {
  if (page.parentProvince) return lang === "vi" ? page.fullNameVi : page.fullNameEn;
  return lang === "vi" ? page.nameVi : page.nameEn;
}

function openProvince(root: HTMLElement, slug: string, hydrate: boolean): void {
  let lang = loadLang();
  let page: ProvinceView | null = null;
  let infoKey: InfoId | null = null;
  let infoAnchor: HTMLElement | null = null;
  let adapter: WildfireMapAdapter | null = null;
  let mapView: MapViewState | null = null;
  let weather: CurrentWeather | null = null;
  let weatherTimer: number | undefined;

  if (!hydrate || !root.querySelector("[data-province-view]")) root.innerHTML = `
    <a class="skip" href="#province-main" data-i18n="skip"></a>
    <main class="province-shell" id="province-main">
      <header class="topbar">
        <a class="brand" href="/">
          <svg class="logo" viewBox="0 0 32 32" aria-hidden="true">
            <rect width="32" height="32" rx="8" fill="#1c1917"/>
            <circle cx="16" cy="16" r="5" fill="#c2410c"/>
          </svg>
          <div>
            <p class="wordmark">FireTrace</p>
            <p class="subtitle" data-i18n="subtitle"></p>
          </div>
        </a>
        <div class="controls">
          <a class="chip" data-testid="back-map" href="/" data-i18n="backMap"></a>
          <div class="lang" role="group" data-i18n-aria="langLabel">
            <button type="button" class="chip" data-lang="vi" data-testid="lang-vi" data-i18n-aria="langVi">VI</button>
            <button type="button" class="chip" data-lang="en" data-testid="lang-en" data-i18n-aria="langEn">EN</button>
          </div>
        </div>
      </header>
      <p class="disclaimer" data-testid="disclaimer"><span data-province-lang="vi" lang="vi">${DISCLAIMER.vi}</span><span data-province-lang="en" lang="en" hidden>${DISCLAIMER.en}</span> <button type="button" class="info" data-info="hotspot" data-i18n-aria="infoHotspotLabel" aria-expanded="false" aria-haspopup="dialog" data-testid="info-hotspot"><span aria-hidden="true">ⓘ</span></button></p>
      <p class="status" data-testid="status" role="status"></p>
      <article data-testid="province-article" data-province-view hidden>
        <h1 data-testid="province-name"></h1>
        <p class="note" data-testid="province-note" hidden></p>
        <p class="note" data-testid="parent-row" hidden><a class="text-link" data-testid="parent-province"></a></p>
        <div data-testid="profile-overview"></div>
        <section data-testid="province-weather" class="profile-panel" hidden></section>
        <section class="stat-grid" data-testid="stats">
          <h2><span data-i18n="stats7"></span> / <span data-i18n="stats30"></span> <button type="button" class="info" data-info="stats" data-i18n-aria="infoStatsLabel" aria-expanded="false" aria-haspopup="dialog" data-testid="info-stats"><span aria-hidden="true">ⓘ</span></button></h2>
          <div class="stat-card"><p data-i18n="stats7"></p><strong data-testid="stat-7"></strong><span data-testid="stat-7-window"></span></div>
          <div class="stat-card"><p data-i18n="stats30"></p><strong data-testid="stat-30"></strong><span data-testid="stat-30-window"></span></div>
        </section>
        <div class="province-layout">
          <div><div id="province-map" data-testid="province-map"></div><div data-testid="protected-controls"></div></div>
          <div>
            <section data-testid="hotspot-section" hidden>
              <h2 data-i18n="recentHotspots"></h2>
              <p class="empty" data-testid="no-hotspots" hidden></p>
              <ul data-testid="hotspot-list"></ul>
            </section>
            <section data-testid="notice-section" hidden>
              <h2 data-i18n="notices"></h2>
              <p class="empty" data-testid="no-notices" hidden></p>
              <ul data-testid="notice-list"></ul>
            </section>
            <p class="checklist-link"><a data-testid="checklist-link" href="/lam-gi" data-i18n="checklistLink"></a></p>
          </div>
        </div>
        <div data-testid="profile-details"></div>
        ${callCardHtml()}
      </article>
    </main>
    <div class="popover" data-testid="popover" role="dialog" hidden>
      <p data-testid="popover-body"></p>
      <button type="button" class="chip" data-testid="popover-close" data-i18n="close"></button>
    </div>
  `;

  const ui = {
    status: must<HTMLElement>("[data-testid='status']"),
    article: must<HTMLElement>("[data-testid='province-article']"),
    name: must<HTMLElement>("[data-testid='province-name']"),
    note: must<HTMLElement>("[data-testid='province-note']"),
    parentRow: must<HTMLElement>("[data-testid='parent-row']"),
    parentLink: must<HTMLAnchorElement>("[data-testid='parent-province']"),
    stat7: must<HTMLElement>("[data-testid='stat-7']"),
    stat30: must<HTMLElement>("[data-testid='stat-30']"),
    stat7Window: must<HTMLElement>("[data-testid='stat-7-window']"),
    stat30Window: must<HTMLElement>("[data-testid='stat-30-window']"),
    map: must<HTMLElement>("[data-testid='province-map']"),
    noHotspots: must<HTMLElement>("[data-testid='no-hotspots']"),
    hotspots: must<HTMLElement>("[data-testid='hotspot-list']"),
    noNotices: must<HTMLElement>("[data-testid='no-notices']"),
    notices: must<HTMLElement>("[data-testid='notice-list']"),
    popover: must<HTMLElement>("[data-testid='popover']"),
    popoverBody: must<HTMLElement>("[data-testid='popover-body']"),
  };

  root.addEventListener("click", onClick);
  window.addEventListener("pagehide", () => { if(weatherTimer!==undefined) window.clearInterval(weatherTimer); }, {once:true});
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && infoKey) closeInfo();
  });
  document.addEventListener("click", (event) => {
    if (!infoKey) return;
    const target = event.target;
    if (!(target instanceof Node)) return;
    if (ui.popover.contains(target)) return;
    if (target instanceof Element && target.closest("[data-info]")) return;
    closeInfo();
  });

  apply();
  void load();

  function text(key: CopyKey): string {
    return copy[lang][key];
  }

  function apply(): void {
    document.documentElement.lang = lang;
    for (const node of root.querySelectorAll<HTMLElement>("[data-province-lang]")) {
      node.hidden = node.dataset.provinceLang !== lang;
    }
    const name = page ? displayName(page, lang) : slug;
    if (page) {
      document.title = page.parentProvince
        ? `${displayName(page, lang)} — FireTrace`
        : lang === "vi"
          ? `${page.nameVi}: điểm nhiệt vệ tinh`
          : `${page.nameEn}: satellite hotspots`;
    } else if (!hydrate) document.title = "FireTrace";
    for (const node of root.querySelectorAll<HTMLElement>("[data-i18n]")) {
      const key = node.dataset.i18n as CopyKey | undefined;
      if (key && key in copy.vi) node.textContent = text(key);
    }
    for (const node of root.querySelectorAll<HTMLElement>("[data-i18n-aria]")) {
      const key = node.dataset.i18nAria as CopyKey | undefined;
      if (key && key in copy.vi) node.setAttribute("aria-label", text(key));
    }
    for (const button of root.querySelectorAll<HTMLButtonElement>("[data-lang]")) {
      button.setAttribute("aria-pressed", String(button.dataset.lang === lang));
    }
    if (page || !hydrate) ui.name.textContent = name;
    if(page&&!root.querySelector("[data-case-link]")){
      const cases=document.createElement("a");cases.dataset.caseLink="true";cases.href="/vu-viec?province="+page.code;
      cases.textContent=lang==="vi"?"Hồ sơ vụ việc tại địa phương":"Local incident records";
      ui.name.insertAdjacentElement("afterend",cases);
    }
    if (!page) {
      if (hydrate) {
        const overview = root.querySelector<HTMLElement>("[data-testid=profile-overview]");
        const details = root.querySelector<HTMLElement>("[data-testid=profile-details]");
        if (overview) overview.innerHTML = profileHtml(slug,lang);
        if (details) details.innerHTML = profileHtml(slug,lang,"details");
      }
      return;
    }
    const note = lang === "vi" ? page.noteVi : page.noteEn;
    ui.note.hidden = !note;
    ui.note.textContent = note ?? "";
    const parentLabel = lang === "vi" ? page.parentLabelVi : page.parentLabelEn;
    ui.parentRow.hidden = !page.parentProvince;
    if (page.parentProvince) {
      ui.parentLink.href = `/tinh/${page.parentProvince}`;
      ui.parentLink.textContent = parentLabel ?? page.parentProvince;
    } else {
      ui.parentLink.removeAttribute("href");
      ui.parentLink.textContent = "";
    }
    const overview=root.querySelector<HTMLElement>("[data-testid=profile-overview]");
    const details=root.querySelector<HTMLElement>("[data-testid=profile-details]");
    if(overview) overview.innerHTML=profileHtml(page.slug,lang);
    if(details) details.innerHTML=profileHtml(page.slug,lang,"details");
    renderWeather();
    renderProtected();
    if (mapView && adapter) {
      mapView = { ...mapView, lang };
      adapter.setViewState(mapView);
    }
    fillStat(ui.stat7, ui.stat7Window, page.days7, page.hotspots, true);
    fillStat(ui.stat30, ui.stat30Window, page.days30, page.hotspots, false);
    ui.noHotspots.hidden = true;
    ui.hotspots.closest<HTMLElement>("[data-testid=hotspot-section]")!.hidden = page.hotspots.length === 0;
    ui.noHotspots.textContent = text("noHotspots");
    ui.hotspots.replaceChildren(...page.hotspots.map((hotspot) => hotspotItem(hotspot)));
    ui.noNotices.hidden = true;
    ui.notices.closest<HTMLElement>("[data-testid=notice-section]")!.hidden = page.notices.length === 0;
    ui.noNotices.textContent = text("noNotices");
    ui.notices.replaceChildren(
      ...page.notices.map((notice) => {
        const item = document.createElement("li");
        const title = document.createElement("strong");
        title.textContent = lang === "vi" ? notice.titleVi : notice.titleEn;
        const body = document.createElement("p");
        body.textContent = lang === "vi" ? notice.bodyVi : notice.bodyEn;
        const source = document.createElement("a");
        source.href = notice.sourceUrl;
        source.textContent = notice.sourceName;
        item.append(title, body, source);
        return item;
      }),
    );
    syncInfo();
  }

  function fillStat(
    countNode: HTMLElement,
    windowNode: HTMLElement,
    stat: WindowStat,
    hotspots: Hotspot[],
    withTrend: boolean,
  ): void {
    countNode.textContent = String(stat.count);
    windowNode.textContent = `${plainDay(stat.from, lang)} – ${plainDay(stat.to, lang)}`;
    const extraId = countNode.dataset.testid === "stat-7" ? "stat-7-extra" : "stat-30-extra";
    const extra = ensureExtra(countNode, extraId);
    extra.replaceChildren();
    const level = heatLevel(stat.frpMax);
    if (level) {
      const peak = document.createElement("span");
      peak.textContent = text("levelPeak");
      extra.append(peak, levelChip(level));
    }
    if (!withTrend || hotspots.length !== stat.count || stat.count < 2) return;
    const trend = trendOfTimes(hotspots.map((item) => item.time));
    if (trend) extra.append(trendIcon(trend));
  }

  function hotspotItem(hotspot: Hotspot): HTMLLIElement {
    const item = document.createElement("li");
    const main = document.createElement("div");
    main.className = "hotspot-main";
    const full = formatStamp(hotspot.time, lang);
    const when = document.createElement("span");
    when.className = "when";
    when.title = full;
    when.dataset.short = relativeText(hotspot.time, lang) ?? full;
    when.dataset.fullText = full;
    when.textContent = when.dataset.short;
    when.addEventListener("click", () => {
      const open = when.dataset.full === "1";
      when.dataset.full = open ? "0" : "1";
      when.textContent = open ? when.dataset.short ?? full : full;
    });
    main.append(when);
    const level = heatLevel(hotspot.frp);
    if (level) main.append(levelChip(level));
    const sure = sureLevel(hotspot.confidence);
    if (sure) {
      const word = document.createElement("span");
      word.className = "sure";
      word.textContent = text(sureKey(sure));
      main.append(word);
    }
    item.append(main);
    return item;
  }

  function ensureExtra(countNode: HTMLElement, testId: string): HTMLElement {
    const parent = countNode.parentElement;
    if (!parent) return countNode;
    const found = parent.querySelector<HTMLElement>(`[data-testid='${testId}']`);
    if (found) return found;
    const extra = document.createElement("p");
    extra.className = "stat-extra";
    extra.dataset.testid = testId;
    countNode.after(extra);
    return extra;
  }

  function levelKey(level: HeatLevel): CopyKey {
    if (level === "low") return "levelLow";
    if (level === "medium") return "levelMid";
    return "levelHigh";
  }

  function sureKey(level: SureLevel): CopyKey {
    if (level === "low") return "sureLow";
    if (level === "fair") return "sureFair";
    return "sureHigh";
  }

  function levelChip(level: HeatLevel): HTMLSpanElement {
    const chip = document.createElement("span");
    chip.className = `level-chip level-${level}`;
    const dot = document.createElement("span");
    dot.className = "swatch";
    dot.style.background = HEAT_LEVELS[level].color;
    const label = document.createElement("span");
    label.textContent = text(levelKey(level));
    chip.append(dot, label);
    return chip;
  }

  function trendIcon(trend: Trend): HTMLSpanElement {
    const span = document.createElement("span");
    span.className = `trend trend-${trend}`;
    const label = text(trend === "up" ? "trendUp" : trend === "down" ? "trendDown" : "trendFlat");
    span.title = label;
    span.setAttribute("aria-label", label);
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 20 20");
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("fill", "currentColor");
    path.setAttribute(
      "d",
      trend === "up" ? "M10 3l6 7h-4v7H8v-7H4z" : trend === "down" ? "M10 17l-6-7h4V3h4v7h4z" : "M3 9h14v2H3z",
    );
    svg.append(path);
    span.append(svg);
    return span;
  }

  async function load(): Promise<void> {
    if (!hydrate) ui.status.textContent = text("loading");
    try {
      const initial = document.getElementById("province-data")?.textContent;
      let parsed = initial ? parseProvincePage(JSON.parse(initial)) : null;
      if (!parsed || parsed.slug !== slug) {
        const response = await fetch(`/api/tinh/${slug}`);
        if (!response.ok) throw new Error(String(response.status));
        parsed = parseProvincePage(await response.json());
      }
      if (!parsed) throw new Error("shape");
      page = parsed;
      ui.status.textContent = "";
      ui.article.hidden = false;
      apply();
      track({ event: "province_view", province_code: page.code, view_source: "page" });
      // The map is below the provincial summary and weather. Start its
      // renderer as the user approaches it, or immediately on older browsers.
      if ("IntersectionObserver" in window) {
        const observer = new IntersectionObserver(entries => {
          if (!entries.some(entry => entry.isIntersecting)) return;
          observer.disconnect();
          void mountMap();
        }, { rootMargin: "320px 0px" });
        observer.observe(ui.map);
      } else void mountMap();
      void refreshWeather();
      weatherTimer=window.setInterval(()=>void refreshWeather(), 30*60*1000);
    } catch {
      if (hydrate) return;
      page = null;
      ui.article.hidden = true;
      ui.status.textContent = text("pageMissing");
    }
  }

  async function mountMap(): Promise<void> {
    if (!page) return;
    const module = await import("./map/maplibre-deck-adapter.ts");
    const satellite = satelliteView();
    const relief = reliefTiles();
    adapter = module.createMapAdapter({
      streetDefault: true,
      provincePage: true,
      satelliteTiles: satellite.tiles,
      satelliteAttribution: satellite.attribution,
      satelliteMaxZoom: satellite.maxZoom,
      artisticStyle: ARTISTIC_STYLE,
      terrainTiles: relief?.tiles ?? null,
      terrainMaxZoom: relief?.maxZoom ?? 6,
    });
    adapter.mount(ui.map);
    const view: MapViewState = {
      mode: "artistic",
      flat: true,
      selected: page.code,
      fires: page.hotspots.map((hotspot) => ({
        lon: hotspot.lon,
        lat: hotspot.lat,
        frp: hotspot.frp,
        provinceCode: page?.code ?? "",
      })),
      heat: null,
      provinces: {
        type: "FeatureCollection",
        features: page.geometry
          ? [
              {
                type: "Feature",
                id: page.code,
                properties: { code: page.code, name_vi: page.nameVi, name_en: page.nameEn },
                geometry: page.geometry,
              },
            ]
          : [],
      },
      labels: [],
      layers: {
        imagery: true,
        burn: true,
        progression: true,
        front: true,
        contours: true,
        labels: true,
        hotspots: true,
        provinces: true,
        protectedAreas: true,
      },
      lang,
      playhead: 1,
      scar: null,
      forecast: null,
      risk: null,
    };
    mapView=view;
    adapter.setViewState(view);
    renderProtected();
    if (page.center && page.zoom != null) adapter.flyTo({ center: page.center, zoom: page.zoom });
  }

  function renderProtected():void {
    const node=root.querySelector<HTMLElement>("[data-testid=protected-controls]");
    if(!node || !page) return;
    node.hidden = !mapView;
    if (!mapView) return;
    const vi=lang==="vi",active=mapView?.layers.protectedAreas!==false;
    node.innerHTML='<button type="button" class="chip" data-testid="toggle-protected" aria-pressed="'+active+'">'+(vi?"Khu vực bảo tồn":"Protected areas")+'</button>'+
      '<div class="profile-legend" '+(active?"":"hidden")+'><span><i style="background:#15803d"></i>'+(vi?"Vườn quốc gia":"National park")+'</span><span><i style="background:#0d9488"></i>'+(vi?"Khu bảo tồn":"Nature reserve")+'</span><span><i style="background:#2563eb"></i>'+(vi?"Khu bảo vệ / rừng phòng hộ (nếu có nhãn)":"Protected areas / forests (where tagged)")+'</span></div><small>'+(vi?"Ranh giới tham khảo từ OpenStreetMap; có thể chưa đầy đủ.":"Indicative OpenStreetMap boundaries; coverage may be incomplete.")+'</small>';
  }
  async function refreshWeather():Promise<void>{
    try {
      const response=await fetch("/api/tinh/"+slug+"/weather");
      if(!response.ok) throw new Error("weather");
      weather=parseCurrentWeather(await response.json());
    } catch {weather=null;}
    renderWeather();
  }
  function renderWeather():void{
    const node=root.querySelector<HTMLElement>("[data-testid=province-weather]");
    if(!node) return;
    node.hidden=!weather;
    if(!weather){node.replaceChildren();return;}
    const vi=lang==="vi",locale=vi?"vi-VN":"en-US",fmt=(n:number)=>n.toLocaleString(locale,{maximumFractionDigits:1});
    const directions=vi?["B","ĐB","Đ","ĐN","N","TN","T","TB"]:["N","NE","E","SE","S","SW","W","NW"];
    const time=new Date(weather.time).toLocaleString(locale,{timeZone:"Asia/Ho_Chi_Minh",hour:"2-digit",minute:"2-digit",day:"2-digit",month:"2-digit"});
    node.innerHTML='<h2>'+(vi?"Thời tiết hiện tại":"Current weather")+'</h2><div class="profile-weather-grid">'+[
      [fmt(weather.temperature)+" °C",vi?"Nhiệt độ":"Temperature"],[fmt(weather.humidity)+"%",vi?"Độ ẩm":"Humidity"],[fmt(weather.wind)+" km/h",vi?"Tốc độ gió":"Wind speed"],[directions[Math.round(weather.direction/45)%8],vi?"Hướng gió":"Wind direction"]
    ].map(([value,label])=>'<div><strong>'+value+'</strong><span>'+label+'</span></div>').join("")+'</div><small>'+(vi?"Ước tính tại một điểm đại diện của tỉnh · ":"Model estimate at a representative point · ")+time+' UTC+7 · '+(vi?"Làm mới mỗi 30 phút":"Refreshes every 30 minutes")+' · <a href="https://open-meteo.com/">Open-Meteo</a> (CC BY 4.0)</small>';
  }

  function onClick(event: Event): void {
    const target = event.target;
    if (!(target instanceof Element)) return;
    if(target.closest("[data-testid=toggle-protected]") && mapView && adapter){
      mapView={...mapView,layers:{...mapView.layers,protectedAreas:!mapView.layers.protectedAreas}};
      adapter.setViewState(mapView);renderProtected();return;
    }
    const langButton = target.closest<HTMLButtonElement>("[data-lang]");
    if (langButton?.dataset.lang === "vi" || langButton?.dataset.lang === "en") {
      lang = langButton.dataset.lang;
      saveLang(lang);
      apply();
      return;
    }
    const info = target.closest<HTMLButtonElement>("[data-info]");
    if (info?.dataset.info && info.dataset.info in INFO) {
      const id = info.dataset.info as InfoId;
      if (infoKey === id && infoAnchor === info) closeInfo();
      else openInfo(id, info);
      return;
    }
    if (target.closest("[data-testid='popover-close']")) closeInfo();
  }

  function openInfo(id: InfoId, anchor: HTMLElement): void {
    infoKey = id;
    infoAnchor = anchor;
    syncInfo();
  }

  function closeInfo(): void {
    infoKey = null;
    infoAnchor = null;
    ui.popover.hidden = true;
    for (const button of root.querySelectorAll<HTMLButtonElement>("[data-info]")) {
      button.setAttribute("aria-expanded", "false");
    }
  }

  function syncInfo(): void {
    for (const button of root.querySelectorAll<HTMLButtonElement>("[data-info]")) {
      button.setAttribute("aria-expanded", String(infoKey !== null && button === infoAnchor));
    }
    if (!infoKey) {
      ui.popover.hidden = true;
      return;
    }
    ui.popoverBody.textContent = text(INFO[infoKey].body);
    ui.popover.setAttribute("aria-label", text(INFO[infoKey].label));
    ui.popover.hidden = false;
    const rect = infoAnchor?.getBoundingClientRect();
    if (!rect) return;
    ui.popover.style.top = `${Math.min(rect.bottom + 8, window.innerHeight - 160)}px`;
    ui.popover.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - 300))}px`;
  }

  function must<T extends Element>(selector: string): T {
    const node = root.querySelector<T>(selector);
    if (!node) throw new Error(`missing ${selector}`);
    return node;
  }
}

function windowStat(value: unknown): WindowStat | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  if (typeof row.from !== "string" || typeof row.to !== "string") return null;
  return {
    from: row.from,
    to: row.to,
    count: Number(row.count) || 0,
    frpSum: Number(row.frp_sum) || 0,
    frpMax: row.frp_max == null ? null : Number(row.frp_max),
  };
}

function pair(value: unknown): [number, number] | null {
  if (!Array.isArray(value) || value.length < 2) return null;
  const lon = Number(value[0]);
  const lat = Number(value[1]);
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) return null;
  return [lon, lat];
}

function geometryOf(value: unknown): Geometry | null {
  if (!value || typeof value !== "object") return null;
  const row = value as { type?: unknown };
  if (typeof row.type !== "string") return null;
  return value as Geometry;
}

function hotspotsOf(value: unknown): Hotspot[] {
  if (!Array.isArray(value)) return [];
  const hotspots: Hotspot[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const lat = Number(row.lat);
    const lon = Number(row.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    hotspots.push({
      lat,
      lon,
      frp: row.frp == null ? null : Number(row.frp),
      confidence: String(row.confidence ?? ""),
      satellite: String(row.satellite ?? ""),
      time: String(row.acq_datetime_utc ?? ""),
    });
  }
  return hotspots;
}

function noticesOf(value: unknown): Notice[] {
  if (!Array.isArray(value)) return [];
  const notices: Notice[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    if (typeof row.source_url !== "string" || typeof row.title_vi !== "string" || typeof row.title_en !== "string") continue;
    notices.push({
      titleVi: row.title_vi,
      titleEn: row.title_en,
      bodyVi: String(row.body_vi ?? ""),
      bodyEn: String(row.body_en ?? ""),
      sourceUrl: row.source_url,
      sourceName: String(row.source_name ?? ""),
      publishedAt: String(row.published_at ?? ""),
    });
  }
  return notices;
}

function formatStamp(iso: string, lang: Lang): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return `${new Intl.DateTimeFormat(lang === "vi" ? "vi-VN" : "en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Ho_Chi_Minh",
  }).format(date)} ${copy[lang].utc}`;
}

export type CurrentWeather = {time:string;temperature:number;humidity:number;wind:number;direction:number};
export function parseCurrentWeather(value:unknown):CurrentWeather|null {
  if(!value||typeof value!=="object")return null;
  const row=value as Record<string,unknown>;
  if(typeof row.time!=="string"||!Number.isFinite(Date.parse(row.time)))return null;
  const {temperature,humidity,wind,direction}=row;
  if(typeof temperature!=="number"||typeof humidity!=="number"||typeof wind!=="number"||typeof direction!=="number"||![temperature,humidity,wind,direction].every(Number.isFinite)||humidity<0||humidity>100||wind<0||direction<0||direction>360)return null;
  return {time:row.time,temperature,humidity,wind,direction};
}
