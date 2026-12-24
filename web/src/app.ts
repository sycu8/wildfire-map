import { byProvince, oncePerFrame } from "./map/render-work.ts";
import { renderFireEvidence, renderHotspotDistance } from "./fire-evidence.ts";
import { pointStatus } from "./incidents/status.ts";
import { forestLayer, type IncidentSummary } from "../../shared/incidents.ts";
import { track } from "./tracking.ts";
import {metric} from "./usage.ts";
import { mountPcccr } from "./pcccr.ts";
import { mountFireNewsPopup } from "./fire-news-popup.ts";
import { mountLocation } from "./location.ts";
import { nearbyZoom, type UserLocation } from "./nearby.ts";
import { caseMapBase, mapCases, ApiError, provinceRecent, fetchFire, loadBundle, type Bundle } from "./api.ts";
import { ARTISTIC_ATTRIBUTION, FIRMS_ACKNOWLEDGEMENT, GIBS_ACKNOWLEDGEMENT, TERRAIN_ATTRIBUTION } from "./attribution.ts";
import { callCardHtml } from "./call114.ts";
import { ARTISTIC_STYLE, FIRE_COLUMN_CAP, isAwsTerrain, isDemoMode, reliefTiles, satelliteView, showsCopernicusDem } from "./config.ts";
import {
  FWI_LEVELS,
  FWI_LEVEL_COLOR,
  FWI_LEVEL_KEY,
  forecastCreditKey,
  parseFwi, peak72,
  type FwiPayload,
} from "./forecast.ts";
import { parseRisk, RISK_BAND_COLOR, type RiskBand, type RiskPayload } from "./risk.ts";
import { THACH_DOI, copy, formatSource, loadLang, saveLang, sourceShown, type CopyKey, type Lang } from "./i18n.ts";
import { pageSlug } from "./slug.ts";
import { activeFirePanel, applyForestFilter, type FirePanel } from "./integrations.ts";
import { loadSpreadFeed, type SpreadFeed } from "./spread/feed.ts";
import { spreadFronts } from "./spread/animate.ts";
import { mapLabel } from "./spread/format.ts";
import { renderSpreadPanel } from "./spread/panel.ts";
import { publishSpread } from "./spread/state.ts";
import type { LayerFlags, MapViewState, WildfireMapAdapter } from "./map/adapter.ts";
import { createWildfireMap, webgl2Available } from "./map/engine.ts";
import { LANDSCAPE_PHONE_MEDIA, PHONE_MEDIA } from "./phone.ts";
import { drawSeries } from "./scene/charts.ts";
import { loadDem, sampleDem, type DemGrid } from "./scene/dem.ts";
import { timeSeries, type Spot } from "./scene/events.ts";
import { tileUrl, tileXY } from "./scene/geo.ts";
import { islandLabel } from "./scene/labels.ts";
import {
  HEAT_LEVELS,
  publicHeatColor,
  heatLevel,
  rawNumber,
  relativeText,
  sureLevel,
  trendOfTimes,
  type HeatLevel,
  type SureLevel,
  type Trend,
} from "./plain.ts";
import { communeLabel, plainAdmin } from "./place.ts";
import {
  centroid,
  filterByCursor,
  isHistory,
  isIsland,
  plainSatellite,
  rangeMillis,
  splitProvinces,
  type FireDetail,
  type FirePoint,
  type Preset,
  type ProvinceFeature,
} from "./parse.ts";

// Centrally governed municipalities in the 1 July 2025 boundary edition.
const CITY_SLUGS_2025 = new Set(["ha-noi", "hai-phong", "hue", "da-nang", "ho-chi-minh", "can-tho"]);

const TOUR_KEY = "firetrace-tour";

const INFO = {
  frp: { body: "infoFrp", label: "infoFrpLabel" },
  detection: { body: "infoDetection", label: "infoDetectionLabel" },
  window: { body: "infoWindow", label: "infoWindowLabel" },
  mode: { body: "infoMode", label: "infoModeLabel" },
  islands: { body: "infoIslands", label: "infoIslandsLabel" },
  fresh: { body: "infoFresh", label: "infoFreshLabel" },
  confidence: { body: "infoConfidence", label: "infoConfidenceLabel" },
  label: { body: "infoLabel", label: "infoLabelLabel" },
  fireLabel: { body: "infoLabel", label: "infoLabelLabel" },
  cover: { body: "infoCover", label: "infoCoverLabel" },
  weather: { body: "infoWeather", label: "infoWeatherLabel" },
  area: { body: "infoArea", label: "infoAreaLabel" },
  susceptibility: { body: "infoSusceptibility", label: "infoSusceptibilityLabel" },
  imagery: { body: "infoImagery", label: "infoImageryLabel" },
  timeline: { body: "infoTimeline", label: "infoTimelineLabel" },
  fwi: { body: "infoFwi", label: "infoFwiLabel" },
  risk: { body: "infoRisk", label: "infoRiskLabel" },
  layers: { body: "infoLayers", label: "infoLayersLabel" },
  compare: { body: "infoCompare", label: "infoCompareLabel" },
  call114: { body: "infoCall114", label: "infoCall114Label" },
  spread: { body: "infoSpread", label: "infoSpreadLabel" },
  spreadSourceDemo: { body: "infoSpreadSourceDemo", label: "infoSpreadSourceLabel" },
  spreadSourceLive: { body: "infoSpreadSourceLive", label: "infoSpreadSourceLabel" },
  spreadIndex: { body: "infoIndex", label: "infoIndexLabel" },
  trend: { body: "infoTrend", label: "infoTrendLabel" },
  verified: { body: "infoVerified", label: "infoVerifiedLabel" },
  builtup: { body: "infoBuiltup", label: "infoBuiltupLabel" },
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
  { target: "[data-tour='risk']", title: "tourRiskTitle", body: "tourRiskBody" },
];

function layerBox(id: keyof LayerFlags, key: CopyKey): string {
  return `<label class="layer"><input type="checkbox" data-layer="${id}" data-testid="layer-${id}" checked /><span data-i18n="${key}"></span></label>`;
}

function infoButton(id: InfoId, testId: boolean): string {
  const spec = INFO[id];
  const test = testId ? ` data-testid="info-${id}"` : "";
  const tour = id === "detection" ? ` data-tour="info"` : "";
  return `<button type="button" class="info" data-info="${id}" data-i18n-aria="${spec.label}" aria-expanded="false" aria-haspopup="dialog"${test}${tour}><span aria-hidden="true">ⓘ</span></button>`;
}

function isAboutPath(): boolean {
  const path = location.pathname.replace(/\/+$/, "") || "/";
  return path === "/about";
}

