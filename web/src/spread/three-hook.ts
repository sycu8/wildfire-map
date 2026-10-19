import { loadDem, sampleDem, type DemGrid } from "../scene/dem.ts";
import { spreadFronts } from "./animate.ts";
import { projectEllipse, projectLonLat, type MapCamera } from "./screen.ts";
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
  if (!snapshot.enabled || !camera || fronts.length === 0) {
    hideSvg(svg);
    return;
  }
  svg.removeAttribute("hidden");
  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  svg.replaceChildren();
  const pitch = camera.pitch;
  const flatten = Math.min(1, Math.max(0, pitch / 58));
  const targetY = lift(camera.lon, camera.lat, flatten);
  let labelled = false;
  fronts.forEach((front, index) => {
    const y = lift(front.lon, front.lat, flatten);
    const points = projectEllipse(front.ring, y, camera, targetY, front.headKm);
    if (!points) return;
    const shape = document.createElementNS("http://www.w3.org/2000/svg", "path");
    shape.setAttribute("d", `${points.map((point, i) => `${i === 0 ? "M" : "L"}${point.x.toFixed(1)} ${point.y.toFixed(1)}`).join(" ")} Z`);
    shape.setAttribute("fill", "rgba(154, 52, 18, 0.16)");
    shape.setAttribute("stroke", "#9a3412");
    shape.setAttribute("stroke-width", index === 0 ? "2" : "1.5");
    shape.setAttribute("stroke-linejoin", "round");
    svg.append(shape);
    if (labelled || !snapshot.label) return;
    const anchor = projectLonLat(front.head[0], front.head[1], y, camera, targetY) ?? points[0];
    if (!anchor) return;
    const text = document.createElementNS("http://www.w3.org/2000/svg", "text");
    const placed = labelPoint(canvas.parentElement, anchor, width, height);
    text.dataset.testid = "spread-label";
    text.setAttribute("x", String(Math.round(placed.x)));
    text.setAttribute("y", String(Math.round(placed.y)));
    text.setAttribute("fill", "#1c1917");
    text.setAttribute("stroke", "#fffcf7");
    text.setAttribute("stroke-width", "3");
    text.setAttribute("paint-order", "stroke");
    text.setAttribute("font-size", "13");
    text.setAttribute("font-family", "Be Vietnam Pro, sans-serif");
    text.textContent = snapshot.label;
    svg.append(text);
    labelled = true;
  });
  if (!svg.childNodes.length) hideSvg(svg);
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

/** Keep the model-estimate label on the map, above the timeline. */
function labelPoint(
  host: HTMLElement | null,
  anchor: { x: number; y: number },
  width: number,
  height: number,
): { x: number; y: number } {
  const textWidth = 230;
  let x = anchor.x + 8;
  let y = anchor.y - 10;
  if (x + textWidth > width - 8) x = Math.max(8, width - textWidth - 8);
  if (y < 18) y = Math.min(height - 12, anchor.y + 16);
  const dock = host?.querySelector(".dock");
  if (dock instanceof HTMLElement && host) {
    const mapBox = host.getBoundingClientRect();
    const dockBox = dock.getBoundingClientRect();
    const top = dockBox.top - mapBox.top;
    if (dockBox.height > 8 && y > top - 4) y = Math.max(18, top - 8);
  }
  return { x, y };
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
