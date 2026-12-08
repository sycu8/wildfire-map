import { loadLang, saveLang, type Lang } from "../i18n.ts";
import { HEAT_LEVELS } from "../plain.ts";
import { compass16, compass8, DIVE_COPY, fill, formatNumber, gfsRun, type DiveKey } from "./copy.ts";
import "./deepdive.css";
import type { BenchResult, FireScene, SceneStats } from "./scene/index.ts";
import { parseDeepDive, parseSceneGrids, type DeepDive, type SceneGrids } from "./types.ts";

const HISTORY = 0.55;

type InfoKey = "infoEstimate" | "infoSeverity" | "infoOrigin" | "infoWeather" | "infoSpread" | "infoImpact" | "infoArticles" | "infoScene";
const INFO_KEYS: InfoKey[] = ["infoEstimate", "infoSeverity", "infoOrigin", "infoWeather", "infoSpread", "infoImpact", "infoArticles", "infoScene"];

const IMAGERY_CREDIT = "Landsat WELD corrected reflectance via NASA GIBS (Global Imagery Browse Services), NASA EOSDIS.";

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);
}

function info(key: InfoKey, label: string): string {
  return `<button type="button" class="info" data-info="${key}" aria-label="${escapeHtml(label)}" aria-expanded="false" aria-haspopup="dialog" data-testid="info-${key}"><span aria-hidden="true">ⓘ</span></button>`;
}