export function start(root: HTMLElement): void {
  if (isAboutPath()) {
    renderAbout(root);
    return;
  }
  let lang = loadLang();
  let userLocation: UserLocation | null = null;
  let nearbyActive = false;
  let localFires: FirePoint[] = [];
  let renderLocation = () => {};
  let pc:ReturnType<typeof mountPcccr>|undefined;
  let newsPopup: ReturnType<typeof mountFireNewsPopup> | null = null;
  const params = new URLSearchParams(location.search);
  let initialProvince = params.get("province");
  const projectCredits = `<p><a href="/mcp">MCP · ${lang==="vi"?"Hợp tác và tài trợ":"Partnerships"}</a> · <a href="/ban-tin">Bản tin rừng Việt Nam</a> · <a href="/vu-viec">Tra cứu vụ việc</a> · <a href="/ghi-nhan">Gửi ghi nhận</a> · <a href="/theo-doi">Theo dõi địa bàn</a></p><p><a href="https://orangecloud.vn/">Orange Cloud</a> · <a href="https://www.linkedin.com/in/sycule/">Lê Sỹ Cường</a> · <span data-i18n="footerNonprofit"></span></p>`;
  const streetDefault = params.get("legacy3d") !== "1";
  // The legacy 3D adapter owns its render loop and needs state before its first frame.
  const pushMap = streetDefault ? oncePerFrame(drawMap) : drawMap;
  let mode: "satellite" | "artistic" = streetDefault ? "artistic" : "satellite";
  const sourceView = streetDefault && !isDemoMode() && params.get("view")==="sources";
  let preset: Preset = sourceView?"5y":"7d";
  let showSources = sourceView;
  let showSuspected = false;
  let showVerified = false;
  const casesOnly = () => (showVerified || showSources) && !showSuspected;
  const provincePoints = new Map<string, FirePoint[] | null>();
  let cursor = 1;
  let flat = streetDefault;
  let playing = false;
  let playTimer = 0;
  let paradeTimer = 0;
  let paradeStep = 0;
  let demGrid: DemGrid | null = null;
  let panel: FirePanel | null = null;
  let panelMounted = false;
  const layers: LayerFlags = {
    imagery: true,
    burn: true,
    progression: true,
    front: true,
    contours: true,
    labels: true,
    hotspots: true,
    provinces: true,
    spread: !streetDefault,
  };
  let horizonHours: 6 | 12 | 24 = 12;
  let spreadFeed: SpreadFeed = { live: false, attribution: null, run: null, cells: [] };
  let selected: string | null = null;
  let openFire: FirePoint | null = null;
  let fireDetail: FireDetail | null = null;
  let fireNote: "local" | "loading" | "missing" | "ready" = "local";
  let fireToken = 0;
  let collapsed = false;
  const phoneQuery = window.matchMedia(PHONE_MEDIA);
  const compactQuery = window.matchMedia("(max-width: 1024px), (pointer: coarse) and (max-width: 1366px)");
  const compactMap = () => streetDefault && compactQuery.matches;
  let panelSection: "filters" | "provinces" | "detail" = "filters";
  type SheetState = "peek" | "half" | "full";
  let sheetState: SheetState = compactMap() || phoneQuery.matches ? "peek" : "half";
  let sheetDragged = false;
  let dockOpen = false;
  let bundle: Bundle | null = null;
  let cases: IncidentSummary[] = [];
  const casesByProvince = new Map<string, IncidentSummary[]>();
  let casesPhase: "ready" | "loading" | "failed" = "ready";
  let request = 0;
  let live: AbortController | null = null;
  let adapter: WildfireMapAdapter | null = null;
  let queuedFly: { center: [number, number]; zoom: number; level?: boolean } | null = null;
  let moveFocus = false;
  let creditOpen = false;
  let infoKey: InfoId | null = null;
  let infoAnchor: HTMLElement | null = null;
  let tourOpen = false;
  let tourStep = 0;
  let tourBooted = false;
  let peakMode = params.get("forecast")==="72h";
  let forecastOn = peakMode;
  let peak = peak72([]);
  let forecastDay: string | null = null;
  let forecast: FwiPayload | null = null;
  let forecastPhase: "loading" | "missing" | "error" | "ready" = "loading";
  let forecastRequest = 0;
  let riskOn = false;
  let riskDay: string | null = null;
  let risk: RiskPayload | null = null;

  root.innerHTML = `
    <a class="skip" data-testid="skip" href="#map" data-i18n="skip"></a>
    <main class="shell${streetDefault ? (compactMap() ? " simplified home-editorial compact-map" : " simplified home-editorial") : ""}">
      <header class="topbar">
        <div class="brand">
          <h1>
            <picture>
              <source srcset="/brand/wordmark-dark.svg" media="(prefers-color-scheme: dark)" />
              <img class="wordmark" src="/brand/wordmark-light.svg" alt="FireTrace" width="147" height="32" />
            </picture>
          </h1>
          <p class="subtitle" data-i18n="subtitle"></p>${streetDefault ? `<p class="home-identity" data-i18n="homeNonprofit"></p>` : ""}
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
            <button type="button" class="chip" data-preset="3y" data-testid="preset-3y" data-i18n="y3"></button>
            <button type="button" class="chip" data-preset="5y" data-testid="preset-5y" data-i18n="y5"></button>
            ${infoButton("window", true)}
          </div>
          <p class="demo-banner" data-testid="demo-banner" hidden>
            <span class="demo-long" data-i18n="demoLong"></span>
            <span class="demo-short" data-i18n="demoShort"></span>
          </p>
        </div>
        <div class="header-end">
          ${streetDefault ? `<a href="/ghi-nhan" class="compact-report" data-i18n-aria="homeReport"><span aria-hidden="true">＋</span><span data-i18n="shortReport"></span></a>` : ""}
          ${streetDefault ? `<button type="button" class="chip" data-testid="locate-me"></button><button type="button" class="chip" data-testid="clear-location" hidden></button>` : ""}
          <div class="lang" role="group" data-tour="lang" data-i18n-aria="langLabel">
            <button type="button" class="chip" data-lang="vi" data-testid="lang-vi" data-i18n-aria="langVi">VI</button>
            <button type="button" class="chip" data-lang="en" data-testid="lang-en" data-i18n-aria="langEn">EN</button>
          </div>
          ${streetDefault ? `<a class="chip home-articles-link" href="/ban-tin" data-i18n="homeBulletin"></a>` : ""}
          <a class="chip" href="/about" data-testid="about-link" data-i18n="aboutLink"></a>
          ${streetDefault ? `<a href="tel:114" class="chip emergency-compact" data-testid="call-114-compact" data-i18n-aria="call114Title">114</a>` : ""}
          <button type="button" class="chip help" data-testid="help" data-i18n-aria="helpLabel">?</button>
        </div>
      </header>
      ${streetDefault ? `<div class="location-status" data-testid="location-status" hidden><button type="button" class="near-focus" aria-pressed="false" aria-controls="map" disabled><span></span> <strong aria-live="polite"></strong></button><button type="button" class="near-exit" hidden></button></div><section class="nearby-alert" data-testid="nearby-alert" role="alert" hidden><h2></h2><p></p><div><a class="nearby-call" href="tel:114"></a><button type="button" class="chip"></button></div></section>` : ""}
      ${streetDefault ? `<section class="home-hero" aria-labelledby="home-hero-title"><div><p class="home-kicker" data-i18n="homeSources"></p><h2 id="home-hero-title" data-i18n="homeMission"></h2></div><p data-i18n="homeMissionText"></p>
        <a class="home-report" href="/ghi-nhan">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z"/><path d="M9 10h6m-3-3v6"/>
          </svg>
          <span data-i18n="homeReport"></span>
        </a>
      </section>` : ""}
      <p class="stats-fallback" data-testid="stats-fallback" hidden></p>
      <div class="firms-row">
        <p class="firms" data-testid="firms" data-i18n="firms"></p>
        <div class="firms-tools">
          ${infoButton("detection", true)}
          ${infoButton("confidence", true)}
          ${infoButton("label", true)}
        </div>
      </div>
      <p class="disclaimer" data-testid="disclaimer" data-i18n="disclaimer"></p>
      <div class="stage">
        <div id="map" tabindex="-1">
          <p class="map-progress" data-testid="map-progress" role="status" hidden></p>
          <button type="button" class="chip" data-testid="peak-label" hidden style="position:absolute;top:65px;left:50%;transform:translateX(-50%);z-index:5;max-width:70%;height:auto;white-space:normal;background:#102e2b;color:white;padding:7px 12px;line-height:1.4"></button>
          <div class="map-tools">
            <button type="button" class="chip view-toggle phone-only" data-testid="view-toggle" data-i18n="view2d" data-i18n-aria="viewFlatLabel"></button>
          </div>
          <section class="compare compare-collapsed" data-testid="compare">
            <button type="button" class="chip compare-chip" data-testid="compare-toggle" data-i18n="compareChip"></button>
            <div class="compare-body">
              <div class="compare-head">
                <span class="compare-title" data-i18n="compareTitle"></span>
                <span class="compare-tools">
                  ${infoButton("compare", true)}
                  <button type="button" class="compare-close" data-testid="compare-close" data-i18n="close"></button>
                </span>
              </div>
              <div class="compare-frame">
                <img data-testid="compare-before" alt="" />
                <img data-testid="compare-after" alt="" />
              </div>
              <label class="compare-slider">
                <span data-i18n="compareBefore"></span>
                <input data-testid="compare-slider" type="range" min="0" max="100" value="55" />
                <span data-i18n="compareAfter"></span>
              </label>
            </div>
          </section>
          <section class="dock${dockOpen ? "" : " collapsed"}" data-testid="timeline-dock" data-tour="scene-time">
            <button type="button" class="dock-handle" data-testid="dock-handle" data-i18n-aria="dockHandleOpen" aria-expanded="false">
              <span class="grip" aria-hidden="true"></span>
              <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l4 2"/></svg>
              <span data-i18n="timelineShort"></span>
            </button>
            <div class="dock-bar">
              <button type="button" class="chip play-button" data-testid="play" data-i18n="play"></button>
              <button type="button" class="chip" data-testid="fire-tour" data-i18n="fireTour"></button>
              <span data-testid="playhead-label"></span>
              ${infoButton("timeline", true)}
              <button type="button" class="chip" data-testid="dock-toggle" data-i18n="dockToggle"></button>
            </div>
            <div class="dock-charts">
              <figure>
                <figcaption data-i18n="chartHotspots"></figcaption>
                <svg data-testid="chart-hotspots" role="img"></svg>
              </figure>
              <figure>
                <figcaption data-i18n="chartFrp"></figcaption>
                <svg data-testid="chart-frp" role="img"></svg>
              </figure>
              <figure>
                <figcaption data-i18n="chartElev"></figcaption>
                <svg data-testid="chart-elev" role="img"></svg>
              </figure>
            </div>
            <input data-testid="playhead" type="range" min="0" max="100" value="100" aria-labelledby="cursor-name" />
          </section>
        </div>
        <div class="map-credit" data-testid="credit">
          <button type="button" class="credit-toggle" data-testid="credit-toggle" data-i18n-aria="creditLabel" aria-expanded="false">©</button>
          <p class="credit-body" data-testid="credit-body" hidden></p>
        </div>
        <aside id="map-panel" class="panel" data-testid="sheet" data-sheet="peek">
          <div class="panel-actions">
          <strong class="panel-heading"></strong>
          <button type="button" class="sheet-toggle" data-testid="sheet-toggle" data-i18n-aria="sheetDrag">
            <span class="grip" aria-hidden="true"></span>
            <span data-testid="sheet-label" data-i18n="sheetPeek"></span>
          </button>
          <button type="button" class="panel-close" data-i18n-aria="close" data-testid="panel-close">×</button>
          </div>
          <div class="panel-body">
            ${callCardHtml()}
            <p class="checklist-link"><a data-testid="checklist-link" href="/lam-gi" data-i18n="checklistLink"></a></p>
            <div class="summary">
              <p class="fresh">
                <span data-i18n="updated"></span>
                ${infoButton("fresh", true)}
                <time data-testid="updated"></time>
              </p>
              <fieldset class="forest-scope" data-testid="forest-scope">
                <legend data-i18n="forestScope"></legend>
                <label><input type="checkbox" value="all" checked><span data-i18n="allForest"></span></label>
                <label><input type="checkbox" value="suspected"><b aria-hidden="true">?</b><span data-i18n="selectedForest"></span><strong data-count="suspected" aria-hidden="true"></strong></label>
                <label><input type="checkbox" value="source"><b aria-hidden="true"></b><span data-i18n="sourceForest"></span><strong data-count="source" aria-hidden="true"></strong></label>
                <label><input type="checkbox" value="verified"><b aria-hidden="true">✓</b><span data-i18n="verifiedForest"></span><strong data-count="verified" aria-hidden="true"></strong></label>
                <small data-i18n="scopeHint"></small>
                <a class="source-history" href="/?view=sources" data-i18n="sourceHistory"></a>
              </fieldset>
              <small class="point-context" hidden></small>
              <p class="scope-status" data-testid="case-summary" role="status" hidden></p>
              <small data-testid="history-dates" hidden></small>
              <p class="totals">
                <span data-i18n="total"></span> <span class="source-name"></span> <strong data-testid="total"></strong>
                ${infoButton("verified", true)}
                ${infoButton("builtup", true)}
                <span data-testid="total-trend" hidden></span>
                <span data-testid="total-heat" hidden></span>
                ${infoButton("trend", true)}
              </p>
              <div class="pc-stats" hidden></div>
              <p class="notice landcover-note" data-testid="landcover-note" hidden></p>
              <p class="empty" data-testid="empty" hidden></p>
            </div>
            <p class="notice" data-testid="truncation" hidden></p>
            <p class="status" data-testid="status" role="status"></p>
            <section class="detail" data-testid="detail" hidden>
              <div class="detail-head">
                <h2 id="detail-title" tabindex="-1"></h2>
                <button type="button" class="chip" data-testid="detail-close" data-i18n="close"></button>
              </div>
              <p data-testid="detail-metrics"></p>
              <div data-testid="fire-panel" hidden></div>
              <div data-testid="weather-panel"></div>
              <p class="notice" data-testid="historical-note" hidden></p>
              <p><a class="text-link" data-testid="province-page" hidden></a></p>
              <ul data-testid="detail-fires"></ul>
              <section class="fire-card" data-testid="fire-card" hidden>
                <div class="detail-head">
                  <div class="fire-title">
                    <h3 data-testid="fire-label" tabindex="-1"></h3>
                    ${infoButton("fireLabel", false)}
                  </div>
                  <button type="button" class="chip" data-testid="fire-close" data-i18n="fireClose"></button>
                </div>
                <span class="hotspot-distance" data-testid="fire-distance" hidden></span>
                <p class="notice" data-testid="fire-note" hidden></p>
                <div data-testid="fire-evidence"></div>
                <div data-testid="fire-news"></div>
                <dl data-testid="fire-fields"></dl>
                <p class="fire-dive"><a class="chip" data-testid="fire-deep-dive" data-i18n="fireDeepDive" hidden></a></p>
                <details class="tech" data-testid="fire-tech">
                  <summary data-i18n="techDetails"></summary>
                  <div data-testid="fire-tech-body"></div>
                </details>
                <p class="fire-credit" data-testid="fire-observation" hidden></p>
                <p class="fire-credit" data-testid="fire-credit"></p>
              </section>
            </section>
            <div class="slider" data-tour="timeline">
              <div class="slider-label" id="cursor-name">
                <span data-i18n="until"></span>
              </div>
              <input id="cursor" data-testid="cursor" type="range" min="0" max="100" value="100" aria-labelledby="cursor-name" />
              <span data-testid="cursor-label"></span>
              <p class="notice" data-testid="cursor-note" hidden></p>
            </div>
            <div class="legend" data-testid="legend">
              <span class="legend-item"><span class="swatch" style="background:${HEAT_LEVELS.low.color}"></span><span data-i18n="levelLow"></span></span>
              <span class="legend-item"><span class="swatch" style="background:${HEAT_LEVELS.medium.color}"></span><span data-i18n="levelMid"></span></span>
              <span class="legend-item"><span class="swatch pulse" data-testid="glow" style="background:${streetDefault ? publicHeatColor(20) : HEAT_LEVELS.high.color}"></span><span data-i18n="levelHigh"></span></span>
              ${infoButton("frp", true)}
            </div>
            <details class="map-legend-details" data-testid="map-legend-details">
              <summary>
                <span class="legend-item" data-testid="legend-verified"><span class="swatch confirmed" data-testid="verified-swatch"></span><span data-i18n="confirmed"></span></span>
                <span class="legend-toggle" data-i18n="mapLegend"></span>
              </summary>
              <div class="evidence-legend-note">
                <p><b>○</b> <span data-i18n="legendHeat"></span></p>
                <p><b>?</b> <span data-i18n="legendSuspected"></span></p>
                <p><b class="source-mark">◆</b> <span data-i18n="legendSource"></span></p>
                <p><b>✓</b> <span data-i18n="legendVerifiedCase"></span></p>
                <p><span data-i18n="legendLimit"></span> <a href="/vu-viec" data-i18n="legendCases"></a></p>
              </div>
            </details>
            <h2 class="list-title" data-tour="list" data-i18n="list"></h2>
            ${streetDefault ? `<label class="home-search"><span data-i18n="homeSearch"></span><input type="search" data-testid="home-province-search" autocomplete="off" /></label>` : ""}
            <div data-testid="province-list"></div>
            <section class="island-pair" data-testid="island-pair">
              <h2><span data-i18n="islands"></span>${infoButton("islands", true)}</h2>
              <div data-testid="island-buttons"></div>
            </section>
            <details class="advanced-tools">
              <summary data-i18n="advancedTools"></summary>
            <section class="forecast" data-testid="forecast" data-tour="forecast">
              <h2>
                <span data-i18n="forecastTitle"></span>
                ${infoButton("fwi", true)}
              </h2>
              <p class="notice" data-testid="forecast-disclaimer" data-i18n="forecastDisclaimer"></p>
              <div class="forecast-actions" style="display:flex;flex-wrap:wrap;gap:6px">
                <button type="button" class="chip" data-testid="forecast-toggle"></button>
                <button type="button" class="chip" data-testid="peak-toggle"></button>
              </div>
              <div class="forecast-days" data-testid="forecast-days"></div>
              <ul class="fwi-legend" data-testid="fwi-legend"></ul>
              <p class="status" data-testid="forecast-status"></p>
              <p class="forecast-credit" data-testid="forecast-credit" hidden></p>
            </section>
            <section class="forecast" data-testid="risk" data-tour="risk">
              <h2>
                <span data-i18n="riskTitle"></span>
                ${infoButton("risk", true)}
              </h2>
              <p class="notice" data-testid="risk-disclaimer" data-i18n="riskDisclaimer"></p>
              <div class="forecast-actions">
                <button type="button" class="chip" data-testid="risk-toggle"></button>
              </div>
              <div class="forecast-days" data-testid="risk-days"></div>
              <ul class="fwi-legend" data-testid="risk-legend"></ul>
              <p class="status" data-testid="risk-status"></p>
            </section>
            <fieldset class="layers" data-testid="layers">
              <legend><span data-i18n="layers"></span>${infoButton("layers", true)}</legend>
              ${layerBox("imagery", "layerImagery")}
              ${layerBox("burn", "layerBurn")}
              ${layerBox("progression", "layerPath")}
              ${layerBox("front", "layerFront")}
              ${layerBox("contours", "layerContours")}
              ${layerBox("labels", "layerLabels")}
              ${layerBox("hotspots", "layerHotspots")}
              ${layerBox("provinces", "layerProvinces")}
              ${layerBox("spread", "layerSpread")}
              ${infoButton("spread", true)}
            </fieldset>
            </details>
            <details class="sources"${streetDefault ? " hidden" : ""}>
              <summary data-i18n="sources"></summary>
              <ul data-testid="sources"></ul>
              <section class="plain-answer" data-testid="plain-answer">
                <h2>Điểm nhiệt có phải đám cháy đã xác nhận không?</h2>
                <p lang="vi">Không. Điểm nhiệt là chỗ vệ tinh thấy nhiệt, chưa phải đám cháy đã có người kiểm tra.</p>
                <h2 lang="en">Is a hotspot a confirmed fire?</h2>
                <p lang="en">No. A hotspot is a place a satellite saw heat, not a fire someone has checked.</p>
              </section>
              ${streetDefault ? "" : `<footer class="site-footer">${projectCredits}</footer>`}
            </details>
          </div>
        </aside>
      </div>
      ${streetDefault ? `<nav class="home-mobile-nav" data-i18n-aria="homeNav">
        <button type="button" data-home-panel="map" data-testid="home-map">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m3 5 6-2 6 3 6-2v15l-6 2-6-3-6 2zM9 3v15m6-12v15"/></svg>
          <span data-i18n="homeMap"></span>
        </button>
        <button type="button" data-home-panel="filters" data-testid="home-filters" aria-controls="map-panel">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7h4m4 0h10M3 17h10m4 0h4"/><circle cx="9" cy="7" r="2.5"/><circle cx="15" cy="17" r="2.5"/></svg>
          <span data-i18n="forestScope"></span>
        </button>
        <button type="button" data-home-panel="provinces" data-testid="home-provinces" aria-controls="map-panel">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.6"/></svg>
          <span data-i18n="list"></span>
        </button>
        <a href="/ban-tin"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 20a2 2 0 0 1-2-2V7h4m-2 13h14a2 2 0 0 0 2-2V4H7v14a2 2 0 0 1-2 2Zm6-12h6m-6 4h6m-6 4h4"/></svg><span data-i18n="homeBulletin"></span></a>
        <a href="/about"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-9v.2"/></svg><span data-i18n="aboutLink"></span></a>
      </nav>` : ""}
    </main>
    ${streetDefault ? `<section class="home-education" id="home-education" aria-labelledby="home-education-title"><section class="home-news" hidden><div class="home-education-head"><h2 data-i18n="latestForestNews"></h2><a href="/ban-tin" data-i18n="homeReadAll"></a></div><div class="home-news-grid"></div></section><div class="home-education-head"><h2 id="home-education-title" data-i18n="homeEducation"></h2><a href="/bai-viet" data-i18n="homeReadAll"></a></div><div class="home-article-grid"><a href="/bai-viet/mua-chay-rung"><img class="home-art" data-src="/article-covers/mua-chay-rung.webp" alt="" width="960" height="540" loading="lazy" decoding="async"><strong data-i18n="homeArticleSeason"></strong></a><a href="/bai-viet/cach-doc-firetrace"><img class="home-art" data-src="/article-covers/cach-doc-firetrace.webp" alt="" width="960" height="540" loading="lazy" decoding="async"><strong data-i18n="homeArticleMap"></strong></a><a href="/bai-viet/khi-o-gan-chay-rung"><img class="home-art" data-src="/article-covers/khi-o-gan-chay-rung.webp" alt="" width="960" height="540" loading="lazy" decoding="async"><strong data-i18n="homeArticleSafety"></strong></a></div><footer class="home-footer site-footer">${projectCredits}</footer></section>` : ""}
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

  if (streetDefault) {
    const section = root.querySelector<HTMLElement>(".home-education");
    if (section) {
      const loadReading = () => {
        for (const image of section.querySelectorAll<HTMLImageElement>("img[data-src]")) image.src = image.dataset.src!;
        void import("./home-reading.ts").then(m=>m.loadReading(section)).catch(()=>{});
      };
      if ("IntersectionObserver" in window) {
        const observer = new IntersectionObserver(entries=>{
          if (entries.some(entry=>entry.isIntersecting)) { observer.disconnect(); loadReading(); }
        }, {threshold: 0.01});
        observer.observe(section);
      } else loadReading();
    }
  }

  const ui = {
    banner: must<HTMLElement>("[data-testid='demo-banner']"),
    status: must<HTMLElement>("[data-testid='status']"),
    empty: must<HTMLElement>("[data-testid='empty']"),
    notice: must<HTMLElement>("[data-testid='truncation']"),
    updated: must<HTMLTimeElement>("[data-testid='updated']"),
    total: must<HTMLElement>("[data-testid='total']"),
    totalHeat: must<HTMLElement>("[data-testid='total-heat']"),
    totalTrend: must<HTMLElement>("[data-testid='total-trend']"),
    landcoverNote: must<HTMLElement>("[data-testid='landcover-note']"),
    detail: must<HTMLElement>("[data-testid='detail']"),
    detailTitle: must<HTMLElement>("#detail-title"),
    detailMetrics: must<HTMLElement>("[data-testid='detail-metrics']"),
    historical: must<HTMLElement>("[data-testid='historical-note']"),
    detailPage: must<HTMLAnchorElement>("[data-testid='province-page']"),
    detailFires: must<HTMLElement>("[data-testid='detail-fires']"),
    fireEvidence: must<HTMLElement>("[data-testid='fire-evidence']"),
    fireCard: must<HTMLElement>("[data-testid='fire-card']"),
    fireLabel: must<HTMLElement>("[data-testid='fire-label']"),
    fireDistance: must<HTMLElement>("[data-testid='fire-distance']"),
    fireNote: must<HTMLElement>("[data-testid='fire-note']"),
    fireFields: must<HTMLElement>("[data-testid='fire-fields']"),
    fireDeepDive: must<HTMLAnchorElement>("[data-testid='fire-deep-dive']"),
    fireTech: must<HTMLElement>("[data-testid='fire-tech-body']"),
    fireObservation: must<HTMLElement>("[data-testid='fire-observation']"),
    fireNews: must<HTMLElement>("[data-testid='fire-news']"),
    fireCredit: must<HTMLElement>("[data-testid='fire-credit']"),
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
    statsFallback: must<HTMLElement>("[data-testid='stats-fallback']"),
    playhead: must<HTMLInputElement>("[data-testid='playhead']"),
    playheadLabel: must<HTMLElement>("[data-testid='playhead-label']"),
    play: must<HTMLButtonElement>("[data-testid='play']"),
    compareSlider: must<HTMLInputElement>("[data-testid='compare-slider']"),
    compareBefore: must<HTMLImageElement>("[data-testid='compare-before']"),
    compareAfter: must<HTMLImageElement>("[data-testid='compare-after']"),
    chartHotspots: must<SVGSVGElement>("[data-testid='chart-hotspots']"),
    chartFrp: must<SVGSVGElement>("[data-testid='chart-frp']"),
    chartElev: must<SVGSVGElement>("[data-testid='chart-elev']"),
    firePanel: must<HTMLElement>("[data-testid='fire-panel']"),
    weatherPanel: must<HTMLElement>("[data-testid='weather-panel']"),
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
    peakToggle: must<HTMLButtonElement>("[data-testid='peak-toggle']"),
    peakLabel: must<HTMLButtonElement>("[data-testid='peak-label']"),
    forecastToggle: must<HTMLButtonElement>("[data-testid='forecast-toggle']"),
    forecastDays: must<HTMLElement>("[data-testid='forecast-days']"),
    forecastLegend: must<HTMLElement>("[data-testid='fwi-legend']"),
    forecastStatus: must<HTMLElement>("[data-testid='forecast-status']"),
    forecastCredit: must<HTMLElement>("[data-testid='forecast-credit']"),
    riskToggle: must<HTMLButtonElement>("[data-testid='risk-toggle']"),
    riskDays: must<HTMLElement>("[data-testid='risk-days']"),
    riskLegend: must<HTMLElement>("[data-testid='risk-legend']"),
    riskStatus: must<HTMLElement>("[data-testid='risk-status']"),
  };

  const provinceSearch = root.querySelector<HTMLInputElement>("[data-testid=home-province-search]");
  const nearButton = root.querySelector<HTMLButtonElement>(".near-focus");
  const nearExit = root.querySelector<HTMLButtonElement>(".near-exit");
  function setNearby(active: boolean) {
    nearbyActive = active;
    ui.map.toggleAttribute("data-nearby",active);
    nearButton?.setAttribute("aria-pressed", String(active));
    if (nearExit) nearExit.hidden = !active;
  }
  if (nearButton) nearButton.onclick = focusNearby;
  if (nearExit) nearExit.onclick = () => {
    setNearby(false);
    render();
    pushMap();
    nearButton?.focus({preventScroll:true});
  };
  if (streetDefault) renderLocation = mountLocation(root, () => lang, (point, center) => {
    userLocation = point;
    if (openFire) renderHotspotDistance(ui.fireDistance,point,openFire,lang);
    if (!point && nearbyActive) {
      setNearby(false);
      render();
    }
    pushMap();
    if (point && center) flyPoint(point.lon, point.lat, 11);
  },()=>pc,showNearbyPoint,isDemoMode(), points => {
    // The header and the focused map share the same deduplicated 24-hour observations.
    const changed = nearbyActive && (points.length !== localFires.length || points.some((p,i) => {
      const old = localFires[i];
      return p.id !== old.id || p.pc?.key !== old.pc?.key || p.time !== old.time ||
        p.lat !== old.lat || p.lon !== old.lon || p.frp !== old.frp || p.verified !== old.verified;
    }));
    localFires = points;
    if (changed) requestAnimationFrame(() => {
      if (nearbyActive) { render(); pushMap(); }
    });
  });
  applyStatic();
  root.addEventListener("click", onClick);
  ui.cursor.addEventListener("input", () => {
    setNearby(false);
    if (bundle?.truncated) {
      cursor = 1;
      ui.cursor.value = "100";
      return;
    }
    cursor = Number(ui.cursor.value) / 100;
    render();
    pushMap();
  });
  ui.playhead.addEventListener("input", () => {
    setNearby(false);
    if (bundle?.truncated) {
      cursor = 1;
      ui.playhead.value = "100";
      return;
    }
    cursor = Number(ui.playhead.value) / 100;
    ui.cursor.value = ui.playhead.value;
    render();
    pushMap();
  });
  ui.compareSlider.addEventListener("input", () => paintCompare());
  root.addEventListener("change", (event) => {
    const input = event.target;
    if (!(input instanceof HTMLInputElement)) return;
    if (nearbyActive && input.matches(".pc-controls [data-hotspot-source]")) {
      setNearby(false);
      render();
      pushMap();
    }
    if (!input.dataset.layer) return;
    if (input.dataset.layer === "hotspots") setNearby(false);
    const key = input.dataset.layer as keyof LayerFlags;
    if (!(key in layers)) return;
    layers[key] = input.checked;
    render();
    pushMap();
  });
  ui.sheetToggle.addEventListener("pointerdown", onSheetPointerDown);
  ui.sheetToggle.addEventListener("pointermove", onSheetPointerMove);
  ui.sheetToggle.addEventListener("pointerup", onSheetPointerUp);
  ui.sheetToggle.addEventListener("pointercancel", onSheetPointerUp);
  for (const node of [ui.updated, ui.cursorLabel, ui.playheadLabel]) {
    node.classList.add("when");
    node.addEventListener("click", () => toggleWhen(node));
  }

  provinceSearch?.addEventListener("input", () => render());
  const panelBody = must<HTMLElement>(".panel-body");
  const homeTabs = root.querySelectorAll<HTMLButtonElement>("[data-home-panel]");
  function closePanel() {
    setSheet("peek");
    render();
    root.querySelector<HTMLButtonElement>("[data-home-panel=map]")?.focus({ preventScroll: true });
  }
  function scrollPanelTo(target: HTMLElement) {
    panelBody.scrollTop += target.getBoundingClientRect().top - panelBody.getBoundingClientRect().top - 12;
  }
  for (const tab of homeTabs) tab.addEventListener("click", () => {
    const section = tab.dataset.homePanel;
    newsPopup?.hide();
    if (section === "map" || (section === panelSection && sheetState !== "peek")) {
      dockOpen = false;
      closePanel();
      return;
    }
    panelSection = section === "provinces" ? "provinces" : "filters";
    dockOpen = false;
    setSheet("half");
    render();
    if (panelSection === "provinces" && provinceSearch) {
      provinceSearch.focus({ preventScroll: true });
      scrollPanelTo(provinceSearch.closest(".home-search") ?? provinceSearch);
    } else {
      panelBody.scrollTop = 0;
      ui.sheet.querySelector<HTMLInputElement>(".forest-scope input:checked")?.focus({ preventScroll: true });
    }
  });
  must<HTMLButtonElement>(".panel-close").addEventListener("click", closePanel);
  compactQuery.addEventListener("change", () => {
    if (!streetDefault) return;
    root.querySelector(".home-editorial")?.classList.toggle("compact-map", compactMap());
    dockOpen = false;
    if (compactMap() && openFire) {
      panelSection = "detail";
      moveFocus = true;
    }
    setSheet(compactMap() && !openFire ? "peek" : "half");
    render();
  });
  ui.sheetToggle.addEventListener("click", () => {
    if (sheetDragged) {
      sheetDragged = false;
      return;
    }
    if (compactMap()) {
      setSheet(sheetState === "half" ? "full" : "half");
      render();
      return;
    }
    if (!phoneQuery.matches) {
      collapsed = !collapsed;
      ui.sheet.classList.toggle("collapsed", collapsed);
      adapter?.resize();
      render();
      return;
    }
    const order: SheetState[] = ["peek", "half", "full"];
    const index = order.indexOf(sheetState);
    setSheet(order[(index + 1) % order.length]);
    render();
  });
  document.addEventListener("keydown", onKeydown);
  document.addEventListener("click", onDocumentClick);
  const landscapeQuery = window.matchMedia(LANDSCAPE_PHONE_MEDIA);
  landscapeQuery.addEventListener("change", () => {
    if (!landscapeQuery.matches) return;
    dockOpen = false;
    setSheet("peek");
    render();
  });
  window.addEventListener("resize", () => {
    if (!phoneQuery.matches) ui.sheet.style.height = "";
    applySheetOffset();
    if (tourOpen) placeTour(false);
    if (infoKey) placePopover();
    adapter?.resize();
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

  // Keep existing control handlers while moving public map controls off the header.
  if (streetDefault) {
    const controls = document.createElement("div");
    controls.className = "map-layer-control";
    const toggle = document.createElement("button");
    toggle.type = "button"; toggle.className = "layers-toggle";
    toggle.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m2 8 10-5 10 5-10 5zM2 12l10 5 10-5M2 16l10 5 10-5"/></svg><span>Layers</span>'; toggle.setAttribute("aria-label", "Lớp bản đồ / Map layers");
    toggle.setAttribute("aria-expanded", "false");
    const panel = document.createElement("div"); panel.className = "map-layer-panel";
    panel.id = "map-layer-panel"; panel.hidden = true;
    toggle.setAttribute("aria-controls", panel.id);
    for (const selector of ['[data-tour="mode"]', '[data-tour="relief"]']) {
      const group = root.querySelector(selector); if (group) panel.append(group);
    }
    function closeLayers() { panel.hidden = true; toggle.setAttribute("aria-expanded", "false"); }
    toggle.onclick = () => { panel.hidden = !panel.hidden; if(!panel.hidden)metric("layers"); toggle.setAttribute("aria-expanded", String(!panel.hidden)); };
    document.addEventListener("click", event => { if (!controls.contains(event.target as Node)) closeLayers(); });
    controls.addEventListener("keydown", event => { if (event.key === "Escape") { closeLayers(); toggle.focus(); } });
    controls.append(toggle, panel);
    if(!isDemoMode())pc=mountPcccr(ui.map,panel,must<HTMLElement>(".pc-stats"),()=>{if(adapter){render();pushMap()}if(userLocation)renderLocation?.()});
    ui.map.append(controls);
    const locate = root.querySelector<HTMLElement>('[data-testid="locate-me"]');
    if (locate) { locate.classList.add("map-locate-control"); ui.map.append(locate); }
  }
  requestAnimationFrame(() => {
    if (!streetDefault) bootTour();
    void (async () => {
      const satellite = satelliteView();
      const relief = reliefTiles();
      const options = {
        streetDefault,
        satelliteTiles: satellite.tiles,
        satelliteAttribution: satellite.attribution,
        satelliteMaxZoom: satellite.maxZoom,
        artisticStyle: ARTISTIC_STYLE,
        terrainTiles: relief?.tiles ?? null,
        terrainMaxZoom: relief?.maxZoom ?? 6,
      };
      const mounted = await createWildfireMap(options);
      adapter = mounted.adapter;
      try {
        adapter.mount(ui.map);
      } catch (error) {
        if (!streetDefault) throw error;
        console.warn("Falling back to 2D", error);
        try { adapter.destroy(); } catch { /* partial mount */ }
        const fallback = await import("./map/flat-adapter.ts");
        adapter = fallback.createFlatAdapter(options);
        adapter.mount(ui.map);
      }
      render();
      track({ event: "map_view" });
      newsPopup = streetDefault ? mountFireNewsPopup(ui.map, () => lang, () => Boolean(bundle?.demo),()=>pc?.current()) : null;
      if (newsPopup) adapter.onHoverFire?.((fire, point, pinned, choices) => {
        if (compactMap() && !pinned) return;
        if (fire && pinned) {
          if (!fire.incidentId && !choices?.length) track({ event: "hotspot_click", click_source: "map" });
          preparePoint();
        }
        newsPopup?.show(fire,point,pinned,choices);
      });
      adapter.onSelectProvince((code) => {
        setNearby(false);
        newsPopup?.hide();
        if (selected !== code) clearFire();
        selected = code;
        moveFocus = true;
        revealSelection();
        const province = selectedProvince();
        if (province) fly(province);
        render();
        if (province) track({ event: "province_view", province_code: province.code, view_source: "panel" });
        pushMap();
      });
      adapter.onSelectFire?.((fire) => {
        if(fire.incidentId){location.href="/vu-viec/"+fire.incidentId;return;}
        track({ event: "hotspot_click", click_source: "map" });
        if (fire.provinceCode) selected = fire.provinceCode;
        moveFocus = true;
        revealSelection();
        const points = bundle?.fires ?? [];
        const verified = bundle?.verified ?? [];
        const atPoint = (item: FirePoint) =>
          item.lon === fire.lon && item.lat === fire.lat && item.provinceCode === fire.provinceCode;
        const byId = fire.id
          ? points.find(item => item.id === fire.id) ?? verified.find(item => item.id === fire.id)
          : undefined;
        const match = byId ?? points.find(atPoint) ?? verified.find(atPoint);
        if (match) chooseFire(match);
        else {
          flyPoint(fire.lon, fire.lat, 9.6);
          render();
        }
        pushMap();
      });
      if (queuedFly) adapter.flyTo(queuedFly);
      queuedFly = null;
      pushMap();
    })();
  });

  const scope = must<HTMLFieldSetElement>("[data-testid='forest-scope']");
  scope.hidden = isDemoMode();
  const allHotspots = scope.querySelector<HTMLInputElement>('[value="all"]')!;
  const suspected = scope.querySelector<HTMLInputElement>('[value="suspected"]')!;
  const verified = scope.querySelector<HTMLInputElement>('[value="verified"]')!;
  const sourceBox = scope.querySelector<HTMLInputElement>('[value="source"]')!;
  sourceBox.checked = showSources;
  let shortScope = { suspected: false, source:false, verified: false };
  function syncScope() {
    const history = isHistory(preset) && !isDemoMode();
    if (history && !suspected.checked && !verified.checked && !sourceBox.checked) suspected.checked = sourceBox.checked = verified.checked = true;
    showSources = sourceBox.checked;
    scope.querySelector<HTMLElement>(".source-history")!.hidden = preset==="5y" && showSources && casesOnly() && !verified.checked;
    showSuspected = suspected.checked;
    showVerified = verified.checked;
    allHotspots.closest("label")!.hidden = history;
    allHotspots.disabled = history;
    allHotspots.checked = !history && !showSuspected && !showVerified && !showSources;
    suspected.disabled = history && !showVerified && !showSources;
    sourceBox.disabled = history && !showVerified && !showSuspected;
    verified.disabled = history && !showSuspected && !showSources;
    scope.querySelector("small")!.dataset.i18n = history ? "historyScopeHint" : "scopeHint";
  }
  syncScope();
  scope.addEventListener("change", (event) => {
    setNearby(false);
    if (event.target === allHotspots) suspected.checked = sourceBox.checked = verified.checked = false;
    syncScope();
    layers.hotspots = true;
    must<HTMLInputElement>("[data-layer='hotspots']").checked = true;
    cursor = 1;
    ui.cursor.value = "100";
    playing = false;
    window.clearInterval(playTimer);
    bundle = null;
    clearFire();
    newsPopup?.hide();
    void reload();
  });
  void reload();
  void loadForecast();
  if (!streetDefault) void loadRisk();
  if (!streetDefault) void loadDem()
    .then((grid) => {
      demGrid = grid;
      render();
    })
    .catch(() => undefined);

  function text(key: CopyKey): string {
    return copy[lang][key];
  }

  function builtUpKm(): number {
    const km = bundle?.meta.builtUpKm;
    return km != null && km > 0 ? km : 5;
  }

  function phrase(key: CopyKey): string {
    return text(key).replaceAll("{km}", String(builtUpKm()));
  }

  function setStatus(key: "loading" | "updating" | "error" | "errorRange" | "dataMismatch" | null): void {
    if (key == null) {
      delete ui.status.dataset.key;
      ui.status.textContent = "";
      return;
    }
    ui.status.dataset.key = key;
    ui.status.textContent = text(key);
  }

  function applyStatic(): void {
    renderLocation();
    document.documentElement.lang = lang;
    document.title = text("pageTitle");
    for (const code of ["vi", "en"] as const) {
      document.querySelector(`meta[name='description'][lang='${code}']`)?.setAttribute("content", copy[code].pageDescription);
      document.querySelector(`meta[property='og:description'][lang='${code}']`)?.setAttribute("content", copy[code].pageDescription);
      document.querySelector(`meta[name='twitter:description'][lang='${code}']`)?.setAttribute("content", copy[code].pageDescription);
    }
    for (const node of root.querySelectorAll<HTMLElement>("[data-i18n]")) {
      const key = node.dataset.i18n as CopyKey | undefined;
      if (key && key in copy.vi && node.textContent !== phrase(key)) node.textContent = phrase(key);
    }
    for (const node of root.querySelectorAll<HTMLElement>("[data-i18n-aria]")) {
      const key = node.dataset.i18nAria as CopyKey | undefined;
      if (key && key in copy.vi) node.setAttribute("aria-label", phrase(key));
    }
    const mapLabel = text("mapLabel");
    ui.map.setAttribute("aria-label", mapLabel);
    for (const canvas of ui.map.querySelectorAll("canvas")) canvas.setAttribute("aria-label", mapLabel);
    ui.sheet.setAttribute("aria-label", text("panelLabel"));
  }

  function inconsistentTotals(data: Bundle): boolean {
    if (data.demo) return false;
    return (data.statsLive && data.stats.totalCount !== (data.combinedTotal??data.total)) ||
      !!(data.mapPoints && data.mapPoints.length !== data.total) ||
      !!(data.truncated && data.heat && data.heat.reduce((n, cell) => n + cell.count, 0) !== data.total);
  }

  function applyBundle(next: Bundle, token: number): void {
    if (token !== request) return;
    bundle = next;
    if (initialProvince && !next.demo) {
      const province = next.provinces.find((item) => item.code === initialProvince);
      if (province) {
        initialProvince = null;
        selected = province.code;
        revealSelection();
        fly(province);
      }
    }
    ui.banner.hidden = !next.demo;
    if (inconsistentTotals(next)) {
      ui.status.dataset.state = "error";
      setStatus("dataMismatch");
    } else if (!next.demo && (!next.statsLive || !next.metaLive || (next.truncated && !next.heat && !next.mapPoints))) {
      ui.status.dataset.state = "updating";
      setStatus("updating");
    } else {
      ui.status.dataset.state = "";
      setStatus(null);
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
    peak = peak72(forecast?.days??[]);
    if (!forecastDay) forecastDay = forecast?.days.find((day) => day.available)?.day ?? forecast?.days[0]?.day ?? null;
    render();
    pushMap();
  }

  async function loadRisk(): Promise<void> {
    try {
      const response = await fetch("/api/risk");
      if (!response.ok) risk = null;
      else risk = parseRisk(await response.json());
    } catch {
      risk = null;
    }
    if (!riskDay) riskDay = risk?.days.find((day) => day.available)?.day ?? risk?.days[0]?.day ?? null;
    render();
    pushMap();
  }

  function refreshRecent(){
    if(!document.hidden&&unified()&&bundle?.cutoff&&Date.now()-bundle.cutoff>=300000&&!playing&&cursor===1&&ui.status.dataset.state!=="loading")void reload();
  }
  window.setInterval(refreshRecent,60000);
  function refreshWindow(){
    if(document.hidden)return;
    if(peak.dates[0]!==peak72([]).dates[0]){
      peak=peak72(forecast?.days??[]);
      render();pushMap();void loadForecast();
    }
  }
  window.setInterval(refreshWindow,60000);
  document.addEventListener("visibilitychange",refreshWindow);
  document.addEventListener("visibilitychange",refreshRecent);
  async function reload(): Promise<void> {
    live?.abort();
    provincePoints.clear();
    const controller = new AbortController();
    live = controller;
    const token = ++request;
    ui.status.dataset.state = "loading";
    setStatus("loading");
    cases = [];
    casesPhase = "ready";
    if (showSuspected || showSources || showVerified) {
      casesPhase = "loading";
      void mapCases(preset, showSuspected, showVerified, controller.signal, showSources).then(items => {
        if (token !== request) return;
        cases = items;
        casesPhase = "ready";
        render();
        pushMap();
        const province=selectedProvince();
        if(province && (showSources||showVerified) && !openFire)fly(province);
      }).catch(() => {
        if (token !== request) return;
        casesPhase = "failed";
        render();
      });
    }
    if (token > 1 && (showSuspected || showSources || showVerified || !bundle)) { render(); pushMap(); }
    try {
      const next = casesOnly() ? await caseMapBase(preset, controller.signal) : await loadBundle(
        preset,
        isDemoMode(),
        cursor,
        (updated) => applyBundle(updated, token),
        controller.signal,
        showSuspected,
        streetDefault || showSuspected,
      );
      if (token !== request) return;
      if (next.truncated) {
        cursor = 1;
        ui.cursor.value = "100";
      }
      applyBundle(next, token);
      if (!streetDefault) void loadSpreadFeed(controller.signal).then((feed) => {
        if (token !== request) return;
        spreadFeed = feed;
        render();
        pushMap();
      });
    } catch (error) {
      if (token !== request || controller.signal.aborted) return;
      bundle = null;
      ui.banner.hidden = true;
      ui.status.dataset.state = "error";
      setStatus(error instanceof ApiError && error.status === 400 ? "errorRange" : "error");
      render();
      pushMap();
    }
  }

  function cursorRange(): { fromMs: number; toMs: number } {
    const range = rangeMillis(preset, unified()?bundle?.cutoff:undefined);
    return range;
  }

  function unified(){
    return !!pc && !!bundle && !bundle.demo && (preset==="24h"||preset==="7d"||preset==="30d") &&
      !showSuspected&&!showVerified&&!showSources;
  }

  function baseFires(): FirePoint[] {
    if (!bundle) return [];
    const range = cursorRange();
    return applyForestFilter(!bundle.demo && cursor >= 0.999 ? bundle.fires : filterByCursor(bundle.fires, range.fromMs, range.toMs, cursor));
  }

  function visibleFires():FirePoint[]{
    if (nearbyActive) return localFires;
    const base=baseFires();
    if(!unified()||!pc||!bundle)return base;
    if(!layers.hotspots)return [];
    const range=rangeMillis(preset,bundle.cutoff);
    const raw=bundle.mapPoints?bundle.mapPoints.map(f=>({...f,confidence:"",satellite:f.satellite??"",time:f.time??""})):base;
    return pc.union(raw,range.fromMs,range.fromMs+(range.toMs-range.fromMs)*cursor,bundle.passes);
  }

  function sumFrp(values: (number | null)[]): number | null {
    const known = values.filter((value): value is number => value != null);
    if (!known.length) return null;
    return known.reduce((sum, value) => sum + value, 0);
  }

  function peakFrp(values: (number | null)[]): number | null {
    let peak: number | null = null;
    for (const value of values) {
      if (value == null || !Number.isFinite(value)) continue;
      if (peak == null || value > peak) peak = value;
    }
    return peak;
  }

  function creditLine(): string {
    const view = satelliteView();
    const imagery = view.kind === "gibs" ? `${text("gibsLead")} ${view.attribution}` : view.attribution;
    if (mode === "satellite") return imagery;
    if (streetDefault && ui.map.dataset.engine === "flat") return "© OpenStreetMap contributors · ODbL 1.0";
    if (streetDefault && ui.map.dataset.basemapFallback !== "satellite") return "© OpenStreetMap contributors · OpenFreeMap · OpenMapTiles";
    return `${text("artisticLead")} ${imagery}`;
  }

  /** The baked SRTM grid is drawn whenever real relief is on, even where Copernicus patches refine it. */
  function bakedGridShown(relief: ReturnType<typeof reliefTiles>): boolean {
    return isAwsTerrain(relief) || showsCopernicusDem(relief);
  }

  function mapCredit(): string {
    const base = creditLine();
    const terrain =
      mode === "satellite" && !flat && bakedGridShown(reliefTiles()) ? ` ${text("terrainLead")} ${TERRAIN_ATTRIBUTION}` : "";
    const spread = layers.spread !== false ? ` ${text("spreadCredit")}` : "";
    return `${base}${terrain}${spread}`;
  }

  function reliefLine(): string | null {
    const relief = reliefTiles();
    if (!relief) return text("reliefOff");
    if (relief.synthetic) return text("reliefDemo");
    if (flat) return text("terrainFlat");
    if (mode !== "satellite") return null;
    if (bakedGridShown(relief)) return `${text("terrainLead")} ${TERRAIN_ATTRIBUTION}`;
    return text("reliefLive");
  }

  function visibleCases() {
    if (nearbyActive) return [];
    if (cursor >= 0.999) return cases;
    const {fromMs, toMs} = cursorRange();
    const cutoff = fromMs + (toMs - fromMs) * cursor;
    return cases.filter(item => Date.parse(item.observed_from) <= cutoff);
  }

  function metrics(code: string, fires: FirePoint[]) {
    const heat = heatMetrics(code, fires);
    const local = casesByProvince.get(code) ?? [];
    const confirmed = local.filter(item => forestLayer(item)==="verified").length;
    const sourced = local.filter(item => forestLayer(item)==="source").length;
    const pending = local.length - confirmed - sourced;
    const parts: string[] = [];
    if (heat.count && !casesOnly()) parts.push(heat.count + " " + pointsLabel(heat.count));
    if (pending) parts.push("? " + pending);
    if (sourced) parts.push("◆ " + sourced);
    if (confirmed) parts.push("✓ " + confirmed);
    const label = local.length ? parts.join(" · ") : casesOnly() ? "0 " + text("casesUnit") :
      heat.count + " " + pointsLabel(heat.count ?? 0);
    return { count: local.length ? (heat.count ?? 0) + local.length : heat.count, label, frp: heat.frp, heatCount: heat.count };
  }

  function heatMetrics(code: string, fires: FirePoint[]): { count: number | null; frp: number | null } {
    const statsDown = Boolean(bundle && !bundle.demo && !bundle.statsLive);
    if (!unified() && bundle && !bundle.demo && bundle.statsLive && (bundle.truncated || cursor >= 0.999)) {
      const row = bundle.stats.provinces.find((item) => item.code === code);
      if (row && (row.frpMax != null || !row.count || bundle.truncated)) return { count: row.count, frp: row.frpMax };
      if (row) return { count: row.count, frp: peakFrp(fires.filter(fire => fire.provinceCode === code).map(fire => fire.frp)) };
    }
    const rows = fires.filter((fire) => fire.provinceCode === code);
    const peak = peakFrp(rows.map((fire) => fire.frp));
    if (!unified() && statsDown && rows.length === 0) return { count: null, frp: null };
    return { count: rows.length, frp: peak };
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
    const activeCases = visibleCases();
    casesByProvince.clear();
    for (const item of activeCases) {
      const local = casesByProvince.get(item.province_code) ?? [];
      local.push(item);
      casesByProvince.set(item.province_code, local);
    }
    const groups = byProvince(fires);
    const summaries = new Map<string, ReturnType<typeof metrics>>();
    const summary = (code: string) => {
      const cached = summaries.get(code);
      if (cached) return cached;
      const value = metrics(code, groups.get(code) ?? []);
      summaries.set(code, value);
      return value;
    };
    const provinceRow = (p: ProvinceFeature) => row(p, groups.get(p.code) ?? [], max, summary(p.code));
    const ranked = [...main].sort(
      (a, b) => (summary(b.code).count ?? 0) - (summary(a.code).count ?? 0),
    );
    const counts = [...ranked, ...islands].map((item) => summary(item.code).count ?? 0);
    const max = Math.max(1, ...counts);
    const wholeWindow = Boolean(bundle && !bundle.demo && bundle.statsLive && (bundle.truncated || cursor >= 0.999));
    const totalCount = nearbyActive || unified() ? fires.length : wholeWindow && bundle ? bundle.stats.totalCount : bundle?.truncated ? bundle.total : fires.length;
    const totalFrp =
      !nearbyActive && wholeWindow && bundle && bundle.stats.totalFrp != null
        ? bundle.stats.totalFrp
        : sumFrp(fires.map((fire) => fire.frp));
    const shownCount = bundle?.mapPoints?.length ?? bundle?.fires.length ?? 0;
    const fullCount = bundle?.total ?? shownCount;
    const drawingHeat = Boolean(bundle?.truncated && bundle.heat?.length);
    const drawingColumns = Boolean(
      drawingHeat &&
        bundle?.heat &&
        bundle.heat.length <= FIRE_COLUMN_CAP &&
        !flat &&
        mode === "satellite" &&
        reliefTiles(),
    );

    applyStatic();
    const statusKey = ui.status.dataset.key;
    if (statusKey === "dataMismatch" || statusKey === "loading" || statusKey === "updating" || statusKey === "error" || statusKey === "errorRange") {
      ui.status.textContent = text(statusKey);
    }
    for (const button of root.querySelectorAll<HTMLButtonElement>("[data-mode]")) {
      button.setAttribute("aria-pressed", String(button.dataset.mode === mode));
    }
    for (const button of root.querySelectorAll<HTMLButtonElement>("[data-preset]")) {
      button.setAttribute("aria-pressed", String(button.dataset.preset === preset));
    }
    for (const button of root.querySelectorAll<HTMLButtonElement>("[data-lang]")) {
      button.setAttribute("aria-pressed", String(button.dataset.lang === lang));
    }
    const canRelief = adapter ? adapter.hasRelief() : streetDefault || webgl2Available();
    const simplified = streetDefault;
    const flatButton = root.querySelector<HTMLButtonElement>("[data-testid='flat']");
    const raised = canRelief && !flat;
    if (flatButton) {
      flatButton.disabled = !canRelief;
      flatButton.title = canRelief ? "" : text("reliefOff");
      flatButton.setAttribute("aria-pressed", String(raised));
      flatButton.textContent = raised ? text("flatAction") : text("reliefAction");
      flatButton.setAttribute("aria-label", raised ? text("reliefPressed") : text("flatPressed"));
    }
    const viewToggle = root.querySelector<HTMLButtonElement>("[data-testid='view-toggle']");
    if (viewToggle) {
      viewToggle.disabled = !canRelief;
      viewToggle.setAttribute("aria-pressed", String(raised));
      viewToggle.textContent = text(streetDefault ? (raised ? "view2d" : "view3d") : (raised ? "view3d" : "view2d"));
      viewToggle.setAttribute("aria-label", streetDefault ? (raised ? text("viewFlatLabel") : text("viewReliefLabel")) : (raised ? text("viewReliefLabel") : text("viewFlatLabel")));
    }

    if (simplified) {
      const show = (selector: string, visible: boolean) => {
        for (const el of root.querySelectorAll<HTMLElement>(selector)) el.hidden = !visible;
      };
      show(".compare", false); // Only verified before/after images in the selected fire card.
      show("[data-testid='play']", isHistory(preset));
      show("[data-testid='fire-tour']", false);
      show("[data-testid='layer-contours']", raised);
      show("label:has([data-testid='layer-contours'])", raised);
      show("[data-testid='flat']", canRelief);
      show("[data-testid='view-toggle']", false);
      show("[data-testid='lang-vi']", lang !== "vi");
      show("[data-testid='lang-en']", lang !== "en");
    }
    ui.creditBody.textContent = mapCredit();
    ui.creditBody.hidden = !creditOpen;
    ui.creditToggle.setAttribute("aria-expanded", String(creditOpen));
    const updatedAt = bundle?.meta.lastFirmsSuccess ?? null;
    showWhen(ui.updated, updatedAt);
    ui.updated.dateTime = updatedAt ?? "";
    const statsDown = Boolean(bundle && !bundle.demo && !bundle.statsLive);
    must<HTMLElement>(".totals [data-i18n='total']").textContent = text(showSuspected ? "suspectPoints" : "total");
    ui.total.closest("p")!.hidden = casesOnly();
    must<HTMLElement>(".source-name").textContent=unified()?"·":streetDefault&&!bundle?.demo?"FIRMS ·":"";
    ui.updated.closest<HTMLElement>(".fresh")!.hidden = casesOnly();
    must<HTMLElement>("[data-testid='legend']").hidden = casesOnly();
    must<HTMLElement>("[data-testid='map-legend-details']").hidden = false;
    const caseSummary = must<HTMLElement>("[data-testid='case-summary']");
    const scopedCases = selected ? casesByProvince.get(selected)??[] : activeCases;
    const nVerified = scopedCases.filter(c => forestLayer(c)==="verified").length;
    const nSource = scopedCases.filter(c => forestLayer(c)==="source").length;
    if(casesOnly()){
      const note=must<HTMLElement>(".firms");
      if(showSources){
        const mark=document.createElement("b");mark.className="source-mark";mark.textContent="◆ ";
        const count=casesPhase==="ready"?String(nSource):"…";
        note.replaceChildren(mark,count+(lang==="vi"?" hồ sơ theo nguồn · Vị trí tham khảo":" source-reviewed cases · Reference locations"));
      }else note.textContent="✓ "+text("verifiedForest");
    }
    const nPending = scopedCases.length - nVerified - nSource;
    const nHeat = selected ? summary(selected).heatCount : totalCount;
    for (const [key,enabled,n] of [["source",showSources,nSource],["verified",showVerified,nVerified],["suspected",showSuspected,nPending+(nHeat??0)]] as const) {
      const counter=scope.querySelector<HTMLElement>('[data-count="'+key+'"]')!;
      counter.hidden=!enabled;
      counter.textContent=casesPhase!=="ready" || key==="suspected" && (!bundle || nHeat==null) ? "—" : String(n);
    }
    const messages = [];
    const context=must<HTMLElement>(".point-context");
    context.hidden=!streetDefault||!!bundle?.demo;
    context.textContent=nearbyActive ? (lang==="vi"?"Trong bán kính 5 km":"Within 5 km") : [
      casesOnly()?(lang==="vi"?"Hồ sơ công khai":"Public cases"):
        (showSuspected?(lang==="vi"?"FIRMS và hồ sơ công khai":"FIRMS and public cases"):
        (unified()?"":"FIRMS")),
      !casesOnly()&&(unified()?fires.length:fullCount)>40?(lang==="vi"?"Bấm cụm số để xem các điểm nhiệt.":"Tap a count to explore hotspots."):""
    ].filter(Boolean).join(" · ");
    if (casesPhase === "failed") messages.push(text("casesFailed"));
    else if (casesPhase === "loading") messages.push(text("loadingCases"));
    else {
      if (nPending) messages.push("? " + text("suspectCases") + " · " + nPending);
      if (showSources) messages.push("◆ " + text("sourceForest") + " · " + nSource);
      if (showVerified) messages.push(nVerified || showSources ? "✓ " + text("verifiedForest") + " · " + nVerified : text("noVerified"));
    }
    caseSummary.hidden = !messages.length;
    const area=selectedProvince();
    caseSummary.textContent = (area && casesPhase==="ready" && messages.length ? (lang==="vi"?area.nameVi:area.nameEn)+" · " : "") + messages.join(" · ");
    ui.total.textContent = !bundle || (!unified() && statsDown && totalCount === 0) ? "—" : String(totalCount);
    const dates = must<HTMLElement>("[data-testid='history-dates']");
    dates.hidden = !bundle || bundle.demo || !isHistory(preset);
    dates.textContent = !dates.hidden && bundle ? `${bundle.from} – ${bundle.to} (UTC)` : "";
    const level = heatLevel(totalFrp);
    ui.totalHeat.hidden = streetDefault || level == null;
    ui.totalHeat.replaceChildren(level ? levelChip(level) : "");
    const trend = bundle && !bundle.truncated ? trendOfTimes(fires.map((fire) => fire.time)) : null;
    ui.totalTrend.hidden = trend == null;
    ui.totalTrend.replaceChildren(trend ? trendIcon(trend) : "");
    const coverPending = Boolean(bundle?.landcoverPending && !bundle.demo);
    ui.landcoverNote.hidden = !coverPending;
    ui.landcoverNote.textContent = coverPending ? text("landcoverPending") : "";
    ui.empty.textContent = unified()&&(!layers.hotspots||pc?.disabled())?
      (lang==="vi"?"Bật lớp PCCCR hoặc FIRMS để xem điểm nhiệt.":"Enable PCCCR or FIRMS to see hotspots."):text("empty");
    const currentMap = preset === "24h" || preset === "7d" || preset === "30d";
    ui.empty.hidden = nearbyActive || casesOnly() || casesPhase !== "ready" || activeCases.length > 0 || !((currentMap || showSuspected) && bundle && ui.status.dataset.state === "" && totalCount === 0);
    const scrub = !bundle?.truncated && !casesOnly();
    ui.cursor.disabled = !scrub;
    ui.playhead.disabled = !scrub;
    ui.play.disabled = !scrub;
    if (streetDefault) ui.playhead.disabled = !scrub;
    ui.cursorNote.hidden = scrub || casesOnly();
    ui.cursorNote.textContent = scrub ? "" : text("cursorOff");
    ui.play.textContent = playing ? text("pause") : text("play");
    const paradeButton = root.querySelector<HTMLButtonElement>("[data-testid='fire-tour']");
    if (paradeButton) paradeButton.setAttribute("aria-pressed", String(paradeTimer !== 0));
    const countedBySpot = preset === "5y" && bundle?.stats.totalsFrom === "detections";
    const progress=must<HTMLElement>("[data-testid='map-progress']");
    const partial=streetDefault&&bundle?.truncated&&shownCount!==fullCount&&!casesOnly();
    progress.hidden=!partial;
    progress.textContent=partial?((bundle?.partialMap||bundle?.mapPoints?(lang==="vi"?"Tải chưa đủ":"Incomplete"):(lang==="vi"?"Đang tải":"Loading"))+" · "+shownCount+"/"+fullCount+(lang==="vi"?" điểm":" points")):"";
    ui.statsFallback.hidden = !countedBySpot;
    ui.statsFallback.textContent = countedBySpot ? text("fallbackTotals") : "";
    if (drawingColumns) {
      ui.notice.hidden = false;
      ui.notice.textContent = text("showingColumns").replaceAll("{total}", String(fullCount));
    } else if (bundle?.truncated && drawingHeat) {
      ui.notice.hidden = false;
      ui.notice.textContent = text("showingHeat").replaceAll("{total}", String(fullCount));
    } else if (bundle?.truncated && shownCount !== fullCount) {
      ui.notice.hidden = false;
      ui.notice.textContent = text("showingDots")
        .replaceAll("{shown}", String(shownCount))
        .replaceAll("{total}", String(fullCount));
    } else {
      ui.notice.hidden = true;
      ui.notice.textContent = "";
    }
    const sheetLabel = root.querySelector<HTMLElement>("[data-testid='sheet-label']");
    if (sheetLabel) {
      const sheetKey = sheetState === "half" ? "sheetHalf" : sheetState === "full" ? "sheetFull" : "sheetPeek";
      sheetLabel.textContent = compactMap() ? text(sheetState === "full" ? "shrinkPanel" : "expandPanel") : text(sheetKey);
      if (compactMap()) ui.sheetToggle.setAttribute("aria-label", sheetLabel.textContent);
    }
    ui.sheet.dataset.sheet = sheetState;
    ui.sheetToggle.setAttribute("aria-expanded", String(compactMap() ? sheetState === "full" : sheetState !== "peek"));
    if (compactMap()) {
      const title = text(panelSection === "filters" ? "forestScope" : panelSection === "provinces" ? "list" : "panelLabel");
      must<HTMLElement>(".panel-heading").textContent = title;
      ui.sheet.setAttribute("aria-label", title);
    }
    const activeTab = sheetState === "peek" || panelSection === "detail" ? "map" : panelSection;
    for (const tab of homeTabs) {
      const active = tab.dataset.homePanel === activeTab;
      tab.setAttribute("aria-pressed", String(active));
      if (tab.dataset.homePanel !== "map") tab.setAttribute("aria-expanded", String(active));
    }
    applySheetOffset();
    const dock = root.querySelector<HTMLElement>("[data-testid='timeline-dock']");
    if (dock) dock.hidden = nearbyActive || (streetDefault && !scrub);
    dock?.classList.toggle("collapsed", !dockOpen);
    const dockButton = root.querySelector<HTMLButtonElement>("[data-testid='dock-toggle']");
    if (dockButton) {
      dockButton.textContent = streetDefault ? (lang === "vi" ? (dockOpen ? "Ẩn thống kê" : "Thống kê") : (dockOpen ? "Hide statistics" : "Statistics")) : dockOpen ? text("dockHide") : text("dockToggle");
      dockButton.setAttribute("aria-expanded", String(dockOpen));
    }
    const dockHandle = root.querySelector<HTMLButtonElement>("[data-testid='dock-handle']");
    if (dockHandle) {
      dockHandle.setAttribute("aria-expanded", String(dockOpen));
      dockHandle.setAttribute("aria-label", dockOpen ? text("dockHandle") : text("dockHandleOpen"));
    }

    const range = cursorRange();
    const cut = new Date(range.fromMs + (range.toMs - range.fromMs) * cursor).toISOString();
    showWhen(ui.cursorLabel, cut);
    showWhen(ui.playheadLabel, cut);
    const fullCut = formatStamp(cut, lang);
    ui.cursor.setAttribute("aria-valuetext", fullCut);
    ui.playhead.value = String(Math.round(cursor * 100));
    ui.playhead.setAttribute("aria-valuetext", fullCut);
    ui.playhead.setAttribute("aria-label", text("until"));
    paintCharts();
    if (!streetDefault) paintCompare();
    syncPanel(fires);

    if (streetDefault) {
      const query = (provinceSearch?.value ?? "").trim().toLocaleLowerCase();
      const active = ranked.filter(p => query ? `${p.nameVi} ${p.nameEn}`.toLocaleLowerCase().includes(query) : (summary(p.code).count ?? 0) > 0 || p.code === selected);
      ui.list.replaceChildren(...active.map(provinceRow));
      const listTitle = root.querySelector<HTMLElement>(".list-title");
      if (listTitle) listTitle.hidden = active.length === 0;
    } else ui.list.replaceChildren(...ranked.map(provinceRow));
    const listedIslands = streetDefault ? islands.filter(p => (summary(p.code).count ?? 0) > 0 || p.code === selected) : islands;
    ui.islands.replaceChildren(...listedIslands.map(provinceRow));
    const islandPair = root.querySelector<HTMLElement>("[data-testid='island-pair']");
    if (islandPair) islandPair.hidden = listedIslands.length === 0;
    renderDetail(fires);
    syncSpread(fires);
    if (!streetDefault) renderSources();
    renderForecast();
    if (streetDefault) {
      const available = forecastPhase === "ready" && Boolean(forecast?.days.some(day => day.available));
      const section = root.querySelector<HTMLElement>("[data-testid='forecast']");
      if (section) section.hidden = !available;
      const advanced = root.querySelector<HTMLElement>(".advanced-tools");
      if (advanced) advanced.hidden = !available && !raised;
    } else renderRisk();
    syncInfo();
    if (tourOpen) paintTour(false);

    if (focusedCode && !(compactMap() && moveFocus)) {
      root.querySelector<HTMLElement>(`[data-code="${CSS.escape(focusedCode)}"]`)?.focus();
    } else if (moveFocus && selected && !tourOpen && !infoKey) {
      const target = compactMap() && openFire && !ui.fireCard.hidden ? ui.fireLabel : ui.detailTitle;
      target.focus({ preventScroll: compactMap() });
      if (compactMap()) scrollPanelTo(target);
      moveFocus = false;
    }
  }

  function syncForecastUrl(){
    const url=new URL(location.href);
    if(peakMode&&forecastOn)url.searchParams.set("forecast","72h");
    else url.searchParams.delete("forecast");
    if(url.href!==location.href)window.history.replaceState(window.history.state,"",url.href);
  }

  function forecastCells(): { lon: number; lat: number; level: "low" | "moderate" | "high" | "very_high" | "extreme" }[] | null {
    if (!forecastOn || !forecast) return null;
    if (peakMode) return peak.cells.length?peak.cells:null;
    const day = forecast.days.find((item) => item.day === forecastDay) ?? forecast.days.find((item) => item.available);
    if (!day?.available) return null;
    return day.cells.map((cell) => ({ lon: cell.lon, lat: cell.lat, level: cell.level }));
  }

  function renderForecast(): void {
    const days = forecast?.days ?? [];
    const selectedDay = days.find((day) => day.day === forecastDay) ?? days.find((day) => day.available) ?? null;
    const ready = days.some((day) => day.available);
    const active=peakMode&&forecastOn;
    const dismiss=lang==="vi"?"Tắt dự báo":"Turn off forecast";
    const range=peak.dates.map(date=>formatForecastDay(date,lang)).join(" · ");
    const explanation=lang==="vi"?"FWI cao nhất trong ba mốc 12 giờ trưa (giờ Việt Nam). Chỉ hiện ô đủ ba mốc.":"Maximum FWI at three local noons (UTC+7). Only complete cells are shown.";
    const missing=lang==="vi"?"Chưa đủ dữ liệu dự báo 72 giờ":"Incomplete 72-hour forecast";
    ui.peakToggle.textContent=lang==="vi"?"Nguy cơ 72 giờ":"72h outlook";
    ui.peakToggle.disabled=!peak.cells.length&&!active;
    ui.peakToggle.title=peak.cells.length?explanation:missing;
    ui.peakToggle.setAttribute("aria-pressed",String(active));
    ui.peakLabel.hidden=!forecastOn;
    ui.peakLabel.style.display=forecastOn?"block":"none";
    ui.peakLabel.textContent=active?(peak.cells.length?(lang==="vi"?"FWI cao nhất · 72 giờ":"72h peak FWI"):missing)
      :selectedDay?"FWI · "+formatForecastDay(selectedDay.day,lang):"FWI";
    ui.peakLabel.setAttribute("aria-label",dismiss);
    ui.peakLabel.title=active?range+" · "+explanation:dismiss;
    if(active&&peak.cells.length){
      const line=document.createElement("small");
      line.style.display="block";
      line.textContent=range+" · 12:00 VN";
      ui.peakLabel.append(line);
      const scale=document.createElement("small");
      scale.style.cssText="display:flex;align-items:center;justify-content:center;gap:3px";
      scale.append(lang==="vi"?"Thấp ":"Low ");
      for(const level of FWI_LEVELS){
        const dot=document.createElement("i");
        dot.style.cssText="width:13px;height:9px;border:1px solid #fff8;background:"+FWI_LEVEL_COLOR[level];
        scale.append(dot);
      }
      scale.append(lang==="vi"?" Cao":" High");ui.peakLabel.append(scale);
    }
    const close=document.createElement("span");
    close.style.cssText="display:block;border-top:1px solid #ffffff55;margin-top:4px;padding-top:4px;font-weight:700;color:white";
    close.textContent="× "+dismiss;
    ui.peakLabel.append(close);
    ui.forecastToggle.disabled = !ready;
    ui.forecastToggle.setAttribute("aria-pressed", String(!peakMode && forecastOn && ready));
    ui.forecastToggle.textContent = !peakMode && forecastOn ? text("forecastHide") : text("forecastShow");
    ui.forecastDays.replaceChildren(
      ...days.map((day) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "chip";
        button.dataset.forecastDay = day.day;
        button.disabled = !day.available;
        button.setAttribute("aria-pressed", String(!peakMode && forecastOn && day.day === selectedDay?.day));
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
    if(active){
      ui.forecastStatus.textContent=peak.cells.length?range+" · "+explanation+(peak.spinUp?" "+text("forecastSpin"):""):missing;
      ui.forecastStatus.dataset.state=peak.cells.length?"":"missing";
    }
    ui.forecastCredit.hidden = !ready;
    ui.forecastCredit.textContent = ready ? text(forecastCreditKey(active?"ecmwf_ifs":selectedDay?.source ?? null)) : "";
  }

  function riskCells(): { lon: number; lat: number; band: RiskBand }[] | null {
    if (!riskOn || !risk) return null;
    const day = risk.days.find((item) => item.day === riskDay) ?? risk.days.find((item) => item.available);
    if (!day?.available) return null;
    return day.cells.map((cell) => ({ lon: cell.lon, lat: cell.lat, band: cell.band }));
  }

  function renderRisk(): void {
    const days = risk?.days ?? [];
    const selectedDay = days.find((day) => day.day === riskDay) ?? days.find((day) => day.available) ?? null;
    const ready = days.some((day) => day.available);
    ui.riskToggle.disabled = !ready;
    ui.riskToggle.setAttribute("aria-pressed", String(riskOn && ready));
    ui.riskToggle.textContent = riskOn ? text("riskHide") : text("riskShow");
    ui.riskDays.replaceChildren(
      ...days.map((day) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "chip";
        button.dataset.riskDay = day.day;
        button.disabled = !day.available;
        button.setAttribute("aria-pressed", String(riskOn && day.day === selectedDay?.day));
        button.textContent = formatForecastDay(day.day, lang);
        return button;
      }),
    );
    const labels = risk?.levels ?? [];
    ui.riskLegend.replaceChildren(
      ...([1, 2, 3, 4, 5] as const).map((band) => {
        const item = document.createElement("li");
        const swatch = document.createElement("span");
        swatch.className = "fwi-swatch";
        swatch.style.background = RISK_BAND_COLOR[band];
        const label = document.createElement("span");
        const named = labels.find((level) => level.band === band);
        label.textContent = named ? (lang === "vi" ? named.label_vi : named.label_en) : String(band);
        item.append(swatch, label);
        return item;
      }),
    );
    ui.riskStatus.textContent = !risk || risk.status !== "ok" || !ready ? text("riskMissing") : "";
  }


  function showWhen(node: HTMLElement, iso: string | null): void {
    const full = formatStamp(iso, lang);
    const short = iso ? relativeText(iso, lang) ?? full : full;
    node.title = full;
    node.dataset.short = short;
    node.dataset.fullText = full;
    node.textContent = node.dataset.full === "1" ? full : short;
  }

  function toggleWhen(node: HTMLElement): void {
    if (!node.dataset.fullText) return;
    node.dataset.full = node.dataset.full === "1" ? "0" : "1";
    node.textContent = node.dataset.full === "1" ? node.dataset.fullText ?? "" : node.dataset.short ?? "";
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
    dot.style.background = streetDefault && level === "high" ? publicHeatColor(20) : HEAT_LEVELS[level].color;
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

  function provinceTrend(code: string, fires: FirePoint[]): Trend | null {
    if (!bundle || bundle.truncated) return null;
    return trendOfTimes(fires.filter((fire) => fire.provinceCode === code).map((fire) => fire.time));
  }

  function fireField(key: string, label: CopyKey, value: string, info?: InfoId, title?: string): HTMLDivElement {
    const row = document.createElement("div");
    row.className = "fire-field";
    const term = document.createElement("dt");
    term.className = "fire-k";
    const name = document.createElement("span");
    name.textContent = text(label);
    term.append(name);
    if (info) term.append(infoElement(info));
    const cell = document.createElement("dd");
    cell.dataset.testid = `fire-${key}`;
    cell.textContent = value;
    if (title) {
      cell.title = title;
      cell.classList.add("when");
      cell.dataset.short = value;
      cell.dataset.fullText = title;
      cell.addEventListener("click", () => toggleWhen(cell));
    }
    row.append(term, cell);
    return row;
  }

  function pointsLabel(count: number): string {
    return count === 1 ? text("point") : text("points");
  }

  function row(province: ProvinceFeature, fires: FirePoint[], max: number, value: ReturnType<typeof metrics>): HTMLButtonElement {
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
    if (value.count == null) {
      meta.textContent = "—";
    } else {
      meta.append(document.createTextNode(value.label));
      const level = heatLevel(value.frp);
      if (level) meta.append(levelChip(level));
      const trend = provinceTrend(province.code, fires);
      if (trend) meta.append(trendIcon(trend));
    }
    const track = document.createElement("span");
    track.className = "bar-track";
    const bar = document.createElement("span");
    bar.style.width = value.count == null ? "0%" : `${Math.round((value.count / max) * 100)}%`;
    track.append(bar);
    button.append(name, meta, track);
    button.addEventListener("click", () => choose(province));
    return button;
  }

  function syncSpread(fires: FirePoint[]): void {
    const range = cursorRange();
    const next = {
      enabled: layers.spread !== false,
      demo: bundle?.demo === true,
      lang,
      horizonHours,
      cursor,
      fromMs: range.fromMs,
      toMs: range.toMs,
      selected,
      cells: spreadFeed.cells,
      live: spreadFeed.live,
      run: spreadFeed.run,
      label: "",
      fires: fires
        .filter((fire) => Number.isFinite(Date.parse(fire.time)))
        .map((fire) => ({
          lon: fire.lon,
          lat: fire.lat,
          time: Date.parse(fire.time),
          frp: fire.frp,
          provinceCode: fire.provinceCode,
        })),
    };
    const front = spreadFronts(next)[0];
    next.label = front ? mapLabel(front.simulated, text("spreadDemo"), text("spreadEstimate")) : "";
    publishSpread(next);
    if (!streetDefault) renderSpreadPanel(ui.weatherPanel, copy[lang]);
  }

  function renderDetail(fires: FirePoint[]): void {
    const province = selectedProvince();
    ui.detail.hidden = !province;
    if (!province) {
      ui.detailTitle.textContent = "";
      ui.detailMetrics.textContent = "";
      ui.detailPage.hidden = true;
      ui.detailPage.removeAttribute("href");
      ui.detailFires.replaceChildren();
      ui.fireCard.hidden = true;
      renderHistorical(null);
      return;
    }
    const value = metrics(province.code, fires);
    ui.detailTitle.textContent = lang === "vi" ? province.nameVi : province.nameEn;
    ui.detailPage.hidden = false;
    ui.detailPage.href = `/tinh/${pageSlug(province)}`;
    ui.detailPage.textContent = isIsland(province) ? text("zonePage") : text(CITY_SLUGS_2025.has(pageSlug(province)) ? "cityPage" : "provincePage");
    ui.detailMetrics.replaceChildren();
    ui.detailMetrics.hidden = streetDefault && value.count == null;
    if (value.count == null) {
      ui.detailMetrics.textContent = "—";
    } else {
      ui.detailMetrics.append(document.createTextNode(value.label));
      const level = heatLevel(value.frp);
      if (level) ui.detailMetrics.append(levelChip(level));
      const trend = provinceTrend(province.code, fires);
      if (trend) ui.detailMetrics.append(trendIcon(trend));
    }
    renderHistorical(province.code);
    const localPoints = provincePoints.get(province.code);
    const recent = (unified()?fires:(localPoints ?? fires))
      .filter((fire) => fire.provinceCode === province.code)
      .slice()
      .sort((a, b) => Date.parse(b.time) - Date.parse(a.time))
      .slice(0, 5);
    ui.detailFires.replaceChildren(
      ...recent.map((fire) => {
        const item = document.createElement("li");
        const button = document.createElement("button");
        button.type = "button";
        button.className = "fire-link";
        button.dataset.testid = "fire-link";
        const when = document.createElement("span");
        when.className = "when";
        const full = formatStamp(fire.time, lang);
        when.textContent = relativeText(fire.time, lang) ?? full;
        when.title = full;
        button.append(when);
        if(fire.pc)button.append(" · PCCCR · VT "+fire.pc.satellite);
        const level = heatLevel(fire.frp);
        if (level) button.append(levelChip(level));
        const sure = sureLevel(fire.confidence);
        if (sure) {
          const certainty = document.createElement("span");
          certainty.className = "sure";
          certainty.textContent = `${text("sensorConfidence")}: ${text(sureKey(sure))}`;
          button.append(certainty);
        }
        const evidence = document.createElement("span");
        const hasReport = fire.verified || bundle?.verified?.some(point => point.id && point.id === fire.id);
        evidence.className = hasReport ? "report-badge" : "report-status";
        evidence.textContent = `${hasReport ? "▪ " : ""}${text(hasReport ? "confirmed" : "noLinkedReport")}`;
        button.append(evidence);
        button.addEventListener("click", () => {
          track({ event: "hotspot_click", click_source: "list" });
          chooseFire(fire);
        });
        item.append(button);
        return item;
      }),
    );
    for (const item of casesByProvince.get(province.code) ?? []) {
      const li = document.createElement("li");
      const link = document.createElement("a");
      link.href = "/vu-viec/" + encodeURIComponent(item.id);
      link.className = "case-link";
      link.textContent = (forestLayer(item)==="verified" ? "✓ " + text("verifiedForest") : forestLayer(item)==="source" ? "◆ "+text("sourceForest") : "? " + text("selectedForest")) + " · " + item.title;
      li.append(link);
      ui.detailFires.append(li);
    }
    if (!unified() && bundle?.truncated && recent.length < Math.min(5, value.heatCount ?? 5)) {
      const code = province.code;
      const version = request;
      if (!provincePoints.has(code)) {
        provincePoints.set(code, null);
        void provinceRecent(preset, code, showSuspected, live?.signal).then(points => {
          if (version !== request) return;
          provincePoints.set(code, points);
          if (selected === code) renderDetail(visibleFires());
        }).catch(() => {
          if (version !== request) return;
          provincePoints.set(code, []);
          if (selected === code) renderDetail(visibleFires());
        });
      }
      if (!recent.length) {
        const hint = document.createElement("li");
        hint.textContent = localPoints ? text("error") : text("loading");
        ui.detailFires.append(hint);
      }
    }
    renderFire(localPoints ? [...fires, ...localPoints] : fires);
  }

  function renderHistorical(code: string | null): void {
    if (streetDefault || code !== "14") {
      ui.historical.hidden = true;
      ui.historical.replaceChildren();
      return;
    }
    ui.historical.hidden = false;
    const title = document.createElement("strong");
    title.textContent = text("fireHistory");
    const link = document.createElement("a");
    link.href = THACH_DOI;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = THACH_DOI;
    ui.historical.replaceChildren(title, document.createTextNode(` ${text("fireHistoryBody")} `), link);
  }

  function clearFire(): void {
    openFire = null;
    ui.fireEvidence.replaceChildren();
    fireDetail = null;
    fireNote = "local";
    fireToken += 1;
  }

  function prepareNearbyWindow() {
    preparePoint();
    if (paradeTimer) toggleParade();
    playing = false;
    window.clearInterval(playTimer);
    const reset = preset !== "24h" || !allHotspots.checked || !bundle;
    preset = "24h";
    suspected.checked = sourceBox.checked = verified.checked = false;
    syncScope();
    layers.hotspots = true;
    must<HTMLInputElement>("[data-layer='hotspots']").checked = true;
    cursor = 1;
    ui.cursor.value = "100";
    clearFire();
    newsPopup?.hide();
    if (reset) {
      bundle = null;
      return reload();
    }
  }

  function focusNearby() {
    const point = userLocation;
    if (!point) return;
    metric("local");
    initialProvince = selected = null;
    moveFocus = dockOpen = false;
    void prepareNearbyWindow();
    flat = true;
    pc?.enableBoth();
    setNearby(true);
    render();
    pushMap();
    adapter?.resize();
    flyPoint(point.lon, point.lat, nearbyZoom(point.lat, ui.map.clientWidth, ui.map.clientHeight), true);
  }

  async function showNearbyPoint(fire:FirePoint) {
    track({ event: "hotspot_click", click_source: "nearby" });
    setNearby(false);
    const loading = prepareNearbyWindow();
    if (loading) {
      const token=request;
      await loading;
      if(token!==request || !userLocation)return;
    }
    if(pc){pc.showNearby(fire.pc);render();pushMap();}
    flyPoint(fire.lon,fire.lat,12);
    newsPopup?.show(fire,{x:0,y:0},true);
  }

  function preparePoint() {
    if (!compactMap()) return;
    moveFocus = false;
    dockOpen = false;
    clearFire();
    if (sheetState !== "peek") {
      setSheet("peek");
      render();
    }
  }

  function chooseFire(fire: FirePoint): void {
    if ((compactMap() || fire.pc) && newsPopup) {
      preparePoint();
      flyPoint(fire.lon, fire.lat, 11);
      newsPopup.show(fire, {x:0,y:0}, true);
      return;
    }
    openFire = fire;
    if (compactMap()) {
      panelSection = "detail";
      moveFocus = true;
    }
    fireDetail = null;
    collapsed = false;
    ui.sheet.classList.remove("collapsed");
    const id = fire.id?.trim();
    if (id && !id.startsWith("ft_h_") && bundle && !bundle.demo) {
      fireNote = "loading";
      const token = ++fireToken;
      void fetchFire(id).then((detail) => {
        if (token !== fireToken) return;
        fireDetail = detail;
        fireNote = detail ? "ready" : "missing";
        render();
        adapter?.resize();
        flyPoint(fire.lon, fire.lat, 11);
      }).catch(() => {
        if (token !== fireToken) return;
        fireNote = "missing"; render();
      });
    } else {
      fireNote = "local";
      fireToken += 1;
    }
    render();
    adapter?.resize();
    flyPoint(fire.lon, fire.lat, 11);
  }

  function blank(value: string | null | undefined): string {
    return value && value.trim() ? value : text("noData");
  }

  function renderFire(fires: FirePoint[]): void {
    const fire = openFire && [...fires, ...(bundle?.verified ?? [])].some((item) => sameFire(item, openFire as FirePoint)) ? openFire : null;
    if (!fire) {
      if (openFire) clearFire();
      ui.fireCard.hidden = true;
      ui.sheet.classList.remove("fire-open");
      return;
    }
    ui.fireCard.hidden = false;
    renderHotspotDistance(ui.fireDistance,userLocation,fire,lang);
    ui.sheet.classList.add("fire-open");
    const detail = fireDetail && fire.id && fireDetail.id === fire.id ? fireDetail : null;
    const fromApi = lang === "vi" ? detail?.labelVi : detail?.labelEn;
    const label = streetDefault && (fire.verified || detail?.news.length) ? (lang === "vi" ? "Điểm nhiệt có tin liên quan" : "Hotspot with related reports") : streetDefault && fire.label === "likely_fire" ? text("suspectedFire") : fire.label === "agricultural_burning" ? "" : fromApi || localLabel(fire.label, lang);
    ui.fireLabel.textContent = pointStatus(fire,lang).symbol + " " + pointStatus(fire,lang).label + (label ? " · " + label : "");
    ui.fireNote.hidden = fireNote !== "loading" && (streetDefault || fireNote !== "missing");
    ui.fireNote.textContent = fireNote === "loading" ? text("loading") : fireNote === "missing" ? text("fireMissing") : "";
    const province = selectedProvince();
    const commune = communeLabel(lang, detail?.communeVi, detail?.communeEn);
    const oldUnit = lang === "vi" ? plainAdmin(detail?.districtVi) : detail?.districtEn;
    const legacyDistrict = oldUnit ? null : detail?.district;
    const provinceName = lang === "vi" ? detail?.provinceNameVi || province?.nameVi : detail?.provinceNameEn || province?.nameEn;
    const historicalDistrict = oldUnit || legacyDistrict;
    const place = [commune, provinceName].filter(Boolean).join(", ") +
      (historicalDistrict ? ` (${lang === "vi" ? "địa danh trước sắp xếp" : "former district"}: ${historicalDistrict})` : "");
    const lat = detail && Number.isFinite(detail.displayLat) ? detail.displayLat : round4(fire.lat);
    const lon = detail && Number.isFinite(detail.displayLon) ? detail.displayLon : round4(fire.lon);
    const seenAt = detail?.timeUtc7 || fire.time;
    const fullWhen = formatStamp(seenAt, lang);
    const shortWhen = relativeText(seenAt, lang) ?? fullWhen;
    const sure = sureLevel(detail?.confidence || fire.confidence);
    const level = heatLevel(detail?.frp ?? fire.frp);
    const fields: HTMLDivElement[] = [
      ...(!streetDefault || Number.isFinite(Date.parse(seenAt)) ? [fireField("time", "fireTime", shortWhen, undefined, fullWhen)] : []),
      ...(!streetDefault || place ? [fireField("place", "firePlace", blank(place))] : []),
    ];
    if (sure) fields.push(fireField("confidence", "fireConfidence", text(sureKey(sure)), "confidence"));
    if (level) {
      const heat = fireField("heat-level", "fireHeat", "", "frp");
      heat.querySelector("dd")?.replaceChildren(levelChip(level));
      fields.push(heat);
    }
    const forest = lang === "vi" ? detail?.forestVi : detail?.forestEn;
    if (!streetDefault || forest?.trim()) fields.push(fireField("forest", "fireForest", blank(forest), "cover"));
    const susceptibility = susceptibilityLine(detail);
    if ((!streetDefault && (fire.provinceCode === "14" || detail?.susceptibility)) || (streetDefault && susceptibility !== text("noData"))) {
      fields.push(fireField("susceptibility", "fireSusceptibility", susceptibility, "susceptibility"));
    }
    const weather = weatherLine(detail);
    if (!streetDefault || weather !== text("noData")) fields.push(fireField("weather", "fireWeather", weather, "weather"));
    if (!streetDefault || detail) {
      const hectares = detail?.burnedAreaHa;
      const area = hectares != null && hectares >= 0 ? `${hectares.toLocaleString(lang === "vi" ? "vi-VN" : "en-GB")} ha` : text(streetDefault ? "fireAreaUnknown" : "noData");
      fields.push(fireField("area", "fireArea", area, "area"));
    }
    ui.fireFields.replaceChildren(...fields);
    renderFireEvidence(ui.fireEvidence, fire, detail, lang, bundle?.demo ? "demo" : fireNote === "loading" ? "loading" : detail ? "ready" : "missing");
    ui.fireDeepDive.hidden = !detail?.verifiedFireId;
    const tech = root.querySelector<HTMLElement>("[data-testid='fire-tech']");
    if (tech) tech.hidden = streetDefault;
    if (detail?.verifiedFireId) ui.fireDeepDive.href = `/fire/${detail.verifiedFireId}`;
    else ui.fireDeepDive.removeAttribute("href");
    const techRows: { key: CopyKey; value: string; testId: string }[] = [
      { key: "techFrp", value: rawNumber(detail?.frp ?? fire.frp) ?? text("noData"), testId: "fire-heat" },
      { key: "techConfidence", value: blank(detail?.confidence || fire.confidence), testId: "fire-confidence-raw" },
      { key: "techSensor", value: blank(detail?.sensor || plainSatellite(fire.satellite)), testId: "fire-sensor" },
      {
        key: "techCoords",
        value: Number.isFinite(lat) && Number.isFinite(lon) ? `${lat}, ${lon}` : text("noData"),
        testId: "fire-coords",
      },
      { key: "techUtc", value: blank(detail?.timeUtc || fire.time), testId: "fire-time-utc" },
      { key: "techLocal", value: blank(detail?.timeUtc7), testId: "fire-time-local" },
    ];
    ui.fireTech.replaceChildren(
      ...techRows.map((row) => {
        const line = document.createElement("p");
        line.className = "tech-row";
        const name = document.createElement("span");
        name.textContent = text(row.key);
        const value = document.createElement("span");
        value.dataset.testid = row.testId;
        value.textContent = row.value;
        line.append(name, value);
        return line;
      }),
    );
    // A GIBS thumbnail can load successfully yet contain only black/no-data pixels.
    // Report actual detection metadata instead of presenting an unverified image pair.
    const sensor = detail?.sensor?.trim() || plainSatellite(fire.satellite);
    ui.fireObservation.hidden = !bundle || bundle.demo || !sensor || !Number.isFinite(Date.parse(seenAt));
    ui.fireObservation.replaceChildren();
    if (!ui.fireObservation.hidden) {
      const source = document.createElement("a");
      source.href = "https://earthdata.nasa.gov/firms";
      source.target = "_blank";
      source.rel = "noopener noreferrer";
      source.textContent = "NASA FIRMS";
      ui.fireObservation.append(
        document.createTextNode(lang === "vi" ? "Nguồn quan sát điểm nhiệt: " : "Hotspot observation source: "),
        source,
        document.createTextNode(` · ${sensor}. ` + (lang === "vi"
          ? "Điểm nhiệt không tự xác nhận cháy rừng."
          : "A hotspot alone does not confirm a forest fire.")),
      );
    }
    ui.fireNews.hidden = streetDefault && !detail?.news.length;
    if (!ui.fireNews.hidden) renderNews(detail);
    const credit = weather !== text("noData") ? detail?.powerAttribution || detail?.weather?.attribution : null;
    ui.fireCredit.textContent = credit || "";
    ui.fireCredit.hidden = !credit;
  }

  function susceptibilityLine(detail: FireDetail | null): string {
    const type = lang === "vi" ? detail?.susceptibility?.typeVi : detail?.susceptibility?.typeEn;
    return type || text("noData");
  }

  function weatherLine(detail: FireDetail | null): string {
    const weather = detail?.weather;
    if (!weather) return text("noData");
    const parts: string[] = [];
    if (weather.tempC != null) parts.push(`${weather.tempC}°C`);
    if (weather.rhPct != null) parts.push(`${text("fireHum")} ${weather.rhPct}%`);
    if (weather.windMs != null) parts.push(`${text("fireWind")} ${Math.round(weather.windMs * 3.6)} km/h`);
    if (weather.precipMm != null) parts.push(`${text("fireRain")} ${weather.precipMm} mm`);
    return parts.length ? parts.join(" · ") : text("noData");
  }

  function renderNews(detail: FireDetail | null): void {
    const title = document.createElement("p");
    title.append(document.createTextNode(streetDefault ? (lang === "vi" ? "Bài báo liên quan" : "Related reports") : `${text("fireNews")} `));
    if (!streetDefault) title.append(infoElement("verified"));
    if (!detail?.news.length) {
      const empty = document.createElement("p");
      empty.dataset.testid = "fire-news-empty";
      empty.textContent = text("noData");
      ui.fireNews.replaceChildren(title, empty);
      return;
    }
    const list = document.createElement("ul");
    for (const item of detail.news) {
      const li = document.createElement("li");
      const link = document.createElement("a");
      link.href = item.url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = item.summary;
      const meta = document.createElement("span");
      const when = item.publishedAt ? relativeText(item.publishedAt, lang) : null;
      const bits = [item.sourceName, when].filter(Boolean);
      meta.textContent = bits.join(" · ");
      if (bits.length) li.append(link, document.createTextNode(" · "), meta);
      else li.append(link);
      list.append(li);
    }
    ui.fireNews.replaceChildren(title, list);
  }

  function infoElement(id: InfoId): HTMLButtonElement {
    const spec = INFO[id];
    const button = document.createElement("button");
    button.type = "button";
    button.className = "info";
    button.dataset.info = id;
    button.setAttribute("aria-label", phrase(spec.label));
    button.setAttribute("aria-expanded", "false");
    button.setAttribute("aria-haspopup", "dialog");
    const mark = document.createElement("span");
    mark.setAttribute("aria-hidden", "true");
    mark.textContent = "ⓘ";
    button.append(mark);
    return button;
  }

  function localLabel(label: string | undefined, language: Lang): string {
    if (label === "likely_fire" || label === "heat") {
      return language === "vi" ? "điểm nhiệt trong vùng rừng" : "hotspot in forest";
    }
    return "";
  }

  function sameFire(left: FirePoint, right: FirePoint): boolean {
    if (left.id && right.id) return left.id === right.id;
    return left.time === right.time && left.lat === right.lat && left.lon === right.lon;
  }

  function round4(value: number): number {
    return Math.round(value * 1e4) / 1e4;
  }

  function sourceListItem(line: { text: string; href?: string }): HTMLLIElement {
    const item = document.createElement("li");
    if (!line.href) {
      item.textContent = line.text;
      return item;
    }
    const index = line.text.indexOf(line.href);
    const link = document.createElement("a");
    link.href = line.href;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = line.href;
    if (index < 0) {
      item.textContent = line.text;
      item.append(document.createTextNode(" "));
      item.append(link);
      return item;
    }
    item.append(document.createTextNode(line.text.slice(0, index)));
    item.append(link);
    item.append(document.createTextNode(line.text.slice(index + line.href.length)));
    return item;
  }

  function renderSources(): void {
    const satellite = satelliteView();
    const relief = reliefTiles();
    const usage = {
      basemap: mode === "satellite" ? satellite.kind : ("artistic" as const),
      relief: showsCopernicusDem(relief) && !flat && mode === "satellite",
    };
    const terrainNote = reliefLine();
    const basemap =
      mode !== "satellite"
        ? `${text("artisticLead")} ${ARTISTIC_ATTRIBUTION}`
        : satellite.kind === "gibs"
          ? null
          : `${text(satellite.kind === "sentinel" ? "sentinelLead" : "satelliteLead")} ${satellite.attribution}`;
    const lines: { text: string; href?: string }[] = [
      ...(mode === "satellite" && satellite.kind === "gibs" ? [creditLine(), text("gibsNote")] : basemap ? [basemap] : []).map((line) => ({ text: line })),
      ...(terrainNote ? [{ text: terrainNote }] : []),
      ...(bundle?.meta.sources ?? [])
        .filter((source) => sourceShown(source, usage))
        .map((source) => ({
          text: formatSource(source, lang),
          href: source.id === "thach-2017" ? THACH_DOI : undefined,
        })),
    ];
    ui.sources.replaceChildren(...lines.map((line) => sourceListItem(line)));
  }

  let sheetPointer: { id: number; y: number; height: number; moved: boolean } | null = null;

  function onSheetPointerDown(event: PointerEvent): void {
    if (!phoneQuery.matches || event.button !== 0) return;
    sheetPointer = {
      id: event.pointerId,
      y: event.clientY,
      height: ui.sheet.getBoundingClientRect().height,
      moved: false,
    };
    try {
      ui.sheetToggle.setPointerCapture(event.pointerId);
    } catch {
      /* The pointer is already gone. */
    }
  }

  function onSheetPointerMove(event: PointerEvent): void {
    if (!sheetPointer || event.pointerId !== sheetPointer.id) return;
    const dy = sheetPointer.y - event.clientY;
    if (Math.abs(dy) > 8) sheetPointer.moved = true;
    if (!sheetPointer.moved) return;
    const next = Math.max(64, Math.min(window.innerHeight * 0.92, sheetPointer.height + dy));
    ui.sheet.classList.add("is-dragging");
    ui.sheet.style.height = `${Math.round(next)}px`;
  }

  function onSheetPointerUp(event: PointerEvent): void {
    if (!sheetPointer || event.pointerId !== sheetPointer.id) return;
    const moved = sheetPointer.moved;
    sheetPointer = null;
    if (!moved) {
      ui.sheet.classList.remove("is-dragging");
      return;
    }
    sheetDragged = true;
    window.setTimeout(() => { sheetDragged = false; }, 0);
    const ratio = ui.sheet.getBoundingClientRect().height / window.innerHeight;
    ui.sheet.classList.remove("is-dragging");
    ui.sheet.style.height = "";
    if (compactMap() && ui.sheet.offsetHeight > (ui.sheet.parentElement?.clientHeight ?? 0) * 0.83) setSheet("full");
    else if (ratio > 0.68) setSheet("full");
    else if (ratio > 0.28) setSheet("half");
    else setSheet("peek");
    render();
  }

  function setSheet(state: SheetState): void {
    if (compactMap() && state !== "peek") newsPopup?.hide();
    sheetState = state;
    ui.sheet.style.height = "";
    ui.sheet.classList.remove("is-dragging");
    ui.sheet.dataset.sheet = state;
    applySheetOffset();
    adapter?.resize();
  }

  function applySheetOffset(): void {
    const stage = root.querySelector<HTMLElement>(".stage");
    if (!stage) return;
    if (compactMap() || !phoneQuery.matches) {
      if (ui.sheet.classList.contains("is-dragging")) return;
      ui.sheet.style.height = "";
      stage.style.setProperty("--sheet-offset", "0px");
      return;
    }
    if (ui.sheet.classList.contains("is-dragging")) return;
    if (sheetState !== "peek") {
      ui.sheet.style.height = "";
      stage.style.setProperty("--sheet-offset", "76px");
      return;
    }
    const summary = ui.sheet.querySelector<HTMLElement>(".summary");
    const body = ui.sheet.querySelector<HTMLElement>(".panel-body");
    const bodyShown = body != null && getComputedStyle(body).display !== "none";
    const bodyStyle = bodyShown && body ? getComputedStyle(body) : null;
    const padTop = bodyStyle ? Number.parseFloat(bodyStyle.paddingTop) || 0 : 0;
    const padBottom = bodyStyle ? Number.parseFloat(bodyStyle.paddingBottom) || 0 : 0;
    const sheetPad = Number.parseFloat(getComputedStyle(ui.sheet).paddingBottom) || 0;
    const summaryHeight = bodyShown ? summary?.offsetHeight ?? 0 : 0;
    const emptyShown = ui.empty != null && !ui.empty.hidden;
    const height = Math.ceil(ui.sheetToggle.offsetHeight + padTop + summaryHeight + padBottom + sheetPad + (emptyShown ? 10 : 2));
    ui.sheet.style.height = `${height}px`;
    stage.style.setProperty("--sheet-offset", `${height}px`);
  }

  function choose(province: ProvinceFeature): void {
    setNearby(false);
    newsPopup?.hide();
    if (selected !== province.code) clearFire();
    selected = province.code;
    if (compactMap()) moveFocus = true;
    revealSelection();
    fly(province);
    render();
    track({ event: "province_view", province_code: province.code, view_source: "panel" });
    pushMap();
  }

  function revealSelection(): void {
    collapsed = false;
    ui.sheet.classList.remove("collapsed");
    panelSection = "detail";
    if (compactMap() || phoneQuery.matches) setSheet("half");
  }

  function fly(province: ProvinceFeature): void {
    const local=visibleCases().filter(c=>c.province_code===province.code);
    if((showSources||showVerified)&&local.length){
      // MapLibre uses a 512 px world at zoom 0. Allow for controls and the bottom sheet.
      const xs=local.map(c=>c.lon),ys=local.map(c=>c.lat);
      const west=Math.min(...xs),east=Math.max(...xs),south=Math.min(...ys),north=Math.max(...ys);
      const width=Math.max(100,ui.map.clientWidth-154),height=Math.max(100,ui.map.clientHeight-220);
      const scale=Math.min(width/Math.max(.01,east-west),height/Math.max(.01,(north-south)*1.12));
      flyPoint((west+east)/2,(north+south)/2,Math.min(9,Math.log2(scale*360/512)));
      return;
    }
    const [lon, lat] = centroid(province.geometry);
    flyPoint(lon, lat, isIsland(province) ? 6.8 : 9.0);
  }

  function flyPoint(lon: number, lat: number, zoom: number, level = false): void {
    const target = { center: [lon, lat] as [number, number], zoom, level };
    if (!adapter) {
      queuedFly = target;
      return;
    }
    adapter.flyTo(target);
  }

  function windowSpots(): Spot[] {
    if (!bundle) return [];
    const range = cursorRange();
    const base=applyForestFilter(filterByCursor(bundle.fires,range.fromMs,range.toMs,1));
    const all=nearbyActive ? localFires : unified()&&pc?(layers.hotspots?pc.union(base,range.fromMs,range.toMs,bundle.passes):[]):base;
    return all.map((fire) => ({
      lon: fire.lon,
      lat: fire.lat,
      frp: fire.frp,
      time: Date.parse(fire.time),
      provinceCode: fire.provinceCode,
    }));
  }

  function paintCharts(): void {
    const range = cursorRange();
    const sample = (lon: number, lat: number) => (demGrid ? sampleDem(demGrid, lon, lat) : 0);
    const series = timeSeries(windowSpots(), range.fromMs, range.toMs, sample);
    drawSeries(ui.chartHotspots, series, "hotspots", cursor, "#9a3412", "rgba(194, 65, 12, 0.18)");
    drawSeries(ui.chartFrp, series, "frp", cursor, "#c2410c", "");
    drawSeries(ui.chartElev, series, "elev", cursor, "#44403c", "rgba(68, 64, 60, 0.12)");
    ui.chartHotspots.setAttribute("aria-label", text("chartHotspots"));
    ui.chartFrp.setAttribute("aria-label", text("chartFrp"));
    ui.chartElev.setAttribute("aria-label", text("chartElev"));
  }

  function paintCompare(): void {
    const province = selectedProvince();
    const [lon, lat] = province ? centroid(province.geometry) : [108.0, 14.6];
    const zoom = 6;
    const tile = tileXY(lon, lat, zoom);
    const range = cursorRange();
    const at = range.fromMs + (range.toMs - range.fromMs) * cursor;
    const afterDay = imageDay(at);
    const beforeDay = imageDay(at - 16 * 86_400_000);
    const view = satelliteView();
    const before = `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/MODIS_Terra_CorrectedReflectance_TrueColor/default/${beforeDay}/GoogleMapsCompatible_Level9/${zoom}/${tile.y}/${tile.x}.jpg`;
    const after =
      view.kind === "sentinel"
        ? tileUrl(view.tiles, zoom, tile.x, tile.y)
        : `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/MODIS_Aqua_CorrectedReflectance_Bands721/default/${afterDay}/GoogleMapsCompatible_Level9/${zoom}/${tile.y}/${tile.x}.jpg`;
    setPhoto(ui.compareBefore, before, text("compareBefore"));
    setPhoto(ui.compareAfter, after, text("compareAfter"));
    const open = Number(ui.compareSlider.value) / 100;
    ui.compareAfter.style.clipPath = `inset(0 0 0 ${(1 - open) * 100}%)`;
  }

  function syncPanel(fires: FirePoint[]): void {
    panel = activeFirePanel();
    if (!panel) {
      ui.firePanel.hidden = true;
      return;
    }
    if (!panelMounted) {
      panel.mount(ui.firePanel);
      panelMounted = true;
    }
    ui.firePanel.hidden = false;
    panel.update({
      lang,
      provinceCode: selected,
      playhead: cursor,
      fires: fires.map((fire) => ({
        lon: fire.lon,
        lat: fire.lat,
        frp: fire.frp,
        time: fire.time,
        provinceCode: fire.provinceCode,
      })),
    });
  }

  function togglePlay(): void {
    setNearby(false);
    if (bundle?.truncated || casesOnly()) return;
    playing = !playing;
    window.clearInterval(playTimer);
    if (!playing) {
      render();
      return;
    }
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    playTimer = window.setInterval(() => {
      cursor = cursor >= 0.999 ? 0 : Math.min(1, cursor + (reduce ? 0.2 : 0.03));
      ui.cursor.value = String(Math.round(cursor * 100));
      render();
      pushMap();
      if (cursor >= 0.999) {
        playing = false;
        window.clearInterval(playTimer);
        render();
      }
    }, reduce ? 700 : 120);
  }

  function toggleParade(): void {
    setNearby(false);
    if (paradeTimer) {
      window.clearInterval(paradeTimer);
      paradeTimer = 0;
      render();
      return;
    }
    const stops = topStops();
    if (!stops.length) return;
    paradeStep = 0;
    const visit = () => {
      const stop = stops[paradeStep % stops.length];
      paradeStep += 1;
      selected = stop.code;
      revealSelection();
      flyPoint(stop.lon, stop.lat, 9.3);
      render();
      pushMap();
      if (paradeStep >= stops.length) {
        window.clearInterval(paradeTimer);
        paradeTimer = 0;
        render();
      }
    };
    visit();
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    paradeTimer = window.setInterval(visit, reduce ? 900 : 3200);
  }

  function topStops(): { code: string; lon: number; lat: number; frp: number }[] {
    const best = new Map<string, { code: string; lon: number; lat: number; frp: number }>();
    for (const fire of visibleFires()) {
      const frp = fire.frp ?? 0;
      const current = best.get(fire.provinceCode);
      if (!current || frp > current.frp) best.set(fire.provinceCode, { code: fire.provinceCode, lon: fire.lon, lat: fire.lat, frp });
    }
    return [...best.values()].sort((a, b) => b.frp - a.frp).slice(0, 5);
  }

  function mapFires(fires: FirePoint[], source: Bundle | null): MapViewState["fires"] {
    if (nearbyActive || unified())return fires;
    if (source?.mapPoints) return source.mapPoints;
    const heatOn = Boolean(source?.truncated && source.heat?.length);
    const confirmed = (source?.verified?.length ? source.verified : fires).filter((fire) => fire.verified);
    const verifiedIds = new Set(confirmed.map(fire => fire.id).filter(Boolean));
    const shown = heatOn ? confirmed : fires.map(fire => fire.id && verifiedIds.has(fire.id) ? {...fire, verified:true} : fire);
    return shown.map((fire) => ({
      lon: fire.lon,
      lat: fire.lat,
      frp: fire.frp,
      provinceCode: fire.provinceCode,
      time: fire.time,
      satellite:fire.satellite,
      verified: fire.verified === true,
      suspected: showSuspected,
      ...(fire.id ? { id: fire.id } : {}),
    }));
  }

  function drawMap(): void {
    const fires = visibleFires();
    const { main, islands } = splitProvinces(bundle?.provinces ?? []);
    const markers:MapViewState["fires"] = [];
    const casePins:NonNullable<MapViewState["casePins"]> = [];
    for (const item of visibleCases()) {
      const layer=forestLayer(item);
      const marker={id:"case-"+item.id,incidentId:item.id,incidentState:item.evidence_state,fireKind:item.fire_kind,lat:item.lat,lon:item.lon,frp:null,provinceCode:item.province_code};
      if(streetDefault && (layer==="source"||layer==="verified"))casePins.push({...marker,layer,title:item.title});
      else markers.push(marker);
    }
    const view: MapViewState = {
      mode,
      flat,
      selected,
      heat:
        !nearbyActive && bundle?.truncated && bundle.heat?.length
          ? bundle.heat.map((bin) => ({
              lon: bin.lon,
              lat: bin.lat,
              count: bin.count,
              frp: bin.frpSum,
              frpMax: bin.frpMax,
            }))
          : null,
      casePins,
      fires: markers.length ? [...mapFires(fires,bundle),...markers] : mapFires(fires,bundle),
      layers,
      lang,
      playhead: cursor,
      preset,
      scar: null,
      userLocation,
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
        const named = islandLabel(province.code, province.nameVi, lang);
        const short = named?.short ?? (lang === "vi" ? province.nameVi : province.nameEn);
        return {
          code: province.code,
          lon,
          lat,
          text: short,
          title: named?.full ?? short,
        };
      }),
      forecast: forecastCells(),
      risk: riskCells(),
    };
    const window=rangeMillis(preset,bundle?.cutoff);
    pc?.apply(view,!!bundle&&!bundle.demo&&(preset==="7d"||preset==="24h"||preset==="30d"),unified(),window.fromMs,window.fromMs+(window.toMs-window.fromMs)*cursor,
      nearbyActive ? fires.filter(f=>!f.pc||f.id).length : bundle?.mapPoints?.length??baseFires().length,
      nearbyActive ? fires.flatMap(f=>f.pc?[f.pc]:[]) : bundle?.passes,!!bundle?.publication);
    newsPopup?.reconcile(casePins.length ? [...casePins,...view.fires] : view.fires, userLocation);
    adapter?.setViewState(view);
  }

  function onClick(event: Event): void {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const button = target.closest("button");
    if (!(button instanceof HTMLButtonElement)) return;
    const hours = button.dataset.spreadHours;
    if (hours === "6" || hours === "12" || hours === "24") {
      horizonHours = Number(hours) as 6 | 12 | 24;
      render();
      pushMap();
      return;
    }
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
      button.dataset.preset === "1y" ||
      button.dataset.preset === "3y" ||
      button.dataset.preset === "5y"
    ) {
      const next = button.dataset.preset;
      if (!isHistory(preset) && isHistory(next)) {
        shortScope = { suspected: showSuspected, source:showSources, verified: showVerified };
      } else if (isHistory(preset) && !isHistory(next)) {
        suspected.checked = shortScope.suspected;
        sourceBox.checked = shortScope.source;
        verified.checked = shortScope.verified;
      }
      setNearby(false);
      preset = next;
      if(["1y","3y","5y"].includes(next))metric("history");
      syncScope();
      playing = false;
      window.clearInterval(playTimer);
      bundle = null;
      newsPopup?.hide();
      clearFire();
      cursor = 1;
      ui.cursor.value = "100";
      void reload();
    } else if (button.dataset.testid === "flat" || button.dataset.testid === "view-toggle") {
      if (button.disabled) return;
      flat = !flat;
      render();
      pushMap();
    } else if (button.dataset.testid === "play") {
      togglePlay();
    } else if (button.dataset.testid === "fire-tour") {
      toggleParade();
    } else if (button.dataset.testid === "dock-toggle" || button.dataset.testid === "dock-handle") {
      dockOpen = !dockOpen;
      render();
      if (compactMap()) root.querySelector<HTMLButtonElement>(dockOpen ? "[data-testid=dock-toggle]" : "[data-testid=dock-handle]")?.focus({ preventScroll: true });
    } else if (button.dataset.testid === "fire-close") {
      clearFire();
      render();
      adapter?.resize();
    } else if (button.dataset.testid === "compare-toggle" || button.dataset.testid === "compare-close") {
      button.closest(".compare")?.classList.toggle("compare-collapsed", button.dataset.testid === "compare-close");
      window.dispatchEvent(new Event("resize"));
    } else if (button.dataset.testid === "detail-close") {
      if (compactMap()) setSheet("peek");
      selected = null;
      clearFire();
      render();
      pushMap();
      adapter?.resize();
    } else if(button.dataset.testid==="peak-label"){
      peakMode=false;
      forecastOn=false;
      syncForecastUrl();
      render();pushMap();
    } else if (button.dataset.testid==="peak-toggle") {
      peak=peak72(forecast?.days??[]);
      peakMode=!(peakMode&&forecastOn);
      forecastOn=peakMode;
      if(peakMode)riskOn=false;
      syncForecastUrl();
      render();pushMap();
    } else if (button.dataset.testid === "forecast-toggle") {
      if (button.disabled) return;
      forecastOn = peakMode || !forecastOn; peakMode=false;syncForecastUrl();
      render();
      pushMap();
    } else if (button.dataset.forecastDay) {
      peakMode=false;
      syncForecastUrl();
      forecastDay = button.dataset.forecastDay;
      forecastOn = true;
      render();
      pushMap();
    } else if (button.dataset.testid === "risk-toggle") {
      if (button.disabled) return;
      if(peakMode){forecastOn=false;peakMode=false;syncForecastUrl();}
      riskOn = !riskOn;
      render();
      pushMap();
    } else if (button.dataset.riskDay) {
      if(peakMode){forecastOn=false;peakMode=false;syncForecastUrl();}
      riskDay = button.dataset.riskDay;
      riskOn = true;
      render();
      pushMap();
    }
  }

  function onKeydown(event: KeyboardEvent): void {
    if (event.key === "Tab") {
      if (infoKey) trapTab(event, ui.popover);
      else if (tourOpen && ui.tour.getAttribute("aria-modal") !== "false") trapTab(event, ui.tour);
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
    if (compactMap() && sheetState !== "peek") {
      closePanel();
      return;
    }
    if (openFire) {
      clearFire();
      render();
      adapter?.resize();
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
    ui.popoverBody.textContent = phrase(spec.body);
    ui.popover.setAttribute("aria-label", phrase(spec.label));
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
    const phoneRelief = phoneQuery.matches && step.title === "tourReliefTitle";
    ui.tourTitle.textContent = text(phoneRelief ? "tourReliefPhoneTitle" : step.title);
    ui.tourBody.textContent = text(phoneRelief ? "tourReliefPhoneBody" : step.body);
    ui.tourBack.disabled = tourStep === 0;
    ui.tourNext.textContent = tourStep === TOUR_STEPS.length - 1 ? text("tourDone") : text("tourNext");
    placeTour(focus);
    if (focus) ui.tourNext.focus();
  }

  function placeTour(scroll: boolean): void {
    const compact = phoneQuery.matches;
    ui.tour.classList.toggle("tour-compact", compact);
    ui.tour.setAttribute("aria-modal", compact ? "false" : "true");
    if (compact) {
      ui.tourRing.hidden = true;
      const dock = root.querySelector<HTMLElement>("[data-testid='timeline-dock']");
      const dockTop = dock ? dock.getBoundingClientRect().top : window.innerHeight - 140;
      const gap = 8;
      const bottom = Math.max(12, Math.round(window.innerHeight - dockTop + gap));
      const room = Math.max(160, Math.round(dockTop - gap - 12));
      ui.tour.style.top = "auto";
      ui.tour.style.right = "auto";
      ui.tour.style.left = "12px";
      ui.tour.style.bottom = `${bottom}px`;
      ui.tour.style.maxHeight = `${Math.min(room, Math.round(window.innerHeight * 0.32))}px`;
      return;
    }
    ui.tour.style.bottom = "auto";
    ui.tour.style.right = "auto";
    ui.tour.style.maxHeight = "";
    const step = TOUR_STEPS[tourStep];
    const target = step ? root.querySelector<HTMLElement>(step.target) : null;
    if (!target) {
      ui.tourRing.hidden = true;
      ui.tour.style.top = "16px";
      ui.tour.style.left = "16px";
      return;
    }
    const advanced = target.closest<HTMLDetailsElement>(".advanced-tools");
    if (advanced) advanced.open = true;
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

function imageDay(ms: number): string {
  const date = new Date(ms);
  if (!Number.isFinite(date.getTime()) || date.getTime() > Date.now() - 3 * 86_400_000) return "2024-03-15";
  return date.toISOString().slice(0, 10);
}

function setPhoto(img: HTMLImageElement, src: string, alt: string): void {
  img.alt = alt;
  if (img.dataset.src === src) return;
  img.dataset.src = src;
  img.onerror = () => {
    img.onerror = null;
    const fallback = src.replace(/default\/\d{4}-\d{2}-\d{2}\//, "default/2024-03-15/");
    if (fallback !== src) img.src = fallback;
  };
  img.src = src;
}

function tourSeen(): boolean {
  try {
    return localStorage.getItem(TOUR_KEY) === "1";
  } catch {
    return true;
  }
}

function renderAbout(root: HTMLElement): void {
  let lang = loadLang();
  const paint = () => {
    const text = copy[lang];
    document.documentElement.lang = lang;
    document.title = text.aboutTitle;
    root.replaceChildren();
    const page = document.createElement("main");
    page.className = "about";
    page.dataset.testid = "about";

    const bar = document.createElement("div");
    bar.className = "about-bar";
    const home = document.createElement("a");
    home.className = "chip";
    home.href = "/";
    home.dataset.testid = "home-link";
    home.textContent = text.homeLink;
    const vi = document.createElement("button");
    vi.type = "button";
    vi.className = "chip";
    vi.dataset.lang = "vi";
    vi.dataset.testid = "lang-vi";
    vi.textContent = "VI";
    vi.setAttribute("aria-label", text.langVi);
    vi.setAttribute("aria-pressed", String(lang === "vi"));
    const en = document.createElement("button");
    en.type = "button";
    en.className = "chip";
    en.dataset.lang = "en";
    en.dataset.testid = "lang-en";
    en.textContent = "EN";
    en.setAttribute("aria-label", text.langEn);
    en.setAttribute("aria-pressed", String(lang === "en"));
    bar.append(home, vi, en);

    const title = document.createElement("h1");
    title.textContent = text.aboutTitle;
    const disclaimer = document.createElement("p");
    disclaimer.dataset.testid = "disclaimer";
    disclaimer.textContent = text.disclaimer;
    const what = document.createElement("p");
    what.textContent = text.aboutWhat;
    const sources = document.createElement("ul");
    sources.dataset.testid = "about-sources";
    for (const line of [
      text.gibsLead + " " + GIBS_ACKNOWLEDGEMENT,
      text.gibsNote,
      FIRMS_ACKNOWLEDGEMENT,
      `${text.artisticLead} ${ARTISTIC_ATTRIBUTION}`,
    ]) {
      const item = document.createElement("li");
      item.textContent = line;
      sources.append(item);
    }
    const update = document.createElement("p");
    update.textContent = text.aboutUpdate;
    const contact = document.createElement("p");
    contact.dataset.testid = "about-contact";
    contact.textContent = text.aboutContact;
    const method = document.createElement("h2");
    method.textContent = text.aboutMethodTitle;
    const citation = document.createElement("p");
    citation.dataset.testid = "about-citation";
    citation.textContent = text.aboutMethodCite;
    const result = document.createElement("p");
    result.dataset.testid = "about-result";
    result.textContent = text.aboutMethodResult;
    page.append(bar, title, disclaimer, what, sources, update, contact, method, citation, result);
    root.append(page);
    for (const button of page.querySelectorAll<HTMLButtonElement>("[data-lang]")) {
      button.addEventListener("click", () => {
        const next = button.dataset.lang;
        if (next !== "vi" && next !== "en") return;
        lang = next;
        saveLang(lang);
        paint();
      });
    }
  };
  paint();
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
