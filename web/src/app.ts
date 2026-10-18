import { loadBundle, type Bundle } from "./api.ts";
import { ARTISTIC_ATTRIBUTION } from "./attribution.ts";
import { ARTISTIC_STYLE, GIBS_LAYER_NOTE, isDemoMode, reliefTiles, satelliteView } from "./config.ts";
import { copy, loadLang, saveLang, type CopyKey, type Lang } from "./i18n.ts";
import type { MapViewState, WildfireMapAdapter } from "./map/adapter.ts";
import {
  centroid,
  filterByCursor,
  isIsland,
  rangeMillis,
  splitProvinces,
  type FirePoint,
  type Preset,
  type ProvinceFeature,
} from "./parse.ts";

const PRESETS: { id: Preset; key: CopyKey }[] = [
  { id: "24h", key: "h24" },
  { id: "7d", key: "d7" },
  { id: "30d", key: "d30" },
  { id: "1y", key: "y1" },
];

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
  let moveFocus = false;

  root.innerHTML = `
    <a class="skip" data-testid="skip" href="#map"></a>
    <div class="shell">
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
          <div class="group" role="group">
            <button type="button" class="chip" data-mode="satellite" data-testid="mode-satellite" data-i18n="satellite"></button>
            <button type="button" class="chip" data-mode="artistic" data-testid="mode-artistic" data-i18n="artistic"></button>
            <button type="button" class="chip" data-testid="flat" data-i18n="relief"></button>
          </div>
          <div class="group" role="group">
            ${PRESETS.map((item) => `<button type="button" class="chip" data-preset="${item.id}" data-i18n="${item.key}"></button>`).join("")}
          </div>
          <div class="lang" role="group" aria-label="Language">
            <button type="button" class="chip" data-lang="vi" data-testid="lang-vi">VI</button>
            <button type="button" class="chip" data-lang="en" data-testid="lang-en">EN</button>
          </div>
          <p class="demo-banner" data-testid="demo-banner" hidden>
            <span class="demo-long" data-i18n="demoLong"></span>
            <span class="demo-short" data-i18n="demoShort"></span>
          </p>
        </div>
      </header>
      <p class="firms" data-testid="firms" data-i18n="firms"></p>
      <div class="stage">
        <div id="map" tabindex="-1"></div>
        <p class="map-credit" data-testid="credit"></p>
        <aside class="panel" data-testid="sheet">
          <button type="button" class="sheet-toggle" data-testid="sheet-toggle"></button>
          <div class="panel-body">
            <div class="summary">
              <p><span data-i18n="updated"></span> <time data-testid="updated"></time></p>
              <p class="totals"><span data-i18n="total"></span> <strong data-testid="total"></strong> · <span data-i18n="frp"></span> <strong data-testid="total-frp"></strong></p>
            </div>
            <p class="status" data-testid="status" role="status"></p>
            <p class="empty" data-testid="empty" hidden></p>
            <section class="detail" data-testid="detail" hidden>
              <div class="detail-head">
                <h2 id="detail-title" tabindex="-1"></h2>
                <button type="button" class="chip" data-testid="detail-close" data-i18n="close"></button>
              </div>
              <p data-testid="detail-metrics"></p>
              <ul data-testid="detail-fires"></ul>
            </section>
            <label class="slider">
              <span data-i18n="range"></span>
              <input id="cursor" data-testid="cursor" type="range" min="0" max="100" value="100" />
              <span data-testid="cursor-label"></span>
            </label>
            <div class="legend" aria-hidden="true">
              <span class="swatch pulse" data-testid="glow"></span>
              <span class="chart-label">FRP</span>
            </div>
            <h2 class="list-title" data-i18n="list"></h2>
            <div data-testid="province-list"></div>
            <section class="island-pair" data-testid="island-pair">
              <h2 data-i18n="islands"></h2>
              <div data-testid="island-buttons"></div>
            </section>
            <details class="sources">
              <summary data-i18n="sources"></summary>
              <ul data-testid="sources"></ul>
            </details>
          </div>
        </aside>
      </div>
    </div>
  `;

  const ui = {
    banner: must<HTMLElement>("[data-testid='demo-banner']"),
    status: must<HTMLElement>("[data-testid='status']"),
    empty: must<HTMLElement>("[data-testid='empty']"),
    updated: must<HTMLTimeElement>("[data-testid='updated']"),
    total: must<HTMLElement>("[data-testid='total']"),
    totalFrp: must<HTMLElement>("[data-testid='total-frp']"),
    detail: must<HTMLElement>("[data-testid='detail']"),
    detailTitle: must<HTMLElement>("#detail-title"),
    detailMetrics: must<HTMLElement>("[data-testid='detail-metrics']"),
    detailFires: must<HTMLElement>("[data-testid='detail-fires']"),
    list: must<HTMLElement>("[data-testid='province-list']"),
    islands: must<HTMLElement>("[data-testid='island-buttons']"),
    sources: must<HTMLElement>("[data-testid='sources']"),
    credit: must<HTMLElement>("[data-testid='credit']"),
    sheet: must<HTMLElement>("[data-testid='sheet']"),
    sheetToggle: must<HTMLButtonElement>("[data-testid='sheet-toggle']"),
    cursor: must<HTMLInputElement>("[data-testid='cursor']"),
    cursorLabel: must<HTMLElement>("[data-testid='cursor-label']"),
    map: must<HTMLElement>("#map"),
  };

  applyStatic();
  root.addEventListener("click", onClick);
  ui.cursor.addEventListener("input", () => {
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
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || !selected) return;
    selected = null;
    render();
    pushMap();
  });

  requestAnimationFrame(() => {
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
      pushMap();
    })();
  });

  void reload();

  function text(key: CopyKey): string {
    return copy[lang][key];
  }

  function applyStatic(): void {
    document.documentElement.lang = lang;
    document.title = lang === "vi" ? "FireTrace — Điểm nóng vệ tinh" : "FireTrace — Satellite heat detections";
    for (const node of root.querySelectorAll<HTMLElement>("[data-i18n]")) {
      const key = node.dataset.i18n as CopyKey | undefined;
      if (key) node.textContent = text(key);
    }
    ui.map.setAttribute("aria-label", text("mapLabel"));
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

  function visibleFires(): FirePoint[] {
    if (!bundle) return [];
    const range = rangeMillis(preset);
    return filterByCursor(bundle.fires, range.fromMs, range.toMs, cursor);
  }

  function metrics(code: string, fires: FirePoint[]): { count: number; frp: number } {
    if (bundle && !bundle.demo && cursor >= 0.999) {
      const row = bundle.stats.provinces.find((item) => item.code === code);
      if (row) return { count: row.count, frp: row.frp };
    }
    const rows = fires.filter((fire) => fire.provinceCode === code);
    return {
      count: rows.length,
      frp: rows.reduce((sum, fire) => sum + fire.frp, 0),
    };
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
    const useApiTotals = Boolean(bundle && !bundle.demo && cursor >= 0.999);
    const totalCount = useApiTotals && bundle ? bundle.stats.totalCount : fires.length;
    const totalFrp = useApiTotals && bundle ? bundle.stats.totalFrp : fires.reduce((sum, fire) => sum + fire.frp, 0);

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
      flatButton.disabled = !relief;
      flatButton.title = relief ? "" : text("reliefOff");
      flatButton.setAttribute("aria-pressed", String(Boolean(relief) && !flat));
      flatButton.textContent = flat ? text("relief") : text("flat");
    }

    ui.credit.textContent = mode === "satellite" ? satelliteView().attribution : ARTISTIC_ATTRIBUTION;
    ui.updated.textContent = formatStamp(bundle?.stats.lastUpdated ?? null, lang);
    ui.updated.dateTime = bundle?.stats.lastUpdated ?? "";
    ui.total.textContent = String(totalCount);
    ui.totalFrp.textContent = Math.round(totalFrp).toString();
    ui.empty.textContent = text("empty");
    ui.empty.hidden = !(bundle && ui.status.dataset.state === "" && fires.length === 0);
    ui.sheetToggle.textContent = collapsed ? text("sheetOpen") : text("sheetClose");
    ui.sheetToggle.setAttribute("aria-expanded", String(!collapsed));

    const range = rangeMillis(preset);
    const from = range.fromMs;
    const to = range.toMs;
    const cut = new Date(from + (to - from) * cursor).toISOString();
    ui.cursorLabel.textContent = formatStamp(cut, lang);
    ui.cursor.setAttribute("aria-valuetext", ui.cursorLabel.textContent);

    ui.list.replaceChildren(...ranked.map((province) => row(province, fires, max)));
    ui.islands.replaceChildren(...islands.map((province) => row(province, fires, max)));
    renderDetail(fires);
    renderSources();

    if (focusedCode) {
      root.querySelector<HTMLElement>(`[data-code="${CSS.escape(focusedCode)}"]`)?.focus();
    } else if (moveFocus && selected) {
      ui.detailTitle.focus();
      moveFocus = false;
    }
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
    meta.textContent = `${value.count} ${text("points")} · ${Math.round(value.frp)} ${text("frp")}`;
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
    ui.detailMetrics.textContent = `${value.count} ${text("points")} · ${Math.round(value.frp)} ${text("frp")}`;
    const recent = fires
      .filter((fire) => fire.provinceCode === province.code)
      .slice()
      .sort((a, b) => Date.parse(b.time) - Date.parse(a.time))
      .slice(0, 5);
    ui.detailFires.replaceChildren(
      ...recent.map((fire) => {
        const item = document.createElement("li");
        item.textContent = `${formatStamp(fire.time, lang)} · ${text("frp")} ${fire.frp.toFixed(1)} · ${text("sat")} ${fire.satellite} · ${text("confidence")} ${fire.confidence}`;
        return item;
      }),
    );
  }

  function renderSources(): void {
    const satellite = satelliteView();
    const relief = reliefTiles();
    const lines = [
      ...(mode === "satellite"
        ? satellite.kind === "gibs"
          ? [satellite.attribution, GIBS_LAYER_NOTE]
          : [satellite.attribution]
        : [ARTISTIC_ATTRIBUTION]),
      relief?.synthetic ? text("reliefDemo") : relief ? text("reliefLive") : text("reliefOff"),
      ...(bundle?.meta.sources ?? []).map((source) =>
        [source.name, source.attribution, source.licence].filter(Boolean).join(" — "),
      ),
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
    adapter?.flyTo({ center: [lon, lat], zoom: isIsland(province) ? 5.8 : 7.2 });
  }

  function pushMap(): void {
    const fires = visibleFires();
    const { main, islands } = splitProvinces(bundle?.provinces ?? []);
    const view: MapViewState = {
      mode,
      flat,
      selected,
      fires: fires.map((fire) => ({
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
    };
    adapter?.setViewState(view);
  }

  function onClick(event: Event): void {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    const button = target.closest("button");
    if (!(button instanceof HTMLButtonElement)) return;
    if (button.dataset.lang === "vi" || button.dataset.lang === "en") {
      lang = button.dataset.lang;
      saveLang(lang);
      render();
      pushMap();
    } else if (button.dataset.mode === "satellite" || button.dataset.mode === "artistic") {
      mode = button.dataset.mode;
      render();
      pushMap();
    } else if (button.dataset.preset === "24h" || button.dataset.preset === "7d" || button.dataset.preset === "30d" || button.dataset.preset === "1y") {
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
    }
  }

  function must<T extends Element>(selector: string): T {
    const node = root.querySelector(selector);
    if (!node) throw new Error(selector);
    return node as T;
  }
}

function formatStamp(iso: string | null, lang: Lang): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return `${new Intl.DateTimeFormat(lang === "vi" ? "vi-VN" : "en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "UTC",
  }).format(date)} UTC`;
}
