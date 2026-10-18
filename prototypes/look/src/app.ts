import { createMapAdapter } from "./map/maplibre-deck-adapter";
import type { WildfireMapAdapter } from "./map/adapter";
import { HOME_CAMERA, INCIDENTS, PLACES, incidentById } from "./data/samples";
import {
  RANGE_END,
  RANGE_START,
  aggregateSeries,
  clamp,
  currentFrp,
  eventsFor,
  graphicAt,
  seriesOf,
  timeStatus,
  valueAt,
} from "./fire-model";
import { formatCoord, formatNumber, formatStamp } from "./format";
import { t, type Lang, type MessageKey } from "./i18n";
import type { AppTab, CameraTarget, LayerVisibility, MapMode, PanelTab, SeriesPoint } from "./types";
import { drawChart, yExtent } from "./ui/charts";

interface State {
  lang: Lang;
  tab: AppTab;
  panel: PanelTab;
  panelOpen: boolean;
  mode: MapMode;
  flattened: boolean;
  playing: boolean;
  speed: 1 | 2 | 4;
  focusedId: string | null;
  domainStart: number;
  domainEnd: number;
  timeMs: number;
  layers: LayerVisibility;
  burnOpacity: number;
}

const SOURCE_NOTES: { title: string; body: { vi: string; en: string }; href: string }[] = [
  {
    title: "EOxCloudless 2021",
    href: "https://cloudless.eox.at/documentation/license",
    body: {
      vi: "Ảnh vệ tinh Sentinel-2 cloudless, tile WMTS không cần khoá. Phi thương mại: CC BY-NC-SA 4.0. Dùng thương mại cần giấy phép EOX. Có dữ liệu Copernicus Sentinel đã xử lý, năm 2021.",
      en: "Sentinel-2 cloudless imagery, keyless WMTS tiles. Non-commercial use: CC BY-NC-SA 4.0. Commercial use needs an EOX licence. Contains modified Copernicus Sentinel data 2021.",
    },
  },
  {
    title: "AWS Terrain Tiles",
    href: "https://github.com/tilezen/joerd/blob/master/docs/attribution.md",
    body: {
      vi: "DEM Terrarium trên AWS Open Data, không cần khoá. Vùng Việt Nam trong bản mẫu chủ yếu là SRTM (phạm vi công cộng, USGS/NASA), cùng GMTED2010 và ETOPO1 trong mosaic. Ghi công theo Tilezen. Đường đồng mức được nội suy từ chính các tile này.",
      en: "Terrarium DEM on AWS Open Data, no key. Vietnam samples in this prototype are mostly SRTM (public domain, USGS/NASA), with GMTED2010 and ETOPO1 in the wider mosaic. Attribute per Tilezen. Contours are traced from those same tiles.",
    },
  },
];

function defaultLayers(): LayerVisibility {
  return {
    imagery: true,
    burn: true,
    progression: true,
    front: true,
    contours: true,
    labels: true,
    hotspots: true,
  };
}

function readState(): State {
  const q = new URLSearchParams(location.search);
  const lang: Lang = q.get("lang") === "en" ? "en" : "vi";
  const mode: MapMode = q.get("mode") === "artistic" ? "artistic" : "satellite";
  const tab: AppTab = q.get("tab") === "forecast" || q.get("tab") === "about" ? q.get("tab")! as AppTab : "incident";
  const panel: PanelTab = q.get("panel") === "detail" ? "detail" : "layers";
  const focusedId = incidentById(q.get("incident")) ? q.get("incident") : null;
  const incident = incidentById(focusedId);
  const domainStart = incident ? incident.start : RANGE_START;
  const domainEnd = incident ? incident.end : RANGE_END;
  const fraction = Number(q.get("t"));
  const timeMs = Number.isFinite(fraction)
    ? domainStart + clamp(fraction, 0, 1) * (domainEnd - domainStart)
    : incident
      ? incident.start + (incident.end - incident.start) * 0.45
      : RANGE_END;
  const speedRaw = Number(q.get("speed"));
  const speed: 1 | 2 | 4 = speedRaw === 2 || speedRaw === 4 ? speedRaw : 1;
  return {
    lang,
    tab,
    panel: incident ? "detail" : panel,
    panelOpen: true,
    mode,
    flattened: q.get("flat") === "1",
    playing: q.get("play") === "1",
    speed,
    focusedId,
    domainStart,
    domainEnd,
    timeMs,
    layers: defaultLayers(),
    burnOpacity: 0.42,
  };
}