const VN_TIME = new Map<Lang, Intl.DateTimeFormat>();
function vnTime(iso: string, lang: Lang): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  let format = VN_TIME.get(lang);
  if (!format) {
    format = new Intl.DateTimeFormat(lang === "vi" ? "vi-VN" : "en-GB", { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" });
    VN_TIME.set(lang, format);
  }
  return `${format.format(date)} (UTC+7)`;
}

function hoursAgo(hours: number, lang: Lang): string {
  const rounded = hours < 10 ? Math.round(hours * 10) / 10 : Math.round(hours);
  return lang === "vi" ? `${formatNumber(rounded, lang)} giờ trước` : `${formatNumber(rounded, lang)} h ago`;
}

function plainAdmin(name: string, lang: Lang): string {
  const match = /^(Xã|Phường|Thị trấn|Đặc khu|Huyện|Thị xã|Thành phố)\s+(.+)$/.exec(name);
  if (!match) return name;
  if (lang === "vi") return `${match[1]!.toLowerCase()} ${match[2]}`;
  const kind = match[1];
  const suffix =
    kind === "Xã" ? " commune" : kind === "Phường" ? " ward" : kind === "Thị trấn" ? " township" : kind === "Đặc khu" ? " special zone" : kind === "Huyện" ? " district" : kind === "Thị xã" ? " town" : " city";
  return `${match[2]}${suffix}`;
}

function placeName(dive: DeepDive, lang: Lang): string | null {
  const storedCommune = lang === "vi" ? dive.communeVi : dive.communeEn;
  const storedDistrict = lang === "vi" ? dive.districtVi : dive.districtEn;
  const province = lang === "vi" ? dive.provinceVi : dive.provinceEn;
  const commune = storedCommune || dive.impact.originCommune;
  const local = commune ? (storedCommune && lang === "en" ? storedCommune : plainAdmin(commune, lang)) : null;
  const district = storedDistrict ? (lang === "en" ? storedDistrict : plainAdmin(storedDistrict, lang)) : null;
  return [local, district, province].filter(Boolean).join(", ") || null;
}

/** Arrow pointing where the wind blows to; the label says where it comes from. */
function windArrow(toDeg: number): string {
  return `<svg class="dive-arrow" viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="18" fill="none" stroke="currentColor" stroke-opacity="0.25"/><text x="20" y="8" text-anchor="middle" font-size="7" fill="currentColor">N</text><g transform="rotate(${Math.round(toDeg)} 20 20)"><path d="M20 7 L26 19 L21.5 17.5 L21.5 32 L18.5 32 L18.5 17.5 L14 19 Z" fill="currentColor"/></g></svg>`;
}

export function startFire(root: HTMLElement, id: string): void {
  const diagnostic = new URLSearchParams(location.search).get("legacy3d") === "1";
  let lang = loadLang();
  let dive: DeepDive | null = null;
  let grids: SceneGrids | null = null;
  let scene: FireScene | null = null;
  let sceneState: "idle" | "loading" | "ready" | "failed" = "idle";
  let bench: BenchResult | null = null;
  let infoKey: InfoKey | null = null;
  let infoAnchor: HTMLElement | null = null;
  const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  const nav = navigator as Navigator & { connection?: { saveData?: boolean } };
  const saveData = nav.connection?.saveData === true;

  document.body.classList.remove("seo-page");
  root.dataset.hydrate = "fire";
  root.innerHTML = `
    <a class="skip" href="#dive-main" data-k="back"></a>
    <div class="dive-shell">
      <header class="topbar">
        <a class="brand" href="/">
          <svg class="logo" viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="8" fill="#1c1917"/><circle cx="16" cy="16" r="5" fill="#c2410c"/></svg>
          <div><p class="wordmark">FireTrace</p></div>
        </a>
        <div class="controls">
          <a class="chip" data-testid="back-map" href="/" data-k="back"></a>
          <div class="lang" role="group" data-k-aria="langLabel">
            <button type="button" class="chip" data-lang="vi" data-testid="lang-vi">VI</button>
            <button type="button" class="chip" data-lang="en" data-testid="lang-en">EN</button>
          </div>
        </div>
      </header>
      <main id="dive-main" class="dive-main">
        <p class="dive-status" data-testid="dive-status" role="status"></p>
        <article class="dive" data-testid="dive" hidden>
          <p class="demo-banner dive-demo" data-testid="dive-demo" hidden></p>
          <header class="dive-head">
            <h1 data-testid="dive-title"></h1>
            <div class="dive-chips" data-testid="dive-chips"></div>
          </header>
          <div class="dive-grid">
            <div class="dive-col-main">
              <section class="dive-card dive-summary" data-testid="dive-summary"></section>
              <section class="dive-scene" data-testid="dive-scene">
                <h2><span data-k="sceneTitle"></span> <span class="dive-slot" data-slot="info-scene"></span></h2>
                <div class="dive-stage" data-testid="scene-stage">
                  <button type="button" class="chip dive-load" data-testid="scene-load" data-k="sceneLoad"></button>
                  <p class="dive-stage-status" data-testid="scene-status" role="status"></p>
                </div>
                <div class="dive-controls" data-testid="scene-controls" hidden>
                  <button type="button" class="chip" data-testid="scene-play"></button>
                  <label class="dive-timeline">
                    <span class="sr-only" data-k="sceneTimeline"></span>
                    <input type="range" min="0" max="1000" step="1" value="${HISTORY * 1000}" data-testid="scene-timeline" />
                    <span class="dive-ticks" aria-hidden="true" data-testid="scene-ticks"><span data-k="scenePast"></span><span data-k="sceneNow" style="left:${HISTORY * 100}%"></span><span data-k="sceneFuture"></span></span>
                  </label>
                  <output class="dive-when" data-testid="scene-when"></output>
                  <button type="button" class="chip" data-testid="scene-reset" data-k="sceneReset"></button>
                </div>
                <p class="dive-caption" data-k="sceneCaption"></p>
              </section>
            </div>
            <div class="dive-col-side">
              <section class="dive-card" data-testid="dive-severity"></section>
              <section class="dive-card" data-testid="dive-origin"></section>
              <section class="dive-card" data-testid="dive-weather"></section>
              <section class="dive-card" data-testid="dive-spread"></section>
              <section class="dive-card" data-testid="dive-articles"${diagnostic ? "" : " hidden"}></section>
              <details class="tech dive-card" data-testid="dive-tech"${diagnostic ? "" : " hidden"}>
                <summary data-k="techDetails"></summary>
                <div data-testid="dive-tech-body"></div>
              </details>
              <section class="dive-credits" data-testid="dive-credits"></section>
            </div>
          </div>
          <p class="disclaimer dive-disclaimer" data-testid="disclaimer"></p>
        </article>
      </main>
    </div>
    <div class="popover" data-testid="popover" role="dialog" hidden>
      <p data-testid="popover-body"></p>
      <button type="button" class="chip" data-testid="popover-close" data-k="close"></button>
    </div>
  `;

  const $ = <T extends Element>(selector: string): T => {
    const node = root.querySelector<T>(selector);
    if (!node) throw new Error(`missing ${selector}`);
    return node;
  };
  const ui = {
    status: $<HTMLElement>("[data-testid='dive-status']"),
    article: $<HTMLElement>("[data-testid='dive']"),
    demo: $<HTMLElement>("[data-testid='dive-demo']"),
    title: $<HTMLElement>("[data-testid='dive-title']"),
    chips: $<HTMLElement>("[data-testid='dive-chips']"),
    summary: $<HTMLElement>("[data-testid='dive-summary']"),
    severity: $<HTMLElement>("[data-testid='dive-severity']"),
    origin: $<HTMLElement>("[data-testid='dive-origin']"),
    weather: $<HTMLElement>("[data-testid='dive-weather']"),
    spread: $<HTMLElement>("[data-testid='dive-spread']"),
    articles: $<HTMLElement>("[data-testid='dive-articles']"),
    techBody: $<HTMLElement>("[data-testid='dive-tech-body']"),
    credits: $<HTMLElement>("[data-testid='dive-credits']"),
    disclaimer: $<HTMLElement>("[data-testid='disclaimer']"),
    stage: $<HTMLElement>("[data-testid='scene-stage']"),
    load: $<HTMLButtonElement>("[data-testid='scene-load']"),
    sceneStatus: $<HTMLElement>("[data-testid='scene-status']"),
    controls: $<HTMLElement>("[data-testid='scene-controls']"),
    play: $<HTMLButtonElement>("[data-testid='scene-play']"),
    timeline: $<HTMLInputElement>("[data-testid='scene-timeline']"),
    ticks: $<HTMLElement>("[data-testid='scene-ticks']"),
    when: $<HTMLOutputElement>("[data-testid='scene-when']"),
    popover: $<HTMLElement>("[data-testid='popover']"),
    popoverBody: $<HTMLElement>("[data-testid='popover-body']"),
  };

  const t = (key: DiveKey): string => DIVE_COPY[lang][key];
  const num = (value: number, digits = 1): string => formatNumber(value, lang, digits);

  function head(title: string, key: InfoKey | null, testId?: string): string {
    return `<h2${testId ? ` data-testid="${testId}"` : ""}>${escapeHtml(title)}${key ? ` ${info(key, t("infoLabel"))}` : ""}</h2>`;
  }

  function estimate(): string {
    return `<span class="dive-estimate">${escapeHtml(t("estimateTag"))}</span>`;
  }

  function apply(): void {
    document.documentElement.lang = lang;
    for (const node of root.querySelectorAll<HTMLElement>("[data-k]")) node.textContent = t(node.dataset.k as DiveKey);
    for (const node of root.querySelectorAll<HTMLElement>("[data-k-aria]")) node.setAttribute("aria-label", t(node.dataset.kAria as DiveKey));
    for (const button of root.querySelectorAll<HTMLButtonElement>("[data-lang]")) button.setAttribute("aria-pressed", String(button.dataset.lang === lang));
    ui.load.textContent = saveData ? t("sceneLoadSaveData") : t("sceneLoad");
    ui.disclaimer.textContent = t("disclaimer");
    if (!dive) {
      document.title = `${t("titleBare")} — FireTrace`;
      return;
    }
    renderDive(dive);
    syncScene();
    syncInfo();
  }

  function renderDive(d: DeepDive): void {
    const place = placeName(d, lang);
    const title = place ? fill(t("titleIn"), { place }) : t("titleBare");
    ui.title.textContent = title;
    document.title = `${title} — FireTrace`;
    ui.demo.hidden = !d.demo;
    ui.demo.textContent = t("demo");

    const stateKey: DiveKey = d.severity.state === "active" ? "stateActive" : d.severity.state === "smoldering_risk" ? "stateSmolder" : "stateQuiet";
    const levelKey: DiveKey = d.severity.intensity === "high" ? "levelHigh" : d.severity.intensity === "medium" ? "levelMedium" : "levelLow";
    ui.chips.innerHTML = `
      <span class="dive-chip dive-state-${d.severity.state}" data-testid="dive-state">${escapeHtml(t(stateKey))}</span>
      <span class="level-chip" data-testid="dive-intensity"><span class="swatch" style="background:${HEAT_LEVELS[d.severity.intensity].color}"></span>${escapeHtml(t("intensity"))}: ${escapeHtml(t(levelKey))}</span>
      <span class="dive-chip-plain" data-testid="dive-last-seen">${escapeHtml(fill(t("lastSeen"), { when: hoursAgo(d.severity.hoursSinceLast, lang) }))}</span>
      ${estimate()} ${info("infoEstimate", t("infoLabel"))}`;

    ui.summary.innerHTML = `<p class="dive-summary-text" data-testid="dive-summary-text">${escapeHtml(lang === "vi" ? d.summaryVi : d.summaryEn)}</p>`;

    const severityText = d.severity.state === "active" ? t("severityActive") : d.severity.state === "smoldering_risk" ? t("severitySmolder") : t("severityQuiet");
    ui.severity.innerHTML = `${head(t("severityTitle"), "infoSeverity")}
      <p>${estimate()} <strong>${escapeHtml(t(stateKey))}</strong> · ${escapeHtml(t("intensity"))} <strong>${escapeHtml(t(levelKey))}</strong></p>
      <p>${escapeHtml(severityText)}</p>
      <p class="dive-muted">${escapeHtml(fill(t("severityCount"), { n: d.severity.pointsWindow, total: d.severity.pointsTotal }))}</p>`;

    ui.origin.innerHTML = `${head(t("originTitle"), "infoOrigin")}
      <p data-testid="dive-origin-when">${escapeHtml(fill(t("originBody"), { when: vnTime(d.origin.timeUtc, lang) }))}</p>
      <p class="tech-row"><span>${escapeHtml(t("originAt"))}</span><span data-testid="dive-origin-coords">${d.origin.lat.toFixed(4)}, ${d.origin.lon.toFixed(4)}</span></p>
      ${d.origin.satellite ? `<p class="tech-row"><span>${escapeHtml(t("originSat"))}</span><span>${escapeHtml(d.origin.satellite)}</span></p>` : ""}`;

    const w = d.weather;
    ui.weather.hidden = !diagnostic && !w;
    ui.weather.innerHTML = w
      ? `${head(t("weatherTitle"), "infoWeather")}
        <div class="dive-wind">
          ${windArrow(w.windToDeg)}
          <div>
            <p><strong data-testid="dive-wind-dir">${escapeHtml(fill(t("windFrom"), { dir: compass16(w.windFromDeg, lang) }))}</strong></p>
            <p data-testid="dive-wind-speed">${escapeHtml(fill(t("windSpeed"), { kmh: num(w.windKmh), ms: num(w.windKmh / 3.6) }))}</p>
          </div>
        </div>
        <div class="dive-pair">
          <p><span>${escapeHtml(t("humidity"))}</span><strong data-testid="dive-rh">${num(w.rhPct, 0)}%</strong></p>
          <p><span>${escapeHtml(t("temperature"))}</span><strong data-testid="dive-temp">${num(w.tempC)}°C</strong></p>
        </div>
        <p class="dive-muted">${estimate()} ${escapeHtml(fill(t("weatherSource"), { run: gfsRun(w.run), km: num(w.distanceKm) }))}</p>
        ${d.ecmwf ? `<p class="dive-muted" data-testid="dive-ecmwf">${escapeHtml(fill(t("ecmwfLine"), { source: d.ecmwf.source, date: d.ecmwf.date, temp: num(d.ecmwf.tempC), rh: num(d.ecmwf.rhPct, 0), kmh: num(d.ecmwf.windKmh), mm: num(d.ecmwf.precipMm) }))}</p>` : ""}`
      : `${head(t("weatherTitle"), "infoWeather")}<p data-testid="dive-weather-none">${escapeHtml(t("weatherNone"))}</p>`;

    const p = d.projection;
    const impact = d.impact;
    const list = (items: string[]): string => (items.length ? `<ul>${items.join("")}</ul>` : `<p class="dive-muted">${escapeHtml(fill(t("noneNearby"), { km: num(impact.radiusKm, 0) }))}</p>`);
    const badge = (inPath: boolean): string => (inPath ? ` <span class="dive-badge">${escapeHtml(t("inPath"))}</span>` : "");
    const communes = impact.communes.map(
      (commune) => `<li>${escapeHtml(commune.name)}${commune.containsOrigin ? ` <span class="dive-badge dive-badge-plain">${escapeHtml(t("containsOrigin"))}</span>` : ` · ${num(commune.distanceKm)} km`}${badge(commune.inPath)}</li>`,
    );
    const settlements = impact.settlements.map(
      (place) => `<li>${escapeHtml(place.name)} · ${num(place.distanceKm)} km ${escapeHtml(compass16(place.bearingDeg, lang))}${badge(place.inPath)}</li>`,
    );
    const roads = impact.roads.map((road) => `<li>${escapeHtml([road.ref, road.name].filter(Boolean).join(" · "))} · ${num(road.distanceKm)} km${badge(road.inPath)}</li>`);
    const hasImpact = impact.status === "ok" && (communes.length > 0 || settlements.length > 0 || roads.length > 0);
    ui.spread.hidden = !diagnostic && !p && !hasImpact;
    ui.spread.innerHTML = `${head(t("spreadTitle"), "infoSpread")}
      ${
        p
          ? `<div class="dive-pair">
              <p><span>${escapeHtml(t("spreadArea"))}</span><strong data-testid="dive-area">${num(p.areaHa, 0)} ha</strong></p>
              <p><span>${escapeHtml(t("spreadHead"))}</span><strong data-testid="dive-head">${num(p.headKm)} km ${escapeHtml(compass8(p.headingDeg, lang))}</strong></p>
            </div>`
          : diagnostic ? `<p class="dive-muted" data-testid="dive-spread-none">${escapeHtml(t("spreadNone"))}</p>` : ""
      }
      ${impact.status === "ok" ? `
        ${diagnostic || communes.length ? `<h3>${escapeHtml(t("communes"))} ${info("infoImpact", t("infoLabel"))}</h3><div data-testid="dive-communes">${list(communes)}</div>` : ""}
        ${diagnostic || settlements.length ? `<h3>${escapeHtml(t("settlements"))}</h3><div data-testid="dive-settlements">${list(settlements)}</div>` : ""}
        ${diagnostic || roads.length ? `<h3>${escapeHtml(t("roads"))}</h3><div data-testid="dive-roads">${list(roads)}</div>` : ""}
      ` : diagnostic ? `<p class="dive-muted">${escapeHtml(t("osmUnavailable"))}</p>` : ""}`;

    ui.articles.innerHTML = `${head(t("articlesTitle"), "infoArticles")}
      ${
        d.articles.length
          ? `<ul data-testid="dive-article-list">${d.articles
              .map(
                (article) =>
                  `<li><a href="${escapeHtml(article.url)}" rel="noopener nofollow" target="_blank">${escapeHtml(article.title)}</a>${article.source ? `<br /><span class="dive-muted">${escapeHtml(article.source)}${article.publishedAt ? ` · ${escapeHtml(vnTime(article.publishedAt, lang))}` : ""}</span>` : ""}</li>`,
              )
              .join("")}</ul>`
          : `<p class="dive-muted">${escapeHtml(t("articlesNone"))}</p>`
      }`;

    renderTech(d);
    const credits = [...new Set([...d.attribution, ...(grids?.attribution ?? []), IMAGERY_CREDIT])];
    ui.credits.innerHTML = `<details class="tech"><summary>${escapeHtml(t("credits"))}</summary>${credits.map((line) => `<p class="dive-muted">${escapeHtml(line)}</p>`).join("")}</details>`;
    root.querySelector("[data-slot='info-scene']")!.innerHTML = info("infoScene", t("infoLabel"));
  }

  function renderTech(d: DeepDive): void {
    const rows = d.tech.map(([key, value]) => `<p class="tech-row"><span>${escapeHtml(key)}</span><span>${escapeHtml(value)}</span></p>`).join("");
    const points = d.points
      .map((point) => `<tr><td>${escapeHtml(point.timeUtc.replace("T", " ").replace(/:\d\dZ$/, "Z"))}</td><td>${point.lat.toFixed(4)}</td><td>${point.lon.toFixed(4)}</td><td>${point.frp ?? "–"}</td><td>${escapeHtml(point.satellite ?? "")}</td></tr>`)
      .join("");
    const stats: SceneStats | null = scene?.stats() ?? null;
    const perf = stats
      ? [
          ["tier", stats.tier],
          ["pixel_ratio", String(stats.pixelRatio)],
          ["draw_calls", String(stats.drawCalls)],
          ["triangles", String(stats.triangles)],
          ["particles", String(stats.particles)],
          ["trees_3d", String(stats.trees)],
          ["trees_billboard", String(stats.billboards)],
          ["fps_live", String(stats.fps)],
          ["frame_ms_p50", String(stats.frameMs)],
          ["degraded", stats.degraded.join(", ") || "–"],
          ["imagery_tiles", String(stats.imageryTiles)],
          ["gpu", stats.renderer || "–"],
          ...(bench ? [["bench", `${bench.fps} fps, p50 ${bench.p50Ms} ms, p95 ${bench.p95Ms} ms, p99 ${bench.p99Ms} ms, ${bench.width}×${bench.height}`]] : []),
        ]
          .map(([key, value]) => `<p class="tech-row"><span>${escapeHtml(key!)}</span><span>${escapeHtml(value!)}</span></p>`)
          .join("")
      : "";
    ui.techBody.innerHTML = `${rows}
      <h3>${escapeHtml(t("techPoints"))}</h3>
      <div class="dive-table"><table data-testid="dive-points"><tbody>${points}</tbody></table></div>
      ${perf ? `<h3>${escapeHtml(t("techPerf"))}</h3><div data-testid="dive-perf">${perf}</div>
        <p><button type="button" class="chip" data-testid="scene-bench">${escapeHtml(t("sceneBench"))}</button></p>
        <p class="dive-muted" data-testid="bench-result">${bench ? escapeHtml(fill(t("sceneBenchResult"), { fps: num(bench.fps), p95: num(bench.p95Ms), tier: bench.tier })) : ""}</p>` : ""}`;
  }

  function whenLabel(progress: number): string {
    if (!dive) return "";
    if (progress > HISTORY + 0.002) {
      const hours = Math.round(((progress - HISTORY) / (1 - HISTORY)) * 24);
      return `+${hours} ${lang === "vi" ? "giờ" : "h"} (${t("estimateTag").toLowerCase()})`;
    }
    const first = Date.parse(dive.origin.timeUtc);
    const now = Date.parse(dive.generatedAt);
    return vnTime(new Date(first + (progress / HISTORY) * (now - first)).toISOString(), lang);
  }

  function syncScene(): void {
    ui.load.hidden = sceneState !== "idle";
    ui.controls.hidden = sceneState !== "ready";
    ui.sceneStatus.textContent = sceneState === "loading" ? t("sceneLoading") : sceneState === "failed" ? t("sceneFailed") : "";
    ui.sceneStatus.hidden = !ui.sceneStatus.textContent;
    ui.play.textContent = scene?.playing ? t("scenePause") : t("scenePlay");
    ui.play.setAttribute("aria-pressed", String(scene?.playing ?? false));
    const progress = scene?.progress ?? HISTORY;
    ui.when.textContent = whenLabel(progress);
  }

  async function mountScene(): Promise<void> {
    if (!dive || sceneState !== "idle") return;
    sceneState = "loading";
    syncScene();
    try {
      const [response, module] = await Promise.all([fetch(`/api/verified-fires/${encodeURIComponent(id)}/scene`), import("./scene/index.ts")]);
      if (!response.ok) throw new Error(String(response.status));
      grids = parseSceneGrids(await response.json());
      if (!grids) throw new Error("shape");
      scene = await module.mountFireScene(ui.stage, {
        dive,
        grids,
        reducedMotion,
        onProgress: (progress) => {
          ui.timeline.value = String(Math.round(progress * 1000));
          syncScene();
        },
      });
      sceneState = "ready";
      root.dataset.scene = "ready";
      renderDive(dive);
    } catch (error) {
      sceneState = "failed";
      root.dataset.scene = "failed";
      ui.stage.dataset.error = String(error instanceof Error ? error.message : error);
    }
    syncScene();
  }

  function watchScene(): void {
    if (saveData) return;
    if (!("IntersectionObserver" in window)) {
      void mountScene();
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        observer.disconnect();
        void mountScene();
      },
      { rootMargin: "240px" },
    );
    observer.observe(ui.stage);
  }

  async function load(): Promise<void> {
    ui.status.textContent = t("loading");
    try {
      const response = await fetch(`/api/verified-fires/${encodeURIComponent(id)}`);
      if (!response.ok) throw new Error(String(response.status));
      const parsed = parseDeepDive(await response.json());
      if (!parsed) throw new Error("shape");
      dive = parsed;
      ui.timeline.max = String(Math.round((parsed.projection ? 1 : HISTORY) * 1000));
      ui.ticks.classList.toggle("no-future", !parsed.projection);
      ui.status.textContent = "";
      ui.status.hidden = true;
      ui.article.hidden = false;
      apply();
      root.dataset.hydrated = "true";
      watchScene();
    } catch {
      dive = null;
      ui.article.hidden = true;
      ui.status.textContent = t("missing");
      root.dataset.hydrated = "missing";
    }
  }

  function openInfo(key: InfoKey, anchor: HTMLElement): void {
    infoKey = key;
    infoAnchor = anchor;
    syncInfo();
  }

  function closeInfo(): void {
    infoKey = null;
    infoAnchor = null;
    syncInfo();
  }

  function syncInfo(): void {
    for (const button of root.querySelectorAll<HTMLButtonElement>("[data-info]")) {
      const open = infoKey !== null && button.dataset.info === infoKey && (button === infoAnchor || !root.contains(infoAnchor));
      button.setAttribute("aria-expanded", String(open));
      if (open) infoAnchor = button;
    }
    if (!infoKey || !infoAnchor) {
      ui.popover.hidden = true;
      return;
    }
    ui.popoverBody.textContent = t(infoKey);
    ui.popover.setAttribute("aria-label", t("infoLabel"));
    ui.popover.hidden = false;
    const rect = infoAnchor.getBoundingClientRect();
    ui.popover.style.top = `${Math.max(8, Math.min(rect.bottom + 8, window.innerHeight - ui.popover.offsetHeight - 8))}px`;
    ui.popover.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - ui.popover.offsetWidth - 8))}px`;
  }

  root.addEventListener("click", (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const langButton = target.closest<HTMLButtonElement>("[data-lang]");
    if (langButton?.dataset.lang === "vi" || langButton?.dataset.lang === "en") {
      lang = langButton.dataset.lang;
      saveLang(lang);
      apply();
      return;
    }
    const infoButton = target.closest<HTMLButtonElement>("[data-info]");
    const key = infoButton?.dataset.info as InfoKey | undefined;
    if (infoButton && key && INFO_KEYS.includes(key)) {
      if (infoKey === key && infoAnchor === infoButton) closeInfo();
      else openInfo(key, infoButton);
      return;
    }
    if (target.closest("[data-testid='popover-close']")) {
      closeInfo();
      return;
    }
    if (infoKey && !ui.popover.contains(target)) closeInfo();
    if (target.closest("[data-testid='scene-load']")) void mountScene();
    if (target.closest("[data-testid='scene-play']") && scene) {
      if (scene.playing) scene.pause();
      else scene.play();
      syncScene();
    }
    if (target.closest("[data-testid='scene-reset']")) scene?.resetView();
    const benchButton = target.closest<HTMLButtonElement>("[data-testid='scene-bench']");
    if (benchButton && scene && !benchButton.disabled) {
      benchButton.disabled = true;
      benchButton.textContent = t("sceneBenchRunning");
      ui.stage.scrollIntoView({ block: "center" });
      void scene.benchmark(8).then((result) => {
        bench = result;
        if (dive) renderTech(dive);
      });
    }
  });
  ui.timeline.addEventListener("input", () => {
    if (!scene) return;
    const progress = Number(ui.timeline.value) / 1000;
    scene.pause();
    scene.setProgress(progress);
    ui.timeline.value = String(Math.round(progress * 1000));
    syncScene();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && infoKey) closeInfo();
  });
  window.addEventListener("resize", () => {
    if (infoKey) syncInfo();
  });

  apply();
  void load();
}
