import { loadBundle, type Bundle } from "./api.ts";
import { ARTISTIC_ATTRIBUTION, TERRAIN_ATTRIBUTION } from "./attribution.ts";
import { ARTISTIC_STYLE, FIRE_COLUMN_CAP, isAwsTerrain, isDemoMode, reliefTiles, satelliteView, showsCopernicusDem } from "./config.ts";
import {
  FWI_LEVELS,
  FWI_LEVEL_COLOR,
  FWI_LEVEL_KEY,
  forecastCreditKey,
  parseFwi,
  type FwiPayload,
} from "./forecast.ts";
import { copy, formatSource, loadLang, saveLang, sourceShown, type CopyKey, type Lang } from "./i18n.ts";
import type { MapViewState, WildfireMapAdapter } from "./map/adapter.ts";
import {
  centroid,
  filterByCursor,
  isIsland,
  plainConfidence,
  plainSatellite,
  rangeMillis,
  splitProvinces,
  type FirePoint,
  type Preset,
  type ProvinceFeature,
} from "./parse.ts";

const TOUR_KEY = "firetrace-tour";

const INFO = {
  frp: { body: "infoFrp", label: "infoFrpLabel" },
  detection: { body: "infoDetection", label: "infoDetectionLabel" },
  window: { body: "infoWindow", label: "infoWindowLabel" },
  mode: { body: "infoMode", label: "infoModeLabel" },
  islands: { body: "infoIslands", label: "infoIslandsLabel" },
  fresh: { body: "infoFresh", label: "infoFreshLabel" },
  confidence: { body: "infoConfidence", label: "infoConfidenceLabel" },
  timeline: { body: "infoTimeline", label: "infoTimelineLabel" },
  fwi: { body: "infoFwi", label: "infoFwiLabel" },
} as const;

type InfoId = keyof typeof INFO;

const TOUR_STEPS: { target: string; title: CopyKey; body: CopyKey }[] = [
  { target: "[data-tour='mode']", title: "tourModeTitle", body: "tourModeBody" },
  { target: "[data-tour='relief']", title: "tourReliefTitle", body: "tourReliefBody" },
  { target: "[data-tour='window']", title: "tourWindowTitle", body: "tourWindowBody" },
  { target: "[data-tour='timeline']", title: "tourTimelineTitle", body: "tourTimelineBody" },
  { target: "[data-tour='lang']", title: "tourLangTitle", body: "tourLangBody" },
  { target: "[data-tour='list']", title: "tourListTitle", body: "tourListBody" },
  { target: "[data-tour='info']", title: "tourInfoTitle", body: "tourInfoBody" },
  { target: "[data-tour='forecast']", title: "tourForecastTitle", body: "tourForecastBody" },
];

function infoButton(id: InfoId, testId: boolean): string {
  const spec = INFO[id];
  const test = testId ? ` data-testid="info-${id}"` : "";
  const tour = id === "detection" ? ` data-tour="info"` : "";
  return `<button type="button" class="info" data-info="${id}" data-i18n-aria="${spec.label}" aria-expanded="false" aria-haspopup="dialog"${test}${tour}><span aria-hidden="true">ⓘ</span></button>`;
}