function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

export function mountApp(root: HTMLElement): { ready: Promise<void> } {
  const state = readState();
  const adapter: WildfireMapAdapter = createMapAdapter();
  let flyOnFocus = Boolean(state.focusedId);
  let raf = 0;

  const shell = h("div", "shell");
  const top = h("header", "topbar");
  const disclaimer = h("div", "disclaimer");
  const workspace = h("div", "workspace");
  const mapWrap = h("div", "map-wrap");
  const mapNode = h("div", "map");
  mapNode.id = "map";
  const loading = h("div", "map-loading");
  const panel = h("aside", "panel");
  const timeline = h("footer", "timeline");
  mapWrap.append(mapNode, loading);
  workspace.append(mapWrap, panel);
  shell.append(top, disclaimer, workspace, timeline);
  root.append(shell);

  const brand = h("div", "brand");
  const logo = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  logo.setAttribute("viewBox", "0 0 32 32");
  logo.setAttribute("class", "logo");
  logo.setAttribute("aria-hidden", "true");
  const flame = document.createElementNS("http://www.w3.org/2000/svg", "path");
  flame.setAttribute(
    "d",
    "M16.5 2c.4 4.8-3.2 6.6-3.2 11.2 0 2.6 1.6 4.4 3.6 5.2-1.6-2.4-.4-4.4.6-6.2 2.6 2.2 5.5 5.2 5.5 9.4C23 26.2 20 30 16 30S8.6 26.2 8.6 21.6C8.6 16.2 13 13.4 16.5 2z",
  );
  flame.setAttribute("fill", "#c2410c");
  logo.append(flame);
  const brandText = h("div", "brand-text");
  const brandTitle = h("div", "brand-title");
  const brandSub = h("div", "brand-sub");
  brandText.append(brandTitle, brandSub);
  brand.append(logo, brandText);

  const tabs = h("nav", "tabs");
  tabs.setAttribute("role", "tablist");
  const tabIncident = h("button", "tab");
  const tabForecast = h("button", "tab");
  const tabAbout = h("button", "tab");
  for (const button of [tabIncident, tabForecast, tabAbout]) button.type = "button";
  tabs.append(tabIncident, tabForecast, tabAbout);

  const langGroup = h("div", "lang");
  langGroup.setAttribute("role", "group");
  const langVi = h("button", "lang-btn");
  const langEn = h("button", "lang-btn");
  langVi.type = "button";
  langEn.type = "button";
  langGroup.append(langVi, langEn);

  const panelToggle = h("button", "panel-toggle");
  panelToggle.type = "button";

  top.append(brand, tabs, panelToggle, langGroup);

  const transport = h("div", "transport");
  const playBtn = h("button", "play");
  playBtn.type = "button";
  const speedBtn = h("button", "speed");
  speedBtn.type = "button";
  const timeReadout = h("div", "time-readout");
  const domainGroup = h("div", "domain");
  const domainIncident = h("button", "chip");
  const domainAll = h("button", "chip");
  domainIncident.type = "button";
  domainAll.type = "button";
  domainGroup.append(domainIncident, domainAll);
  transport.append(playBtn, speedBtn, timeReadout, domainGroup);

  const chartStack = h("div", "chart-stack");
  const chartRows: { key: "areaHa" | "rosMPerH" | "elevM"; label: HTMLElement; unit: HTMLElement; svg: SVGSVGElement }[] = [];
  for (const key of ["areaHa", "rosMPerH", "elevM"] as const) {
    const row = h("div", "chart-row");
    const label = h("div", "chart-label");
    const unit = h("div", "chart-unit");
    const labelWrap = h("div", "chart-label-wrap");
    labelWrap.append(label, unit);
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.classList.add("chart");
    row.append(labelWrap, svg);
    chartStack.append(row);
    chartRows.push({ key, label, unit, svg });
  }
  const playhead = h("div", "playhead");
  playhead.append(h("i"));
  chartStack.append(playhead);

  const events = h("div", "events");
  const scrub = h("input", "scrub") as HTMLInputElement;
  scrub.type = "range";
  scrub.min = "0";
  scrub.max = "1000";
  scrub.value = "0";

  const timelineMain = h("div", "timeline-main");
  timelineMain.append(chartStack, scrub);
  timeline.append(transport, timelineMain, events);

  const credit = h("div", "credit");
  mapWrap.append(credit);

  function writeQuery(): void {
    const q = new URLSearchParams();
    q.set("lang", state.lang);
    q.set("mode", state.mode);
    q.set("tab", state.tab);
    q.set("panel", state.panel);
    if (state.flattened) q.set("flat", "1");
    if (state.focusedId) q.set("incident", state.focusedId);
    const span = state.domainEnd - state.domainStart || 1;
    q.set("t", ((state.timeMs - state.domainStart) / span).toFixed(3));
    if (state.playing) q.set("play", "1");
    if (state.speed !== 1) q.set("speed", String(state.speed));
    history.replaceState(null, "", `?${q.toString()}`);
  }

  function seriesNow(): SeriesPoint[] {
    const focused = incidentById(state.focusedId);
    if (focused) return seriesOf(focused);
    return aggregateSeries(INCIDENTS, state.domainStart, state.domainEnd);
  }

  function pushMap(fly: CameraTarget | null): void {
    const focused = incidentById(state.focusedId);
    const graphics = focused
      ? [graphicAt(focused, state.timeMs, false)].filter((item) => item != null)
      : INCIDENTS.map((item) => graphicAt(item, state.timeMs, false)).filter((item) => item != null);
    const markers = [];
    for (const place of PLACES) {
      if (!place.marker) continue;
      markers.push({
        id: place.id,
        lng: place.marker.lng,
        lat: place.marker.lat,
        label: t(state.lang, place.label),
        kind: "place" as const,
      });
    }
    if (focused) {
      const frame = graphics[0];
      markers.push({
        id: `${focused.id}-ignition`,
        lng: focused.path[0][0],
        lat: focused.path[0][1],
        label: `${t(state.lang, "ignitionPill")} · ${formatStamp(state.lang, focused.start)}`,
        kind: "ignition" as const,
        incidentId: focused.id,
      });
      if (frame && timeStatus(focused, state.timeMs) === "active") {
        const tip = frame.path[frame.path.length - 1];
        markers.push({
          id: `${focused.id}-front`,
          lng: tip[0],
          lat: tip[1],
          label: t(state.lang, "frontPill"),
          kind: "front" as const,
          incidentId: focused.id,
        });
      }
    } else {
      for (const item of INCIDENTS) {
        const frame = graphics.find((g) => g.id === item.id);
        if (!frame) continue;
        const tip = frame.path[frame.path.length - 1] ?? item.path[0];
        markers.push({
          id: item.id,
          lng: tip[0],
          lat: tip[1],
          label: item.name[state.lang],
          kind: "fire" as const,
          incidentId: item.id,
        });
      }
    }
    adapter.setViewState({
      mode: state.mode,
      flattened: state.flattened,
      layers: state.layers,
      burnOpacity: state.burnOpacity,
      graphics,
      markers,
    });
    if (fly) {
      adapter.flyTo({
        ...fly,
        pitch: state.flattened ? 0 : fly.pitch,
        bearing: state.flattened ? 0 : fly.bearing,
      });
    }
  }

  function renderFrame(): void {
    const span = state.domainEnd - state.domainStart || 1;
    const fraction = clamp((state.timeMs - state.domainStart) / span, 0, 1);
    chartStack.style.setProperty("--f", fraction.toFixed(4));
    scrub.value = String(Math.round(fraction * 1000));
    timeReadout.textContent = formatStamp(state.lang, state.timeMs);
    playBtn.textContent = state.playing ? t(state.lang, "pause") : t(state.lang, "play");
    playBtn.setAttribute("aria-pressed", state.playing ? "true" : "false");
    speedBtn.textContent = `${state.speed}×`;

    const series = seriesNow();
    const focused = incidentById(state.focusedId);
    const specs = {
      areaHa: { color: "#dc2626", fill: "rgba(220,38,38,0.16)", fromZero: true, filled: true },
      rosMPerH: { color: "#ea580c", fill: "transparent", fromZero: true, filled: false },
      elevM: { color: "#78716c", fill: "rgba(120,113,108,0.16)", fromZero: false, filled: true },
    } as const;
    for (const row of chartRows) {
      const spec = specs[row.key];
      const [yMin, yMax] = yExtent(series, row.key, spec.fromZero);
      drawChart(row.svg, {
        points: series.map((point) => ({ t: point.t, y: point[row.key] })),
        domainStart: state.domainStart,
        domainEnd: state.domainEnd,
        timeMs: state.timeMs,
        yMin,
        yMax,
        stroke: spec.color,
        fill: spec.fill,
        filled: spec.filled,
      });
    }

    for (const chip of events.querySelectorAll<HTMLButtonElement>("button")) {
      const when = Number(chip.dataset.t);
      chip.classList.toggle("past", Number.isFinite(when) && when <= state.timeMs);
    }

    const live = focused ? valueAt(seriesOf(focused), state.timeMs) : null;
    const areaNode = panel.querySelector("[data-stat='area']");
    const rosNode = panel.querySelector("[data-stat='ros']");
    const elevNode = panel.querySelector("[data-stat='elev']");
    const frpNode = panel.querySelector("[data-stat='frp']");
    const whereNode = panel.querySelector("[data-stat='where']");
    const whenNode = panel.querySelector("[data-stat='when']");
    const phaseNode = panel.querySelector("[data-stat='phase']");
    if (focused && live && areaNode && rosNode && elevNode && frpNode && whereNode && whenNode && phaseNode) {
      areaNode.textContent = `${formatNumber(state.lang, live.areaHa, 0)} ha`;
      rosNode.textContent = `${formatNumber(state.lang, live.rosMPerH, 0)} ${t(state.lang, "chartRosUnit")}`;
      elevNode.textContent = `${formatNumber(state.lang, live.elevM, 0)} m`;
      const frp = currentFrp(focused, state.timeMs);
      frpNode.textContent = frp == null ? "—" : `${formatNumber(state.lang, frp, 1)} MW`;
      const frame = graphicAt(focused, state.timeMs, false);
      const tip = frame?.path[frame.path.length - 1] ?? focused.path[0];
      whereNode.textContent = formatCoord(state.lang, tip[0], tip[1]);
      whenNode.textContent = formatStamp(state.lang, state.timeMs);
      const phase = timeStatus(focused, state.timeMs);
      phaseNode.textContent = t(
        state.lang,
        phase === "before" ? "notStarted" : phase === "after" ? "finished" : "active",
      );
    }

    pushMap(null);
  }

  function renderEvents(): void {
    events.replaceChildren();
    const focused = incidentById(state.focusedId);
    const title = h("div", "events-title", focused ? focused.name[state.lang] : t(state.lang, "overviewTitle"));
    events.append(title);
    if (!focused) {
      const note = h("p", "events-note", t(state.lang, "elevNeedsIncident"));
      events.append(note);
      return;
    }
    for (const event of eventsFor(focused)) {
      const button = h("button", "event");
      button.type = "button";
      button.dataset.t = String(event.t);
      button.textContent = t(state.lang, event.label);
      button.addEventListener("click", () => {
        state.timeMs = event.t;
        state.playing = false;
        stopPlayback();
        renderFrame();
        writeQuery();
      });
      events.append(button);
    }
  }

  function renderChrome(): void {
    document.documentElement.lang = state.lang;
    document.title = state.lang === "vi" ? "FireTrace — Cháy rừng Việt Nam" : "FireTrace — Vietnam wildfire";
    brandTitle.textContent = t(state.lang, "appTitle");
    brandSub.textContent = t(state.lang, "appSubtitle");
    disclaimer.textContent = `${t(state.lang, "sampleBadge")} · ${t(state.lang, "disclaimer")}`;
    tabIncident.textContent = t(state.lang, "tabIncident");
    tabForecast.textContent = t(state.lang, "tabForecast");
    tabAbout.textContent = t(state.lang, "tabAbout");
    for (const [button, id] of [
      [tabIncident, "incident"],
      [tabForecast, "forecast"],
      [tabAbout, "about"],
    ] as const) {
      button.classList.toggle("active", state.tab === id);
      button.setAttribute("aria-selected", state.tab === id ? "true" : "false");
    }
    langVi.textContent = t(state.lang, "langVi");
    langEn.textContent = t(state.lang, "langEn");
    langGroup.setAttribute("aria-label", t(state.lang, "langGroup"));
    langVi.setAttribute("aria-pressed", state.lang === "vi" ? "true" : "false");
    langEn.setAttribute("aria-pressed", state.lang === "en" ? "true" : "false");
    langVi.classList.toggle("active", state.lang === "vi");
    langEn.classList.toggle("active", state.lang === "en");
    panelToggle.textContent = state.panelOpen ? t(state.lang, "closeLayers") : t(state.lang, "openLayers");
    panel.classList.toggle("open", state.panelOpen);
    domainIncident.textContent = t(state.lang, "domainIncident");
    domainAll.textContent = t(state.lang, "domainFiveYear");
    domainIncident.disabled = !state.focusedId;
    domainIncident.classList.toggle("active", Boolean(state.focusedId));
    domainAll.classList.toggle("active", !state.focusedId);
    const labels: Record<(typeof chartRows)[number]["key"], MessageKey> = {
      areaHa: "chartArea",
      rosMPerH: "chartRos",
      elevM: "chartElev",
    };
    const units: Record<(typeof chartRows)[number]["key"], MessageKey> = {
      areaHa: "chartAreaUnit",
      rosMPerH: "chartRosUnit",
      elevM: "chartElevUnit",
    };
    for (const row of chartRows) {
      row.label.textContent = t(state.lang, labels[row.key]);
      row.unit.textContent = t(state.lang, units[row.key]);
    }
    credit.textContent = t(state.lang, "attribution");
    loading.textContent = t(state.lang, "loadingMap");
    scrub.setAttribute("aria-label", t(state.lang, "statTime"));
    renderPanel();
    renderEvents();
    const fly = flyOnFocus ? (incidentById(state.focusedId)?.camera ?? null) : null;
    flyOnFocus = false;
    renderFrame();
    if (fly) pushMap(fly);
    writeQuery();
  }

  function renderPanel(): void {
    panel.replaceChildren();
    const head = h("div", "panel-head");
    const badge = h("div", "badge", t(state.lang, "sampleBadge"));
    head.append(badge);
    if (state.tab === "incident") {
      const switcher = h("div", "segment");
      switcher.setAttribute("role", "tablist");
      const layersBtn = h("button", state.panel === "layers" ? "segment-btn active" : "segment-btn", t(state.lang, "panelLayers"));
      const detailBtn = h("button", state.panel === "detail" ? "segment-btn active" : "segment-btn", t(state.lang, "panelDetail"));
      layersBtn.type = "button";
      detailBtn.type = "button";
      layersBtn.addEventListener("click", () => {
        state.panel = "layers";
        renderChrome();
      });
      detailBtn.addEventListener("click", () => {
        state.panel = "detail";
        renderChrome();
      });
      switcher.append(layersBtn, detailBtn);
      head.append(switcher);
    }
    panel.append(head);
    const body = h("div", "panel-body");
    if (state.tab === "forecast") body.append(forecastView());
    else if (state.tab === "about") body.append(aboutView());
    else if (state.panel === "layers") body.append(layersView());
    else body.append(detailView());
    panel.append(body);
  }

  function layersView(): HTMLElement {
    const wrap = h("div", "stack");
    wrap.append(modeCard(), flattenCard(), layerCard(), opacityCard(), placesCard(), incidentList());
    return wrap;
  }

  function modeCard(): HTMLElement {
    const card = h("section", "card");
    card.append(h("h2", "card-title", t(state.lang, "modeGroup")));
    const row = h("div", "segment");
    for (const mode of ["satellite", "artistic"] as const) {
      const button = h(
        "button",
        state.mode === mode ? "segment-btn active" : "segment-btn",
        t(state.lang, mode === "satellite" ? "modeSatellite" : "modeArtistic"),
      );
      button.type = "button";
      button.addEventListener("click", () => {
        state.mode = mode;
        if (mode === "artistic") state.flattened = false;
        renderChrome();
      });
      row.append(button);
    }
    card.append(row);
    return card;
  }

  function flattenCard(): HTMLElement {
    const card = h("section", "card");
    const row = h("label", "toggle");
    const input = h("input") as HTMLInputElement;
    input.type = "checkbox";
    input.checked = state.flattened;
    input.addEventListener("change", () => {
      state.flattened = input.checked;
      renderChrome();
    });
    const text = h("span", "toggle-text");
    text.append(h("strong", "", t(state.lang, "flatten")), h("small", "", t(state.lang, "flattenHint")));
    row.append(input, text);
    card.append(row);
    return card;
  }

  function layerCard(): HTMLElement {
    const card = h("section", "card");
    card.append(h("h2", "card-title", t(state.lang, "panelLayers")));
    const keys: { key: keyof LayerVisibility; label: MessageKey }[] = [
      { key: "imagery", label: "layerImagery" },
      { key: "burn", label: "layerBurn" },
      { key: "progression", label: "layerProgress" },
      { key: "front", label: "layerFront" },
      { key: "contours", label: "layerContours" },
      { key: "labels", label: "layerLabels" },
      { key: "hotspots", label: "layerHotspots" },
    ];
    for (const item of keys) {
      const row = h("label", "check");
      const input = h("input") as HTMLInputElement;
      input.type = "checkbox";
      input.checked = state.layers[item.key];
      input.addEventListener("change", () => {
        state.layers = { ...state.layers, [item.key]: input.checked };
        renderFrame();
      });
      row.append(input, h("span", "", t(state.lang, item.label)));
      card.append(row);
    }
    return card;
  }

  function opacityCard(): HTMLElement {
    const card = h("section", "card");
    const label = h("label", "slider-label");
    label.append(h("span", "", t(state.lang, "burnOpacity")));
    const value = h("span", "slider-value", formatNumber(state.lang, state.burnOpacity, 2));
    label.append(value);
    const input = h("input", "slider") as HTMLInputElement;
    input.type = "range";
    input.min = "0.12";
    input.max = "0.72";
    input.step = "0.02";
    input.value = String(state.burnOpacity);
    input.addEventListener("input", () => {
      state.burnOpacity = Number(input.value);
      value.textContent = formatNumber(state.lang, state.burnOpacity, 2);
      renderFrame();
    });
    card.append(label, input);
    return card;
  }

  function placesCard(): HTMLElement {
    const card = h("section", "card");
    card.append(h("h2", "card-title", t(state.lang, "placesTitle")));
    const list = h("div", "place-list");
    for (const place of PLACES) {
      const button = h("button", "place", t(state.lang, place.label));
      button.type = "button";
      button.addEventListener("click", () => {
        if (place.id === "vietnam") {
          focusIncident(null);
          return;
        }
        adapter.flyTo({
          ...place.camera,
          pitch: state.flattened ? 0 : place.camera.pitch,
          bearing: state.flattened ? 0 : place.camera.bearing,
        });
      });
      list.append(button);
    }
    card.append(list);
    return card;
  }

  function incidentList(): HTMLElement {
    const card = h("section", "card");
    card.append(h("h2", "card-title", t(state.lang, "incidentsTitle")));
    for (const incident of INCIDENTS) {
      const button = h("button", incident.id === state.focusedId ? "incident active" : "incident");
      button.type = "button";
      const name = h("strong", "", incident.name[state.lang]);
      const meta = h(
        "span",
        "",
        `${incident.province[state.lang]} · ${formatStamp(state.lang, incident.start)}`,
      );
      button.append(name, meta);
      button.addEventListener("click", () => focusIncident(incident.id));
      card.append(button);
    }
    return card;
  }

  function detailView(): HTMLElement {
    const wrap = h("div", "stack");
    const focused = incidentById(state.focusedId);
    if (!focused) {
      const card = h("section", "card");
      card.append(h("h2", "card-title", t(state.lang, "overviewTitle")));
      card.append(h("p", "prose", t(state.lang, "noSelection")));
      wrap.append(card, incidentList());
      return wrap;
    }
    const card = h("section", "card");
    const back = h("button", "text-btn", t(state.lang, "backToAll"));
    back.type = "button";
    back.addEventListener("click", () => focusIncident(null));
    card.append(back);
    card.append(h("h2", "incident-title", focused.name[state.lang]));
    card.append(h("div", "phase", ""));
    const phase = card.querySelector(".phase");
    if (phase) phase.setAttribute("data-stat", "phase");
    const grid = h("dl", "facts");
    const rows: { key: string; label: MessageKey }[] = [
      { key: "when", label: "statTime" },
      { key: "where", label: "statLocation" },
      { key: "frp", label: "statFrp" },
      { key: "area", label: "statArea" },
      { key: "ros", label: "statRos" },
      { key: "elev", label: "statElev" },
    ];
    for (const row of rows) {
      grid.append(h("dt", "", t(state.lang, row.label)));
      const dd = h("dd", "");
      dd.dataset.stat = row.key;
      grid.append(dd);
    }
    grid.append(h("dt", "", t(state.lang, "statAdmin")));
    grid.append(h("dd", "", `${focused.province[state.lang]} · ${focused.district[state.lang]}`));
    grid.append(h("dt", "", t(state.lang, "statForest")));
    grid.append(h("dd", "", focused.forest[state.lang]));
    grid.append(h("dt", "", t(state.lang, "statWeather")));
    const weather = h("dd", "", focused.weather[state.lang]);
    grid.append(weather);
    card.append(grid);
    card.append(h("p", "fine", `${t(state.lang, "sampleWeatherTag")} · ${t(state.lang, "areaNote")}`));
    card.append(h("p", "fine", focused.note[state.lang]));
    wrap.append(card, imageryCard(), newsCard());
    return wrap;
  }

  function imageryCard(): HTMLElement {
    const card = h("section", "card");
    card.append(h("h2", "card-title", t(state.lang, "imageryTitle")));
    const pair = h("div", "swatches");
    const before = h("div", "swatch swatch-before");
    before.append(h("span", "", t(state.lang, "imageryBefore")));
    const after = h("div", "swatch swatch-after");
    after.append(h("span", "", t(state.lang, "imageryAfter")));
    pair.append(before, after);
    card.append(pair);
    card.append(h("p", "fine", t(state.lang, "imageryStub")));
    return card;
  }

  function newsCard(): HTMLElement {
    const card = h("section", "card");
    card.append(h("h2", "card-title", t(state.lang, "newsTitle")));
    card.append(h("p", "prose", t(state.lang, "newsStub")));
    return card;
  }

  function forecastView(): HTMLElement {
    const wrap = h("div", "stack");
    const card = h("section", "card");
    card.append(h("h2", "card-title", t(state.lang, "forecastTitle")));
    card.append(h("p", "prose", t(state.lang, "forecastBody")));
    const levels = ["forecastLevel1", "forecastLevel2", "forecastLevel3", "forecastLevel4", "forecastLevel5"] as const;
    const list = h("ol", "levels");
    levels.forEach((key, index) => {
      const item = h("li", `level level-${index + 1}`);
      item.append(h("span", "swatch-dot"), h("span", "", t(state.lang, key)));
      list.append(item);
    });
    card.append(list);
    card.append(h("p", "fine", t(state.lang, "forecastNote")));
    wrap.append(card);
    return wrap;
  }

  function aboutView(): HTMLElement {
    const wrap = h("div", "stack");
    const card = h("section", "card");
    card.append(h("h2", "card-title", t(state.lang, "aboutTitle")));
    card.append(h("p", "prose", t(state.lang, "aboutLead")));
    card.append(h("p", "prose", t(state.lang, "aboutEngine")));
    card.append(h("p", "prose", t(state.lang, "aboutWhy")));
    card.append(h("p", "prose", t(state.lang, "aboutBoundary")));
    card.append(h("p", "prose", t(state.lang, "aboutSkipped")));
    card.append(h("p", "prose", t(state.lang, "aboutDisclaimer")));
    wrap.append(card);
    const sources = h("section", "card");
    sources.append(h("h2", "card-title", t(state.lang, "sourcesTitle")));
    for (const source of SOURCE_NOTES) {
      const block = h("div", "source");
      const link = h("a", "source-link", source.title);
      link.href = source.href;
      link.target = "_blank";
      link.rel = "noreferrer";
      block.append(link, h("p", "fine", source.body[state.lang]));
      sources.append(block);
    }
    wrap.append(sources);
    return wrap;
  }

  function focusIncident(id: string | null): void {
    const fromOverview = state.domainEnd - state.domainStart > 40 * 24 * 3_600_000;
    state.focusedId = id;
    const incident = incidentById(id);
    if (incident) {
      state.domainStart = incident.start;
      state.domainEnd = incident.end;
      const inside = state.timeMs >= incident.start && state.timeMs <= incident.end;
      if (fromOverview || !inside) state.timeMs = incident.start + (incident.end - incident.start) * 0.45;
      state.panel = "detail";
      state.tab = "incident";
    } else {
      state.domainStart = RANGE_START;
      state.domainEnd = RANGE_END;
      state.timeMs = clamp(state.timeMs, RANGE_START, RANGE_END);
    }
    flyOnFocus = true;
    if (!incident) {
      renderChrome();
      pushMap({ ...HOME_CAMERA, pitch: state.flattened ? 0 : HOME_CAMERA.pitch });
      flyOnFocus = false;
      return;
    }
    renderChrome();
  }

  function stopPlayback(): void {
    state.playing = false;
    cancelAnimationFrame(raf);
  }

  function startPlayback(): void {
    state.playing = true;
    let last = performance.now();
    const loop = (now: number) => {
      if (!state.playing) return;
      const dt = Math.min(64, now - last);
      last = now;
      const span = state.domainEnd - state.domainStart;
      state.timeMs += (dt / 14000) * state.speed * span;
      if (state.timeMs >= state.domainEnd) state.timeMs = state.domainStart;
      renderFrame();
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
  }

  tabIncident.addEventListener("click", () => {
    state.tab = "incident";
    renderChrome();
  });
  tabForecast.addEventListener("click", () => {
    state.tab = "forecast";
    renderChrome();
  });
  tabAbout.addEventListener("click", () => {
    state.tab = "about";
    renderChrome();
  });
  langVi.addEventListener("click", () => {
    state.lang = "vi";
    renderChrome();
  });
  langEn.addEventListener("click", () => {
    state.lang = "en";
    renderChrome();
  });
  panelToggle.addEventListener("click", () => {
    state.panelOpen = !state.panelOpen;
    renderChrome();
    requestAnimationFrame(() => adapter.resize());
  });
  playBtn.addEventListener("click", () => {
    if (state.playing) {
      stopPlayback();
      renderFrame();
      writeQuery();
    } else {
      startPlayback();
      renderFrame();
    }
  });
  speedBtn.addEventListener("click", () => {
    state.speed = state.speed === 1 ? 2 : state.speed === 2 ? 4 : 1;
    renderFrame();
    writeQuery();
  });
  domainAll.addEventListener("click", () => focusIncident(null));
  domainIncident.addEventListener("click", () => {
    if (state.focusedId) focusIncident(state.focusedId);
  });

  const scrubTo = (clientX: number, width: number, left: number) => {
    const label = 108;
    const x = clientX - left - label;
    const fraction = clamp(x / Math.max(1, width - label), 0, 1);
    state.timeMs = state.domainStart + fraction * (state.domainEnd - state.domainStart);
    state.playing = false;
    stopPlayback();
    renderFrame();
  };
  chartStack.addEventListener("pointerdown", (event) => {
    const rect = chartStack.getBoundingClientRect();
    scrubTo(event.clientX, rect.width, rect.left);
    const move = (ev: PointerEvent) => scrubTo(ev.clientX, rect.width, rect.left);
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      writeQuery();
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  });
  scrub.addEventListener("input", () => {
    const fraction = Number(scrub.value) / 1000;
    state.timeMs = state.domainStart + fraction * (state.domainEnd - state.domainStart);
    state.playing = false;
    stopPlayback();
    renderFrame();
  });
  scrub.addEventListener("change", () => writeQuery());

  window.addEventListener("keydown", (event) => {
    if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
    if (event.code === "Space") {
      event.preventDefault();
      playBtn.click();
    } else if (event.code === "ArrowRight" || event.code === "ArrowLeft") {
      const dir = event.code === "ArrowRight" ? 1 : -1;
      state.timeMs = clamp(
        state.timeMs + dir * 0.02 * (state.domainEnd - state.domainStart),
        state.domainStart,
        state.domainEnd,
      );
      state.playing = false;
      stopPlayback();
      renderFrame();
      writeQuery();
    }
  });

  adapter.onSelectIncident((id) => focusIncident(id));
  adapter.mount(mapNode);
  const ready = adapter.whenReady().then(() => {
    loading.hidden = true;
    renderChrome();
    if (state.playing) startPlayback();
    if (!state.focusedId && !state.flattened) {
      adapter.flyTo({ ...HOME_CAMERA, pitch: state.flattened ? 0 : HOME_CAMERA.pitch });
    }
  });
  window.addEventListener("resize", () => adapter.resize());

  window.__firetrace = {
    ready,
    getState: () => ({ ...state, layers: { ...state.layers } }),
  };

  return { ready };
}

declare global {
  interface Window {
    __firetrace?: {
      ready: Promise<void>;
      getState: () => State;
    };
  }
}
