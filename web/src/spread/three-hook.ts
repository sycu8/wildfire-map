import { loadDem, sampleDem, type DemGrid } from "../scene/dem.ts";
import { spreadFronts } from "./animate.ts";
import { convexSpread, placeCaption, projectLonLat, type MapCamera, type ScreenBox } from "./screen.ts";
import { onSpread, spreadSnapshot } from "./state.ts";

const EXAG = 16;

let grid: DemGrid | null = null;

/**
 * Draw the spread ellipses as an SVG over the canvas.
 * The scene file is left alone. The overlay does not take pointer events.
 * It repaints when the spread snapshot or the published camera changes,
 * and it does not patch three.js.
 */
export function installSpreadHook(): () => void {
  const map = document.getElementById("map");
  void loadDem()
    .then((value) => {
      grid = value;
      paint();
    })
    .catch(() => {
      grid = null;
    });
  const observer = new MutationObserver(() => paint());
  if (map) observer.observe(map, { attributes: true, attributeFilter: ["data-lon", "data-lat", "data-zoom", "data-bearing", "data-pitch", "data-engine"] });
  const resized = new ResizeObserver(() => paint());
  if (map) resized.observe(map);
  const stopSpread = onSpread(() => paint());
  paint();
  return () => {
    stopSpread();
    observer.disconnect();
    resized.disconnect();
    if (map) map.querySelector("[data-testid='spread-overlay']")?.remove();
    map?.querySelector("[data-testid='spread-label']")?.remove();
  };
}

function paint(): void {
  const map = document.getElementById("map");
  const canvas = map?.querySelector("canvas");
  if (!(map instanceof HTMLElement) || !(canvas instanceof HTMLCanvasElement)) return;
  const host = canvas.parentElement;
  if (!host) return;
  const svg = ensureSvg(host);
  if (map.dataset.engine !== "three") {
    hideSvg(svg);
    host.querySelector("[data-testid='spread-label']")?.remove();
    return;
  }
  try {
    paintSpread(map, canvas, svg);
  } catch {
    hideSvg(svg);
  }
}

function paintSpread(map: HTMLElement, canvas: HTMLCanvasElement, svg: SVGSVGElement): void {
  const snapshot = spreadSnapshot();
  const fronts = spreadFronts(snapshot);
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  const camera = readCamera(map, width, height);
  const host = canvas.parentElement;
  if (!snapshot.enabled || !camera || fronts.length === 0 || !host) {
    hideSvg(svg);
    host?.querySelector("[data-testid='spread-label']")?.remove();
    return;
  }
  svg.removeAttribute("hidden");
  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  svg.replaceChildren();
  const pitch = camera.pitch;
  const flatten = Math.min(1, Math.max(0, pitch / 58));
  const targetY = lift(camera.lon, camera.lat, flatten);
  let anchor: { x: number; y: number } | null = null;
  fronts.forEach((front, index) => {
    const y = lift(front.lon, front.lat, flatten);
    const points = convexSpread(front.lon, front.lat, front.headingDeg, front.headKm, front.backKm, front.flankKm, y, camera, targetY);
    if (!points) return;
    const shape = document.createElementNS("http://www.w3.org/2000/svg", "path");
    shape.setAttribute("d", `${points.map((point, i) => `${i === 0 ? "M" : "L"}${point.x.toFixed(1)} ${point.y.toFixed(1)}`).join(" ")} Z`);
    shape.setAttribute("fill", "rgba(154, 52, 18, 0.16)");
    shape.setAttribute("stroke", "#9a3412");
    shape.setAttribute("stroke-width", index === 0 ? "2" : "1.5");
    shape.setAttribute("stroke-linejoin", "round");
    svg.append(shape);
    if (anchor) return;
    anchor = projectLonLat(front.head[0], front.head[1], y, camera, targetY) ?? points[Math.floor(points.length / 2)] ?? null;
  });
  if (!svg.childNodes.length) {
    hideSvg(svg);
    host.querySelector("[data-testid='spread-label']")?.remove();
    return;
  }
  paintLabel(host, snapshot.label, anchor ?? { x: 16, y: 16 }, width, height);
}

function readCamera(map: HTMLElement, width: number, height: number): MapCamera | null {
  const lon = Number(map.dataset.lon);
  const lat = Number(map.dataset.lat);
  const zoom = Number(map.dataset.zoom);
  const bearing = Number(map.dataset.bearing);
  const pitch = Number(map.dataset.pitch);
  if (![lon, lat, zoom, bearing, pitch].every(Number.isFinite)) return null;
  return { lon, lat, zoom, bearing, pitch, width, height };
}

function lift(lon: number, lat: number, flatten: number): number {
  const metres = grid ? sampleDem(grid, lon, lat) : 0;
  return metres * EXAG * flatten;
}

const BLOCKERS = ".compare, .dock, .topbar, .map-credit, .panel, .pill, button";

/** HTML caption so the sentence can wrap, placed clear of every control on the map. */
function paintLabel(host: HTMLElement, text: string, anchor: { x: number; y: number }, width: number, height: number): void {
  if (!text) {
    host.querySelector("[data-testid='spread-label']")?.remove();
    return;
  }
  let label = host.querySelector<HTMLElement>("[data-testid='spread-label']");
  if (!label) {
    label = document.createElement("p");
    label.dataset.testid = "spread-label";
    label.className = "spread-map-label";
    host.append(label);
  }
  label.textContent = text;
  const mapBox = host.getBoundingClientRect();
  const blockers = blockerBoxes(mapBox);
  label.style.whiteSpace = "nowrap";
  label.style.maxWidth = "none";
  const natural = Math.max(72, label.offsetWidth);
  const line = Math.max(16, label.offsetHeight);
  label.style.whiteSpace = "normal";
  const placed = placeCaption({ width, height }, anchor, blockers, { width: natural, height: line });
  if (!placed) {
    label.remove();
    return;
  }
  label.style.left = `${Math.round(placed.x)}px`;
  label.style.top = `${Math.round(placed.y)}px`;
  label.style.maxWidth = `${Math.round(placed.width)}px`;
}

function blockerBoxes(mapBox: DOMRect): ScreenBox[] {
  const boxes: ScreenBox[] = [];
  for (const node of document.querySelectorAll(BLOCKERS)) {
    if (!(node instanceof HTMLElement) || node.closest("[data-testid='spread-label']")) continue;
    if (node.hidden || node.closest("[hidden]")) continue;
    const box = node.getBoundingClientRect();
    if (box.width < 2 || box.height < 2) continue;
    if (box.right < mapBox.left || box.left > mapBox.right || box.bottom < mapBox.top || box.top > mapBox.bottom) continue;
    boxes.push({
      x: box.left - mapBox.left,
      y: box.top - mapBox.top,
      width: box.width,
      height: box.height,
    });
  }
  return boxes;
}

function hideSvg(svg: SVGSVGElement): void {
  svg.setAttribute("hidden", "");
  svg.replaceChildren();
}

function ensureSvg(host: HTMLElement): SVGSVGElement {
  const existing = host.querySelector<SVGSVGElement>("[data-testid='spread-overlay']");
  if (existing) return existing;
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.dataset.testid = "spread-overlay";
  svg.classList.add("spread-overlay");
  svg.setAttribute("aria-hidden", "true");
  host.append(svg);
  return svg;
}