export function start(root: HTMLElement): void {
  let lang = loadLang();
  let mode: "satellite" | "artistic" = "satellite";
  let preset: Preset = "7d";
  let cursor = 1;
  let flat = reliefTiles() == null;
  let selected: string | null = null;
  let collapsed = false;
  let bundle: Bundle | null = null;
  let request = 0;
  let adapter: WildfireMapAdapter | null = null;
  let queuedFly: { center: [number, number]; zoom: number } | null = null;
  let moveFocus = false;
  let creditOpen = false;
  let infoKey: InfoId | null = null;
  let infoAnchor: HTMLElement | null = null;
  let tourOpen = false;
  let tourStep = 0;
  let tourBooted = false;
  let forecastOn = false;
  let forecastDay: string | null = null;
  let forecast: FwiPayload | null = null;
  let forecastPhase: "loading" | "missing" | "error" | "ready" = "loading";
  let forecastRequest = 0;

  root.innerHTML = `
    <a class="skip" data-testid="skip" href="#map" data-i18n="skip"></a>
    <main class="shell">
      <header class="topbar">
        <div class="brand">
          <svg class="logo" viewBox="0 0 32 32" aria-hidden="true">
            <rect width="32" height="32" rx="8" fill="#1c1917"/>
            <circle cx="16" cy="16" r="5" fill="#c2410c"/>
          </svg>
          <div>
            <h1>FireTrace</h1>
            <p class="subtitle" data-i18n="subtitle"></p>
          </div>
        </div>
        <div class="controls">
          <div class="group" role="group" data-tour="mode" data-i18n-aria="modeLabel">
            <button type="button" class="chip" data-mode="satellite" data-testid="mode-satellite" data-i18n="satellite"></button>
            <button type="button" class="chip" data-mode="artistic" data-testid="mode-artistic" data-i18n="artistic"></button>
            ${infoButton("mode", true)}
          </div>
          <div class="group" role="group" data-tour="relief" data-i18n-aria="reliefLabel">
            <button type="button" class="chip" data-testid="flat" data-i18n="relief"></button>
          </div>
          <div class="group" role="group" data-tour="window" data-i18n-aria="windowLabel">
            <button type="button" class="chip" data-preset="24h" data-i18n="h24"></button>
            <button type="button" class="chip" data-preset="7d" data-i18n="d7"></button>
            <button type="button" class="chip" data-preset="30d" data-i18n="d30"></button>
            <button type="button" class="chip" data-preset="1y" data-i18n="y1"></button>
            ${infoButton("window", true)}
          </div>
          <div class="lang" role="group" data-tour="lang" data-i18n-aria="langLabel">
            <button type="button" class="chip" data-lang="vi" data-testid="lang-vi" data-i18n-aria="langVi">VI</button>
            <button type="button" class="chip" data-lang="en" data-testid="lang-en" data-i18n-aria="langEn">EN</button>
          </div>
          <button type="button" class="chip help" data-testid="help" data-i18n-aria="helpLabel">?</button>
          <p class="demo-banner" data-testid="demo-banner" hidden>
            <span class="demo-long" data-i18n="demoLong"></span>
            <span class="demo-short" data-i18n="demoShort"></span>
          </p>
        </div>
      </header>
      <div class="firms-row">
        <p class="firms" data-testid="firms" data-i18n="firms"></p>
        ${infoButton("detection", true)}
        ${infoButton("confidence", true)}
      </div>
      <div class="stage">
        <div id="map" tabindex="-1"></div>
        <div class="map-credit" data-testid="credit">
          <button type="button" class="credit-toggle" data-testid="credit-toggle" data-i18n-aria="creditLabel" aria-expanded="false">©</button>
          <p class="credit-body" data-testid="credit-body" hidden></p>
        </div>
        <aside class="panel" data-testid="sheet">
          <button type="button" class="sheet-toggle" data-testid="sheet-toggle"></button>
          <div class="panel-body">
            <div class="summary">
              <p class="fresh">
                <span data-i18n="updated"></span>
                ${infoButton("fresh", true)}
                <time data-testid="updated"></time>
              </p>
              <p class="totals">
                <span data-i18n="total"></span> <strong data-testid="total"></strong>
                <span data-testid="total-heat" hidden> · <span data-i18n="heat"></span> <strong data-testid="total-frp"></strong></span>
              </p>
            </div>
            <p class="notice" data-testid="truncation" hidden></p>
            <p class="status" data-testid="status" role="status"></p>
            <p class="empty" data-testid="empty" hidden></p>
            <section class="detail" data-testid="detail" hidden>
              <div class="detail-head">
                <h2 id="detail-title" tabindex="-1"></h2>
                ${infoButton("confidence", false)}
                <button type="button" class="chip" data-testid="detail-close" data-i18n="close"></button>
              </div>
              <p data-testid="detail-metrics"></p>
              <ul data-testid="detail-fires"></ul>
            </section>
            <div class="slider" data-tour="timeline">
              <div class="slider-label" id="cursor-name">
                <span data-i18n="until"></span>
                ${infoButton("timeline", true)}
              </div>
              <input id="cursor" data-testid="cursor" type="range" min="0" max="100" value="100" aria-labelledby="cursor-name" />
              <span data-testid="cursor-label"></span>
              <p class="notice" data-testid="cursor-note" hidden></p>
            </div>
            <div class="legend">
              <span class="swatch pulse" data-testid="glow"></span>
              <span data-i18n="heat"></span>
              ${infoButton("frp", true)}
            </div>
            <section class="forecast" data-testid="forecast" data-tour="forecast">
              <h2>
                <span data-i18n="forecastTitle"></span>
                ${infoButton("fwi", true)}
              </h2>
              <p class="notice" data-testid="forecast-disclaimer" data-i18n="forecastDisclaimer"></p>
              <div class="forecast-actions">
                <button type="button" class="chip" data-testid="forecast-toggle"></button>
              </div>
              <div class="forecast-days" data-testid="forecast-days"></div>
              <ul class="fwi-legend" data-testid="fwi-legend"></ul>
              <p class="status" data-testid="forecast-status"></p>
              <p class="forecast-credit" data-testid="forecast-credit" hidden></p>
            </section>
            <h2 class="list-title" data-tour="list" data-i18n="list"></h2>
            <div data-testid="province-list"></div>
            <section class="island-pair" data-testid="island-pair">
              <h2><span data-i18n="islands"></span>${infoButton("islands", true)}</h2>
              <div data-testid="island-buttons"></div>
            </section>
            <details class="sources">
              <summary data-i18n="sources"></summary>
              <ul data-testid="sources"></ul>
            </details>
          </div>
        </aside>
      </div>
    </main>
    <div class="popover" id="popover" data-testid="popover" role="dialog" hidden>
      <p data-testid="popover-body"></p>
      <button type="button" class="chip" data-testid="popover-close" data-i18n="close"></button>
    </div>
    <div class="tour" id="tour" data-testid="tour" role="dialog" aria-modal="true" aria-labelledby="tour-title" hidden>
      <p class="tour-step" data-testid="tour-step"></p>
      <h2 id="tour-title" data-testid="tour-title"></h2>
      <p data-testid="tour-body"></p>
      <div class="tour-actions">
        <button type="button" class="chip" data-testid="tour-back" data-i18n="tourBack"></button>
        <button type="button" class="chip" data-testid="tour-skip" data-i18n="tourSkip"></button>
        <button type="button" class="chip" data-testid="tour-next"></button>
      </div>
    </div>
    <div class="tour-ring" data-testid="tour-ring" hidden></div>
  `;

  const ui = {
    banner: must<HTMLElement>("[data-testid='demo-banner']"),
    status: must<HTMLElement>("[data-testid='status']"),
    empty: must<HTMLElement>("[data-testid='empty']"),
    notice: must<HTMLElement>("[data-testid='truncation']"),
    updated: must<HTMLTimeElement>("[data-testid='updated']"),
    total: must<HTMLElement>("[data-testid='total']"),
    totalHeat: must<HTMLElement>("[data-testid='total-heat']"),
    totalFrp: must<HTMLElement>("[data-testid='total-frp']"),
    detail: must<HTMLElement>("[data-testid='detail']"),
    detailTitle: must<HTMLElement>("#detail-title"),
    detailMetrics: must<HTMLElement>("[data-testid='detail-metrics']"),
    detailFires: must<HTMLElement>("[data-testid='detail-fires']"),
    list: must<HTMLElement>("[data-testid='province-list']"),
    islands: must<HTMLElement>("[data-testid='island-buttons']"),
    sources: must<HTMLElement>("[data-testid='sources']"),
    creditBody: must<HTMLElement>("[data-testid='credit-body']"),
    creditToggle: must<HTMLButtonElement>("[data-testid='credit-toggle']"),
    sheet: must<HTMLElement>("[data-testid='sheet']"),
    sheetToggle: must<HTMLButtonElement>("[data-testid='sheet-toggle']"),
    cursor: must<HTMLInputElement>("[data-testid='cursor']"),
    cursorLabel: must<HTMLElement>("[data-testid='cursor-label']"),
    cursorNote: must<HTMLElement>("[data-testid='cursor-note']"),
    map: must<HTMLElement>("#map"),
    popover: must<HTMLElement>("[data-testid='popover']"),
    popoverBody: must<HTMLElement>("[data-testid='popover-body']"),
    popoverClose: must<HTMLButtonElement>("[data-testid='popover-close']"),
    tour: must<HTMLElement>("[data-testid='tour']"),
    tourStep: must<HTMLElement>("[data-testid='tour-step']"),
    tourTitle: must<HTMLElement>("[data-testid='tour-title']"),
    tourBody: must<HTMLElement>("[data-testid='tour-body']"),
    tourBack: must<HTMLButtonElement>("[data-testid='tour-back']"),
    tourNext: must<HTMLButtonElement>("[data-testid='tour-next']"),
    tourRing: must<HTMLElement>("[data-testid='tour-ring']"),
    forecastToggle: must<HTMLButtonElement>("[data-testid='forecast-toggle']"),
    forecastDays: must<HTMLElement>("[data-testid='forecast-days']"),
    forecastLegend: must<HTMLElement>("[data-testid='fwi-legend']"),
    forecastStatus: must<HTMLElement>("[data-testid='forecast-status']"),
    forecastCredit: must<HTMLElement>("[data-testid='forecast-credit']"),
  };

  applyStatic();
  root.addEventListener("click", onClick);
  ui.cursor.addEventListener("input", () => {
    if (bundle?.truncated) {
      cursor = 1;
      ui.cursor.value = "100";
      return;
    }
    cursor = Number(ui.cursor.value) / 100;
    render();
    pushMap();
  });
  ui.sheetToggle.addEventListener("click", () => {
    collapsed = !collapsed;
    ui.sheet.classList.toggle("collapsed", collapsed);
    adapter?.resize();
    render();
  });
  document.addEventListener("keydown", onKeydown);
  document.addEventListener("click", onDocumentClick);
  window.addEventListener("resize", () => {
    if (tourOpen) placeTour(false);
    if (infoKey) placePopover();
  });
  document.addEventListener(
    "scroll",
    (event) => {
      const target = event.target;
      if (target instanceof Element && target.closest(".maplibregl-map")) return;
      if (tourOpen) placeTour(false);
      if (infoKey) placePopover();
    },
    true,
  );

  requestAnimationFrame(() => {
    bootTour();
    void (async () => {
      const module = await import("./map/maplibre-deck-adapter.ts");
      const satellite = satelliteView();
      const relief = reliefTiles();
      adapter = module.createMapAdapter({
        satelliteTiles: satellite.tiles,
        satelliteAttribution: satellite.attribution,
        satelliteMaxZoom: satellite.maxZoom,
        artisticStyle: ARTISTIC_STYLE,
        terrainTiles: relief?.tiles ?? null,
        terrainMaxZoom: relief?.maxZoom ?? 6,
      });
      adapter.mount(ui.map);
      adapter.onSelectProvince((code) => {
        selected = code;
        moveFocus = true;
        const province = selectedProvince();
        if (province) fly(province);
        render();
        pushMap();
      });
      if (queuedFly) adapter.flyTo(queuedFly);
      queuedFly = null;
      pushMap();
    })();
  });

  void reload();
  void loadForecast();

  function text(key: CopyKey): string {
    return copy[lang][key];
  }

  function applyStatic(): void {
    document.documentElement.lang = lang;
    document.title = text("pageTitle");
    document.querySelector("meta[name='description']")?.setAttribute("content", text("pageDescription"));
    for (const node of root.querySelectorAll<HTMLElement>("[data-i18n]")) {
      const key = node.dataset.i18n as CopyKey | undefined;
      if (key && key in copy.vi) node.textContent = text(key);
    }
    for (const node of root.querySelectorAll<HTMLElement>("[data-i18n-aria]")) {
      const key = node.dataset.i18nAria as CopyKey | undefined;
      if (key && key in copy.vi) node.setAttribute("aria-label", text(key));
    }
    const mapLabel = text("mapLabel");
    ui.map.setAttribute("aria-label", mapLabel);
    for (const canvas of ui.map.querySelectorAll("canvas")) canvas.setAttribute("aria-label", mapLabel);
    ui.sheet.setAttribute("aria-label", text("panelLabel"));
  }

  async function reload(): Promise<void> {
    const token = ++request;
    ui.status.dataset.state = "loading";
    ui.status.textContent = text("loading");
    try {
      const next = await loadBundle(preset, isDemoMode());
      if (token !== request) return;
      bundle = next;
      ui.banner.hidden = !next.demo;
      ui.status.dataset.state = "";
      ui.status.textContent = "";
      if (next.truncated) {
        cursor = 1;
        ui.cursor.value = "100";
      }
    } catch {
      if (token !== request) return;
      bundle = null;
      ui.banner.hidden = true;
      ui.status.dataset.state = "error";
      ui.status.textContent = text("error");
    }
    render();
    pushMap();
  }

  async function loadForecast(): Promise<void> {
    const token = ++forecastRequest;
    forecastPhase = "loading";
    try {
      const response = await fetch("/api/fwi");
      const parsed = parseFwi(await response.json());
      if (token !== forecastRequest) return;
      if (parsed && (response.ok || response.status === 503)) {
        forecast = parsed;
        forecastPhase = parsed.status === "ok" ? "ready" : "missing";
      } else {
        forecast = null;
        forecastPhase = "error";
      }
    } catch {
      if (token !== forecastRequest) return;
      forecast = null;
      forecastPhase = "error";
    }
    if (!forecastDay) forecastDay = forecast?.days.find((day) => day.available)?.day ?? forecast?.days[0]?.day ?? null;
    render();
    pushMap();
  }

  function cursorRange(): { fromMs: number; toMs: number } {
    const range = rangeMillis(preset);
    const latest = Date.parse(bundle?.meta.latestDetection ?? "");
    const toMs = Number.isFinite(latest) ? Math.min(range.toMs, latest) : range.toMs;
    return { fromMs: range.fromMs, toMs: Math.max(range.fromMs, toMs) };
  }

  function visibleFires(): FirePoint[] {
    if (!bundle) return [];
    const range = cursorRange();
    return filterByCursor(bundle.fires, range.fromMs, range.toMs, cursor);
  }

  function sumFrp(values: (number | null)[]): number | null {
    const known = values.filter((value): value is number => value != null);
    if (!known.length) return null;
    return known.reduce((sum, value) => sum + value, 0);
  }

  function creditLine(): string {
    if (mode !== "satellite") return ARTISTIC_ATTRIBUTION;
    const view = satelliteView();
    if (view.kind !== "gibs") return view.attribution;
    return `${text("gibsLead")} ${view.attribution}`;
  }

  function mapCredit(): string {
    const base = creditLine();
    if (mode === "satellite" && !flat && isAwsTerrain(reliefTiles())) {
      return `${base} ${text("terrainLead")} ${TERRAIN_ATTRIBUTION}`;
    }
    return base;
  }

  function reliefLine(): string | null {
    const relief = reliefTiles();
    if (!relief) return text("reliefOff");
    if (relief.synthetic) return text("reliefDemo");
    if (flat) return text("terrainFlat");
    if (mode !== "satellite") return null;
    if (isAwsTerrain(relief)) return `${text("terrainLead")} ${TERRAIN_ATTRIBUTION}`;
    return text("reliefLive");
  }

  function metrics(code: string, fires: FirePoint[]): { count: number; frp: number | null } {
    if (bundle && !bundle.demo && (bundle.truncated || cursor >= 0.999)) {
      const row = bundle.stats.provinces.find((item) => item.code === code);
      if (row) {
        if (row.frp != null) return { count: row.count, frp: row.frp };
        const rows = fires.filter((fire) => fire.provinceCode === code);
        return { count: row.count, frp: sumFrp(rows.map((fire) => fire.frp)) };
      }
    }
    const rows = fires.filter((fire) => fire.provinceCode === code);
    return { count: rows.length, frp: sumFrp(rows.map((fire) => fire.frp)) };
  }

  function selectedProvince(): ProvinceFeature | null {
    if (!selected) return null;
    const { main, islands } = splitProvinces(bundle?.provinces ?? []);
    return [...main, ...islands].find((item) => item.code === selected) ?? null;
  }

  function render(): void {
    const focusedCode =
      document.activeElement instanceof HTMLElement ? (document.activeElement.dataset.code ?? null) : null;
    const fires = visibleFires();
    const { main, islands } = splitProvinces(bundle?.provinces ?? []);
    const ranked = [...main].sort((a, b) => metrics(b.code, fires).count - metrics(a.code, fires).count);
    const counts = [...ranked, ...islands].map((item) => metrics(item.code, fires).count);
    const max = Math.max(1, ...counts);
    const wholeWindow = Boolean(bundle && !bundle.demo && (bundle.truncated || cursor >= 0.999));
    const totalCount = wholeWindow && bundle ? bundle.stats.totalCount : fires.length;
    const totalFrp =
      wholeWindow && bundle && bundle.stats.totalFrp != null
        ? bundle.stats.totalFrp
        : sumFrp(fires.map((fire) => fire.frp));
    const shownCount = bundle?.fires.length ?? 0;
    const fullCount = bundle?.total ?? shownCount;
    const drawingHeat = Boolean(bundle?.truncated && bundle.heat?.length);
    const drawingColumns = Boolean(
      drawingHeat &&
        bundle &&
        bundle.heat &&
        bundle.heat.length <= FIRE_COLUMN_CAP &&
        !flat &&
        mode === "satellite" &&
        reliefTiles(),
    );

    applyStatic();
    for (const button of root.querySelectorAll<HTMLButtonElement>("[data-mode]")) {
      button.setAttribute("aria-pressed", String(button.dataset.mode === mode));
    }
    for (const button of root.querySelectorAll<HTMLButtonElement>("[data-preset]")) {
      button.setAttribute("aria-pressed", String(button.dataset.preset === preset));
    }
    for (const button of root.querySelectorAll<HTMLButtonElement>("[data-lang]")) {
      button.setAttribute("aria-pressed", String(button.dataset.lang === lang));
    }
    const relief = reliefTiles();
    const flatButton = root.querySelector<HTMLButtonElement>("[data-testid='flat']");
    if (flatButton) {
      const raised = Boolean(relief) && !flat && mode === "satellite";
      flatButton.disabled = !relief;
      flatButton.title = relief ? "" : text("reliefOff");
      flatButton.setAttribute("aria-pressed", String(raised));
      flatButton.textContent = raised ? text("flatAction") : text("reliefAction");
      flatButton.setAttribute("aria-label", raised ? text("reliefPressed") : text("flatPressed"));
    }

    ui.creditBody.textContent = mapCredit();
    ui.creditBody.hidden = !creditOpen;
    ui.creditToggle.setAttribute("aria-expanded", String(creditOpen));
    const updatedAt = bundle?.meta.latestDetection ?? null;
    ui.updated.textContent = formatStamp(updatedAt, lang);
    ui.updated.dateTime = updatedAt ?? "";
    ui.total.textContent = String(totalCount);
    ui.totalHeat.hidden = !hasHeat(totalFrp);
    ui.totalFrp.textContent = hasHeat(totalFrp) ? String(Math.round(totalFrp)) : "";
    ui.empty.textContent = text("empty");
    ui.empty.hidden = !(bundle && ui.status.dataset.state === "" && totalCount === 0);
    const scrub = !bundle?.truncated;
    ui.cursor.disabled = !scrub;
    ui.cursorNote.hidden = scrub;
    ui.cursorNote.textContent = scrub ? "" : text("cursorOff");
    if (drawingColumns) {
      ui.notice.hidden = false;
      ui.notice.textContent = text("showingColumns").replaceAll("{total}", String(fullCount));
    } else if (bundle?.truncated && drawingHeat) {
      ui.notice.hidden = false;
      ui.notice.textContent = text("showingHeat").replaceAll("{total}", String(fullCount));
    } else if (bundle?.truncated) {
      ui.notice.hidden = false;
      ui.notice.textContent = text("showingDots")
        .replaceAll("{shown}", String(shownCount))
        .replaceAll("{total}", String(fullCount));
    } else {
      ui.notice.hidden = true;
      ui.notice.textContent = "";
    }
    ui.sheetToggle.textContent = collapsed ? text("sheetOpen") : text("sheetClose");
    ui.sheetToggle.setAttribute("aria-expanded", String(!collapsed));

    const range = cursorRange();
    const cut = new Date(range.fromMs + (range.toMs - range.fromMs) * cursor).toISOString();
    ui.cursorLabel.textContent = formatStamp(cut, lang);
    ui.cursor.setAttribute("aria-valuetext", ui.cursorLabel.textContent);

    ui.list.replaceChildren(...ranked.map((province) => row(province, fires, max)));
    ui.islands.replaceChildren(...islands.map((province) => row(province, fires, max)));
    const islandPair = root.querySelector<HTMLElement>("[data-testid='island-pair']");
    if (islandPair) islandPair.hidden = islands.length === 0;
    renderDetail(fires);
    renderSources();
    renderForecast();
    syncInfo();
    if (tourOpen) paintTour(false);

    if (focusedCode) {
      root.querySelector<HTMLElement>(`[data-code="${CSS.escape(focusedCode)}"]`)?.focus();
    } else if (moveFocus && selected && !tourOpen && !infoKey) {
      ui.detailTitle.focus();
      moveFocus = false;
    }
  }

  function forecastCells(): { lon: number; lat: number; level: "low" | "moderate" | "high" | "very_high" | "extreme" }[] | null {
    if (!forecastOn || !forecast) return null;
    const day = forecast.days.find((item) => item.day === forecastDay) ?? forecast.days.find((item) => item.available);
    if (!day?.available) return null;
    return day.cells.map((cell) => ({ lon: cell.lon, lat: cell.lat, level: cell.level }));
  }

  function renderForecast(): void {
    const days = forecast?.days ?? [];
    const selectedDay = days.find((day) => day.day === forecastDay) ?? days.find((day) => day.available) ?? null;
    const ready = days.some((day) => day.available);
    ui.forecastToggle.disabled = !ready;
    ui.forecastToggle.setAttribute("aria-pressed", String(forecastOn && ready));
    ui.forecastToggle.textContent = forecastOn ? text("forecastHide") : text("forecastShow");
    ui.forecastDays.replaceChildren(
      ...days.map((day) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "chip";
        button.dataset.forecastDay = day.day;
        button.disabled = !day.available;
        button.setAttribute("aria-pressed", String(forecastOn && day.day === selectedDay?.day));
        button.textContent = formatForecastDay(day.day, lang);
        return button;
      }),
    );
    ui.forecastLegend.replaceChildren(
      ...FWI_LEVELS.map((level) => {
        const item = document.createElement("li");
        const swatch = document.createElement("span");
        swatch.className = "fwi-swatch";
        swatch.style.background = FWI_LEVEL_COLOR[level];
        const label = document.createElement("span");
        label.textContent = text(FWI_LEVEL_KEY[level]);
        item.append(swatch, label);
        return item;
      }),
    );
    if (forecastPhase === "loading") {
      ui.forecastStatus.dataset.state = "loading";
      ui.forecastStatus.textContent = text("forecastLoading");
    } else if (forecastPhase === "error") {
      ui.forecastStatus.dataset.state = "error";
      ui.forecastStatus.textContent = text("forecastError");
    } else if (forecastPhase === "missing" || !forecast || forecast.status !== "ok" || !ready) {
      ui.forecastStatus.dataset.state = "missing";
      ui.forecastStatus.textContent = text("forecastMissing");
    } else if (selectedDay?.spinUp) {
      ui.forecastStatus.dataset.state = "spin";
      ui.forecastStatus.textContent = text("forecastSpin");
    } else {
      ui.forecastStatus.dataset.state = "";
      ui.forecastStatus.textContent = "";
    }
    ui.forecastCredit.hidden = !ready;
    ui.forecastCredit.textContent = ready ? text(forecastCreditKey(selectedDay?.source ?? null)) : "";
  }

  function pointsLabel(count: number): string {
    return count === 1 ? text("point") : text("points");
  }

  function heatText(frp: number | null): string {
    if (!hasHeat(frp)) return "";
    return `${Math.round(frp)} ${text("heat")}`;
  }

  function row(province: ProvinceFeature, fires: FirePoint[], max: number): HTMLButtonElement {
    const value = metrics(province.code, fires);
    const button = document.createElement("button");
    button.type = "button";
    button.className = "province";
    button.dataset.code = province.code;
    button.setAttribute("aria-pressed", String(selected === province.code));
    const name = document.createElement("span");
    name.className = "chart-label";
    name.textContent = lang === "vi" ? province.nameVi : province.nameEn;
    const meta = document.createElement("span");
    meta.className = "chart-meta";
    const heat = heatText(value.frp);
    meta.textContent = heat
      ? `${value.count} ${pointsLabel(value.count)} · ${heat}`
      : `${value.count} ${pointsLabel(value.count)}`;
    const track = document.createElement("span");
    track.className = "bar-track";
    const bar = document.createElement("span");
    bar.style.width = `${Math.round((value.count / max) * 100)}%`;
    track.append(bar);
    button.append(name, meta, track);
    button.addEventListener("click", () => choose(province));
    return button;
  }

  function renderDetail(fires: FirePoint[]): void {
    const province = selectedProvince();
    ui.detail.hidden = !province;
    if (!province) {
      ui.detailTitle.textContent = "";
      ui.detailMetrics.textContent = "";
      ui.detailFires.replaceChildren();
      return;
    }
    const value = metrics(province.code, fires);
    ui.detailTitle.textContent = lang === "vi" ? province.nameVi : province.nameEn;
    const heat = heatText(value.frp);
    ui.detailMetrics.textContent = heat
      ? `${value.count} ${pointsLabel(value.count)} · ${heat}`
      : `${value.count} ${pointsLabel(value.count)}`;
    const recent = fires
      .filter((fire) => fire.provinceCode === province.code)
      .slice()
      .sort((a, b) => Date.parse(b.time) - Date.parse(a.time))
      .slice(0, 5);
    ui.detailFires.replaceChildren(
      ...recent.map((fire) => {
        const item = document.createElement("li");
        const heatPart = fire.frp != null && hasHeat(fire.frp) ? `${text("heat")} ${fire.frp.toFixed(1)} · ` : "";
        const satellite = plainSatellite(fire.satellite);
        const certainty = plainConfidence(fire.confidence, lang);
        item.textContent = `${formatStamp(fire.time, lang)} · ${heatPart}${text("sat")} ${satellite} · ${text("confidence")} ${certainty}`;
        return item;
      }),
    );
  }

  function renderSources(): void {
    const satellite = satelliteView();
    const relief = reliefTiles();
    const usage = {
      basemap: mode === "satellite" ? satellite.kind : ("artistic" as const),
      relief: showsCopernicusDem(relief) && !flat && mode === "satellite",
    };
    const basemap =
      mode !== "satellite"
        ? `${text("artisticLead")} ${ARTISTIC_ATTRIBUTION}`
        : satellite.kind === "gibs"
          ? null
          : `${text(satellite.kind === "sentinel" ? "sentinelLead" : "satelliteLead")} ${satellite.attribution}`;
    const terrainNote = reliefLine();
    const lines = [
      ...(mode === "satellite" && satellite.kind === "gibs" ? [creditLine(), text("gibsNote")] : basemap ? [basemap] : []),
      ...(terrainNote ? [terrainNote] : []),
      ...(bundle?.meta.sources ?? [])
        .filter((source) => sourceShown(source, usage))
        .map((source) => formatSource(source, lang)),
    ];
    ui.sources.replaceChildren(
      ...lines.map((line) => {
        const item = document.createElement("li");
        item.textContent = line;
        return item;
      }),
    );
  }

  function choose(province: ProvinceFeature): void {
    selected = province.code;
    collapsed = false;
    ui.sheet.classList.remove("collapsed");
    fly(province);
    render();
    pushMap();
  }

  function fly(province: ProvinceFeature): void {
    const [lon, lat] = centroid(province.geometry);
    const target = { center: [lon, lat] as [number, number], zoom: isIsland(province) ? 5.8 : 7.2 };
    if (!adapter) {
      queuedFly = target;
      return;
    }
    adapter.flyTo(target);
  }

  function pushMap(): void {
    const fires = visibleFires();
    const { main, islands } = splitProvinces(bundle?.provinces ?? []);
    const view: MapViewState = {
      mode,
      flat,
      selected,
      heat:
        bundle?.truncated && bundle.heat?.length
          ? bundle.heat.map((bin) => ({
              lon: bin.lon,
              lat: bin.lat,
              count: bin.count,
              frp: bin.frpSum,
              frpMax: bin.frpMax,
            }))
          : null,
      fires: bundle?.truncated && bundle.heat?.length
        ? []
        : fires.map((fire) => ({
            lon: fire.lon,
            lat: fire.lat,
            frp: fire.frp,
            provinceCode: fire.provinceCode,
          })),
      provinces: {
        type: "FeatureCollection",
        features: [...main, ...islands].map((province) => ({
          type: "Feature" as const,
          id: province.code,
          properties: { code: province.code, name_vi: province.nameVi, name_en: province.nameEn },
          geometry: province.geometry,
        })),
      },
      labels: islands.map((province) => {
        const [lon, lat] = centroid(province.geometry);
        return {
          code: province.code,
          lon,
          lat,
          text: lang === "vi" ? province.nameVi : province.nameEn,
        };
      }),
      forecast: forecastCells(),
    };
    adapter?.setViewState(view);
  }

  function onClick(event: Event): void {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    const button = target.closest("button");
    if (!(button instanceof HTMLButtonElement)) return;
    const info = button.dataset.info;
    if (info && info in INFO) {
      if (infoKey === info && infoAnchor === button) closeInfo();
      else openInfo(info as InfoId, button);
      return;
    }
    if (button.dataset.testid === "popover-close") {
      closeInfo();
      return;
    }
    if (button.dataset.testid === "tour-back") {
      if (tourStep > 0) {
        tourStep -= 1;
        paintTour(true);
      }
      return;
    }
    if (button.dataset.testid === "tour-next") {
      if (tourStep >= TOUR_STEPS.length - 1) closeTour(true);
      else {
        tourStep += 1;
        paintTour(true);
      }
      return;
    }
    if (button.dataset.testid === "tour-skip") {
      closeTour(true);
      return;
    }
    if (button.dataset.testid === "help") {
      openTour();
      return;
    }
    if (button.dataset.testid === "credit-toggle") {
      creditOpen = !creditOpen;
      render();
      return;
    }
    if (button.dataset.lang === "vi" || button.dataset.lang === "en") {
      lang = button.dataset.lang;
      saveLang(lang);
      render();
      pushMap();
    } else if (button.dataset.mode === "satellite" || button.dataset.mode === "artistic") {
      mode = button.dataset.mode;
      render();
      pushMap();
    } else if (
      button.dataset.preset === "24h" ||
      button.dataset.preset === "7d" ||
      button.dataset.preset === "30d" ||
      button.dataset.preset === "1y"
    ) {
      preset = button.dataset.preset;
      cursor = 1;
      ui.cursor.value = "100";
      void reload();
    } else if (button.dataset.testid === "flat") {
      if (!reliefTiles()) return;
      flat = !flat;
      render();
      pushMap();
    } else if (button.dataset.testid === "detail-close") {
      selected = null;
      render();
      pushMap();
    } else if (button.dataset.testid === "forecast-toggle") {
      if (button.disabled) return;
      forecastOn = !forecastOn;
      render();
      pushMap();
    } else if (button.dataset.forecastDay) {
      forecastDay = button.dataset.forecastDay;
      forecastOn = true;
      render();
      pushMap();
    }
  }

  function onKeydown(event: KeyboardEvent): void {
    if (event.key === "Tab") {
      if (infoKey) trapTab(event, ui.popover);
      else if (tourOpen) trapTab(event, ui.tour);
      return;
    }
    if (event.key !== "Escape") return;
    if (infoKey) {
      closeInfo();
      return;
    }
    if (tourOpen) {
      closeTour(true);
      return;
    }
    if (creditOpen) {
      creditOpen = false;
      render();
      ui.creditToggle.focus();
      return;
    }
    if (!selected) return;
    selected = null;
    render();
    pushMap();
  }

  function onDocumentClick(event: Event): void {
    if (!infoKey) return;
    const target = event.target;
    if (!(target instanceof Node)) return;
    if (ui.popover.contains(target)) return;
    if (target instanceof Element && target.closest("[data-info]")) return;
    closeInfo();
  }

  function openInfo(id: InfoId, anchor: HTMLElement): void {
    infoKey = id;
    infoAnchor = anchor;
    syncInfo();
    ui.popoverClose.focus();
  }

  function closeInfo(): void {
    const anchor = infoAnchor;
    infoKey = null;
    infoAnchor = null;
    ui.popover.hidden = true;
    for (const button of root.querySelectorAll<HTMLButtonElement>("[data-info]")) {
      button.setAttribute("aria-expanded", "false");
    }
    if (anchor?.isConnected) anchor.focus();
  }

  function syncInfo(): void {
    for (const button of root.querySelectorAll<HTMLButtonElement>("[data-info]")) {
      button.setAttribute("aria-expanded", String(infoKey !== null && button === infoAnchor));
    }
    if (!infoKey) {
      ui.popover.hidden = true;
      return;
    }
    const spec = INFO[infoKey];
    ui.popoverBody.textContent = text(spec.body);
    ui.popover.setAttribute("aria-label", text(spec.label));
    ui.popover.hidden = false;
    const anchor =
      infoAnchor && infoAnchor.isConnected
        ? infoAnchor
        : root.querySelector<HTMLElement>(`[data-info="${infoKey}"]`);
    if (!anchor) {
      infoKey = null;
      ui.popover.hidden = true;
      return;
    }
    infoAnchor = anchor;
    placePopover();
  }

  function placePopover(): void {
    const anchor = infoAnchor;
    if (!anchor) return;
    const rect = anchor.getBoundingClientRect();
    const box = ui.popover.getBoundingClientRect();
    const width = box.width || Math.min(280, window.innerWidth - 16);
    const height = box.height || 120;
    let top = rect.bottom + 8;
    if (top + height > window.innerHeight - 8) top = rect.top - height - 8;
    if (top < 8) top = 8;
    let left = rect.left;
    if (left + width > window.innerWidth - 8) left = window.innerWidth - width - 8;
    if (left < 8) left = 8;
    ui.popover.style.top = `${top}px`;
    ui.popover.style.left = `${left}px`;
  }

  function bootTour(): void {
    if (tourBooted) return;
    tourBooted = true;
    if (!tourSeen()) openTour();
  }

  function openTour(): void {
    tourOpen = true;
    tourStep = 0;
    paintTour(true);
  }

  function closeTour(remember: boolean): void {
    tourOpen = false;
    ui.tour.hidden = true;
    ui.tourRing.hidden = true;
    if (remember) markTour();
    root.querySelector<HTMLButtonElement>("[data-testid='help']")?.focus();
    adapter?.playIntro();
  }

  function paintTour(focus: boolean): void {
    const step = TOUR_STEPS[tourStep];
    if (!step) return;
    ui.tour.hidden = false;
    ui.tourStep.textContent = `${text("tourStep")} ${tourStep + 1}/${TOUR_STEPS.length}`;
    ui.tourTitle.textContent = text(step.title);
    ui.tourBody.textContent = text(step.body);
    ui.tourBack.disabled = tourStep === 0;
    ui.tourNext.textContent = tourStep === TOUR_STEPS.length - 1 ? text("tourDone") : text("tourNext");
    placeTour(focus);
    if (focus) ui.tourNext.focus();
  }

  function placeTour(scroll: boolean): void {
    const step = TOUR_STEPS[tourStep];
    const target = step ? root.querySelector<HTMLElement>(step.target) : null;
    if (!target) {
      ui.tourRing.hidden = true;
      ui.tour.style.top = "16px";
      ui.tour.style.left = "16px";
      return;
    }
    if (scroll) target.scrollIntoView({ block: "nearest", inline: "nearest" });
    const rect = target.getBoundingClientRect();
    const pad = 4;
    ui.tourRing.hidden = false;
    ui.tourRing.style.top = `${Math.round(rect.top - pad)}px`;
    ui.tourRing.style.left = `${Math.round(rect.left - pad)}px`;
    ui.tourRing.style.width = `${Math.round(rect.width + pad * 2)}px`;
    ui.tourRing.style.height = `${Math.round(rect.height + pad * 2)}px`;
    const box = ui.tour.getBoundingClientRect();
    const width = box.width || Math.min(300, window.innerWidth - 16);
    const height = box.height || 180;
    let top = rect.bottom + 10;
    if (top + height > window.innerHeight - 8) top = rect.top - height - 10;
    if (top < 8) top = 8;
    let left = rect.left;
    if (left + width > window.innerWidth - 8) left = window.innerWidth - width - 8;
    if (left < 8) left = 8;
    ui.tour.style.top = `${Math.round(top)}px`;
    ui.tour.style.left = `${Math.round(left)}px`;
  }

  function must<T extends Element>(selector: string): T {
    const node = root.querySelector(selector);
    if (!node) throw new Error(selector);
    return node as T;
  }
}

function hasHeat(frp: number | null): frp is number {
  return frp != null && Number.isFinite(frp) && frp > 0;
}

function tourSeen(): boolean {
  try {
    return localStorage.getItem(TOUR_KEY) === "1";
  } catch {
    return true;
  }
}

function markTour(): void {
  try {
    localStorage.setItem(TOUR_KEY, "1");
  } catch {
    /* private mode */
  }
}

function trapTab(event: KeyboardEvent, container: HTMLElement): void {
  const items = [...container.querySelectorAll<HTMLElement>("button, [href], input, select, textarea")].filter(
    (element) => !element.hasAttribute("disabled") && element.tabIndex !== -1,
  );
  if (!items.length) return;
  const first = items[0];
  const last = items[items.length - 1];
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}

function formatStamp(iso: string | null, lang: Lang): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  const zone = copy[lang].utc;
  return `${new Intl.DateTimeFormat(lang === "vi" ? "vi-VN" : "en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Ho_Chi_Minh",
  }).format(date)} ${zone}`;
}

function formatForecastDay(day: string, lang: Lang): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!match) return day;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return new Intl.DateTimeFormat(lang === "vi" ? "vi-VN" : "en-GB", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(date);
}
