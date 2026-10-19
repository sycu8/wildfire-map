import * as THREE from "three";
import { loadDem, sampleDem, type DemGrid } from "../scene/dem.ts";
import { project } from "../scene/geo.ts";
import { spreadFronts } from "./animate.ts";
import { spreadSnapshot } from "./state.ts";

const MARK = Symbol.for("firetrace.spread.look");
const EXAG = 16;

type LookAt = (this: THREE.Object3D, x: number | THREE.Vector3, y?: number, z?: number) => void;
type Marked = LookAt & { [MARK]?: boolean };

let camera: THREE.PerspectiveCamera | null = null;
let grid: DemGrid | null = null;
const world = new THREE.Vector3();

/**
 * Draw the spread cones as an SVG over the canvas.
 * The scene file is left alone so terrain and hotspot work can land beside this.
 * The overlay does not take pointer events, so drag and pinch stay on the map.
 */
export function installSpreadHook(): () => void {
  const proto = THREE.Object3D.prototype;
  const current = proto.lookAt as Marked;
  if (!current[MARK]) {
    const original = current;
    const wrapped: Marked = function (this: THREE.Object3D, x, y, z) {
      if ((this as THREE.PerspectiveCamera).isPerspectiveCamera) camera = this as THREE.PerspectiveCamera;
      return original.call(this, x, y as number, z as number);
    };
    wrapped[MARK] = true;
    proto.lookAt = wrapped as THREE.Object3D["lookAt"];
  }
  void loadDem()
    .then((value) => {
      grid = value;
    })
    .catch(() => {
      grid = null;
    });
  let alive = true;
  const tick = (): void => {
    if (!alive) return;
    requestAnimationFrame(tick);
    paintFrame();
  };
  requestAnimationFrame(tick);
  return () => {
    alive = false;
    const look = proto.lookAt as Marked;
    if (look[MARK]) proto.lookAt = current;
  };
}

function paintFrame(): void {
  const map = document.getElementById("map");
  const canvas = map?.querySelector("canvas");
  if (!(map instanceof HTMLElement) || !(canvas instanceof HTMLCanvasElement)) return;
  if (map.dataset.engine !== "three" || !camera) {
    const svg = map.querySelector("[data-testid='spread-overlay']");
    if (svg instanceof SVGSVGElement) hideSvg(svg);
    return;
  }
  try {
    paintSpread(map, canvas, camera);
  } catch {
    /* A bad frame must not stop the map. */
  }
}

function paintSpread(map: HTMLElement, canvas: HTMLCanvasElement, view: THREE.PerspectiveCamera): void {
  const host = canvas.parentElement;
  if (!host) return;
  const svg = ensureSvg(host);
  const snapshot = spreadSnapshot();
  const fronts = spreadFronts(snapshot).filter((front) => front.ring.length > 3);
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (!snapshot.enabled || width < 2 || height < 2 || fronts.length === 0) {
    hideSvg(svg);
    return;
  }
  svg.removeAttribute("hidden");
  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  svg.replaceChildren();
  const pitch = Number(map.dataset.pitch);
  const flatten = Number.isFinite(pitch) ? Math.min(1, Math.max(0, pitch / 58)) : 1;
  let labelled = false;
  fronts.forEach((front, index) => {
    const y = lift(front.lon, front.lat, flatten);
    const origin = toScreen(view, front.lon, front.lat, y, width, height);
    if (!origin) return;
    const raw = front.ring
      .map((pair) => toScreen(view, pair[0], pair[1], y, width, height))
      .filter((point): point is { x: number; y: number } => point != null);
    if (raw.length < 4) return;
    const points = stretch(origin, raw, 46, width, height);
    const shape = document.createElementNS("http://www.w3.org/2000/svg", "path");
    shape.setAttribute("d", `${points.map((point, i) => `${i === 0 ? "M" : "L"}${point.x.toFixed(1)} ${point.y.toFixed(1)}`).join(" ")} Z`);
    shape.setAttribute("fill", index === 0 ? "rgba(154, 52, 18, 0.16)" : "rgba(154, 52, 18, 0.1)");
    shape.setAttribute("stroke", "#9a3412");
    shape.setAttribute("stroke-width", index === 0 ? "2.5" : "1.5");
    shape.setAttribute("stroke-linejoin", "round");
    svg.append(shape);
    if (labelled || !snapshot.label) return;
    const head = toScreen(view, front.head[0], front.head[1], y, width, height);
    const anchor = head ? stretch(origin, [head], 46, width, height)[0] : points[0];
    if (!anchor) return;
    const text = document.createElementNS("http://www.w3.org/2000/svg", "text");
    const placed = labelPoint(host, anchor, width, height);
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

function lift(lon: number, lat: number, flatten: number): number {
  const metres = grid ? sampleDem(grid, lon, lat) : 0;
  return metres * EXAG * flatten + 40;
}

/** Keep the model-estimate label on the map, above the timeline. */
function labelPoint(
  host: HTMLElement,
  anchor: { x: number; y: number },
  width: number,
  height: number,
): { x: number; y: number } {
  const textWidth = 230;
  let x = anchor.x + 8;
  let y = anchor.y - 10;
  if (x + textWidth > width - 8) x = Math.max(8, width - textWidth - 8);
  if (y < 18) y = Math.min(height - 12, anchor.y + 16);
  const dock = host.querySelector(".dock");
  if (dock instanceof HTMLElement) {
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

function toScreen(
  view: THREE.Camera,
  lon: number,
  lat: number,
  y: number,
  width: number,
  height: number,
): { x: number; y: number } | null {
  const placed = project(lon, lat, 0);
  world.set(placed.x, y, placed.z);
  world.project(view);
  if (world.z < -1 || world.z > 1) return null;
  return { x: (world.x * 0.5 + 0.5) * width, y: (-world.y * 0.5 + 0.5) * height };
}

/** Keep a short cone readable. The kilometres in the panel stay the model distance. */
function stretch(
  origin: { x: number; y: number },
  points: { x: number; y: number }[],
  minPx: number,
  width: number,
  height: number,
): { x: number; y: number }[] {
  if (origin.x < 0 || origin.y < 0 || origin.x > width || origin.y > height) return points;
  let max = 0;
  for (const point of points) max = Math.max(max, Math.hypot(point.x - origin.x, point.y - origin.y));
  if (max >= minPx || max < 0.5) return points;
  const scale = minPx / max;
  return points.map((point) => ({
    x: origin.x + (point.x - origin.x) * scale,
    y: origin.y + (point.y - origin.y) * scale,
  }));
}
