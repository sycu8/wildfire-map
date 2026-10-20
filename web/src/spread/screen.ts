import { project } from "../scene/geo.ts";

/** Same camera as the three.js scene: 38° vertical field, distance from zoom. */
const FOV = (38 * Math.PI) / 180;

export type MapCamera = {
  lon: number;
  lat: number;
  zoom: number;
  bearing: number;
  pitch: number;
  width: number;
  height: number;
};

export type ScreenPoint = { x: number; y: number };

type Vec3 = { x: number; y: number; z: number };

/**
 * Pixels per kilometre on the ground, looking straight down.
 * A tilted camera makes the shape shorter on screen, never larger.
 */
export function groundPixelsPerKm(zoom: number, height: number): number {
  const distance = 1_520_000 * 2 ** (5 - zoom);
  const metres = (2 * distance * Math.tan(FOV / 2)) / Math.max(1, height);
  return 1000 / metres;
}

/**
 * Project one lon/lat with the same camera the scene publishes on `#map`.
 * Returns null when the point is behind the camera or the projection is not finite.
 */
export function projectLonLat(lon: number, lat: number, y: number, camera: MapCamera, targetY: number): ScreenPoint | null {
  const frame = cameraFrame(camera, targetY);
  const placed = project(lon, lat, y);
  const rel = sub(placed, frame.eye);
  const cx = dot(rel, frame.right);
  const cy = dot(rel, frame.up);
  const cz = dot(rel, frame.back);
  if (cz >= -1) return null;
  const focal = 1 / Math.tan(FOV / 2);
  const aspect = camera.width / Math.max(1, camera.height);
  const ndcX = (focal / aspect) * (cx / -cz);
  const ndcY = focal * (cy / -cz);
  if (!Number.isFinite(ndcX) || !Number.isFinite(ndcY)) return null;
  if (Math.abs(ndcX) > 30 || Math.abs(ndcY) > 30) return null;
  return {
    x: (ndcX * 0.5 + 0.5) * camera.width,
    y: (-ndcY * 0.5 + 0.5) * camera.height,
  };
}

/**
 * Screen ring for one ellipse. Kilometres stay true: nothing is stretched to a
 * minimum pixel size. A ring that would cover the map while the model distance
 * is still small is dropped.
 */
export function projectEllipse(
  ring: readonly [number, number][],
  y: number,
  camera: MapCamera,
  targetY: number,
  headKm: number,
): ScreenPoint[] | null {
  if (camera.width < 2 || camera.height < 2 || ring.length < 4) return null;
  const points: ScreenPoint[] = [];
  for (const pair of ring) {
    const point = projectLonLat(pair[0], pair[1], y, camera, targetY);
    if (!point) return null;
    points.push(point);
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const point of points) {
    minX = Math.min(minX, point.x);
    minY = Math.min(minY, point.y);
    maxX = Math.max(maxX, point.x);
    maxY = Math.max(maxY, point.y);
  }
  const span = Math.max(maxX - minX, maxY - minY);
  const expected = Math.max(headKm, 0.05) * 2 * groundPixelsPerKm(camera.zoom, camera.height);
  const view = Math.max(camera.width, camera.height);
  if (span > view || span > Math.max(64, expected * 5)) return null;
  return points;
}

/** Observed track drawn in the scene. Longer jumps stay a few kilometres, never a province. */
export const CONE_MAX_METRES = 6_000;

export function clippedConeMetres(stepMetres: number): number | null {
  if (!Number.isFinite(stepMetres) || stepMetres < 80) return null;
  return Math.min(stepMetres, CONE_MAX_METRES);
}

/**
 * One convex ellipse in screen space, sized from the estimate and clipped to the view.
 * Built from the ground axes, so a folded lon/lat ring cannot become a ribbon.
 */
export function convexSpread(
  lon: number,
  lat: number,
  headingDeg: number,
  headKm: number,
  backKm: number,
  flankKm: number,
  y: number,
  camera: MapCamera,
  targetY: number,
): ScreenPoint[] | null {
  if (camera.width < 2 || camera.height < 2) return null;
  if (!(headKm > 0) || !Number.isFinite(headingDeg) || !Number.isFinite(backKm) || !Number.isFinite(flankKm)) return null;
  const origin = projectLonLat(lon, lat, y, camera, targetY);
  if (!origin) return null;
  const [eastLon, eastLat] = shiftKm(lon, lat, 1, 0);
  const [northLon, northLat] = shiftKm(lon, lat, 0, 1);
  const east = projectLonLat(eastLon, eastLat, y, camera, targetY);
  const north = projectLonLat(northLon, northLat, y, camera, targetY);
  if (!east || !north) return null;
  const eastVec = { x: east.x - origin.x, y: east.y - origin.y };
  const northVec = { x: north.x - origin.x, y: north.y - origin.y };
  const px = groundPixelsPerKm(camera.zoom, camera.height);
  const eastLen = Math.hypot(eastVec.x, eastVec.y);
  const northLen = Math.hypot(northVec.x, northVec.y);
  if (eastLen < px * 0.25 || eastLen > px * 3 || northLen < px * 0.12 || northLen > px * 3) return null;
  const heading = (headingDeg * Math.PI) / 180;
  const semiMajor = Math.max(0.05, (headKm + Math.max(0, backKm)) / 2);
  const center = (headKm - Math.max(0, backKm)) / 2;
  const minor = Math.max(0.05, flankKm);
  const raw: ScreenPoint[] = [];
  const steps = 24;
  for (let i = 0; i < steps; i += 1) {
    const theta = (i / steps) * Math.PI * 2;
    const along = center + semiMajor * Math.cos(theta);
    const across = minor * Math.sin(theta);
    const eastKm = along * Math.sin(heading) + across * Math.cos(heading);
    const northKm = along * Math.cos(heading) - across * Math.sin(heading);
    raw.push({
      x: origin.x + eastKm * eastVec.x + northKm * northVec.x,
      y: origin.y + eastKm * eastVec.y + northKm * northVec.y,
    });
  }
  const clipped = clipPolygon(raw, camera.width, camera.height, 1);
  return clipped.length >= 3 ? clipped : null;
}

export type ScreenBox = { x: number; y: number; width: number; height: number };

/**
 * A spot for the model caption inside the map and clear of buttons.
 * Narrower widths wrap the same words instead of running under a control.
 */
export function placeCaption(
  view: { width: number; height: number },
  anchor: { x: number; y: number },
  blockers: readonly ScreenBox[],
  size: { width: number; height: number },
): ScreenBox | null {
  const pad = 8;
  if (view.width < pad * 2 + 48 || view.height < pad * 2 + 16) return null;
  const widths = [size.width, 200, 160, 120, 96]
    .map((width) => Math.min(width, view.width - pad * 2))
    .filter((width, index, all) => width >= 72 && all.indexOf(width) === index);
  for (const maxWidth of widths) {
    const width = Math.min(size.width, maxWidth);
    const lines = Math.max(1, Math.ceil(size.width / Math.max(1, maxWidth)));
    const height = lines * Math.max(16, size.height);
    if (height > view.height - pad * 2) continue;
    const spots = [
      { x: anchor.x + 8, y: anchor.y - height - 8 },
      { x: anchor.x + 8, y: anchor.y + 12 },
      { x: anchor.x - width - 8, y: anchor.y + 12 },
      { x: pad, y: pad },
      { x: view.width - width - pad, y: pad },
      { x: pad, y: view.height - height - pad },
    ];
    for (const spot of spots) {
      const box = {
        x: Math.min(Math.max(pad, spot.x), view.width - width - pad),
        y: Math.min(Math.max(pad, spot.y), view.height - height - pad),
        width,
        height,
      };
      if (box.x < pad || box.y < pad || box.x + box.width > view.width - pad || box.y + box.height > view.height - pad) continue;
      if (blockers.some((blocker) => boxesOverlap(box, blocker))) continue;
      return box;
    }
    for (let y = pad; y <= view.height - height - pad; y += 12) {
      for (let x = pad; x <= view.width - width - pad; x += 12) {
        const box = { x, y, width, height };
        if (blockers.some((blocker) => boxesOverlap(box, blocker))) continue;
        return box;
      }
    }
  }
  return null;
}

function cameraFrame(camera: MapCamera, targetY: number): { eye: Vec3; right: Vec3; up: Vec3; back: Vec3 } {
  const target = project(camera.lon, camera.lat, targetY);
  const pitch = (camera.pitch * Math.PI) / 180;
  const bearing = (camera.bearing * Math.PI) / 180;
  const distance = 1_520_000 * 2 ** (5 - camera.zoom);
  const horizontal = distance * Math.sin(pitch);
  const eye = {
    x: target.x + Math.sin(bearing) * horizontal,
    y: target.y + distance * Math.cos(pitch),
    z: target.z + Math.cos(bearing) * horizontal,
  };
  let back = norm(sub(eye, target));
  const worldUp = { x: 0, y: 1, z: 0 };
  let right = cross(worldUp, back);
  if (Math.hypot(right.x, right.y, right.z) < 1e-8) {
    back = norm({ x: back.x, y: back.y, z: back.z + 0.0001 });
    right = cross(worldUp, back);
  }
  right = norm(right);
  return { eye, right, up: cross(back, right), back };
}

function shiftKm(lon: number, lat: number, eastKm: number, northKm: number): [number, number] {
  const lonScale = Math.max(1, 111.32 * Math.cos((lat * Math.PI) / 180));
  return [lon + eastKm / lonScale, lat + northKm / 110.574];
}

function boxesOverlap(a: ScreenBox, b: ScreenBox): boolean {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

/** Convex polygon clipped to the padded view. */
function clipPolygon(points: ScreenPoint[], width: number, height: number, pad: number): ScreenPoint[] {
  const edges = [
    { inside: (p: ScreenPoint) => p.x >= pad, cross: (a: ScreenPoint, b: ScreenPoint) => hit(a, b, (pad - a.x) / (b.x - a.x)) },
    { inside: (p: ScreenPoint) => p.x <= width - pad, cross: (a: ScreenPoint, b: ScreenPoint) => hit(a, b, (width - pad - a.x) / (b.x - a.x)) },
    { inside: (p: ScreenPoint) => p.y >= pad, cross: (a: ScreenPoint, b: ScreenPoint) => hit(a, b, (pad - a.y) / (b.y - a.y)) },
    { inside: (p: ScreenPoint) => p.y <= height - pad, cross: (a: ScreenPoint, b: ScreenPoint) => hit(a, b, (height - pad - a.y) / (b.y - a.y)) },
  ];
  let output = points;
  for (const edge of edges) {
    if (!output.length) return [];
    const input = output;
    output = [];
    for (let i = 0; i < input.length; i += 1) {
      const current = input[i];
      const previous = input[(i + input.length - 1) % input.length];
      const currentIn = edge.inside(current);
      const previousIn = edge.inside(previous);
      if (currentIn) {
        if (!previousIn) output.push(edge.cross(previous, current));
        output.push(current);
      } else if (previousIn) output.push(edge.cross(previous, current));
    }
  }
  return output.filter((point) => Number.isFinite(point.x) && Number.isFinite(point.y));
}

function hit(a: ScreenPoint, b: ScreenPoint, t: number): ScreenPoint {
  const clamped = Math.min(1, Math.max(0, t));
  return { x: a.x + (b.x - a.x) * clamped, y: a.y + (b.y - a.y) * clamped };
}

function sub(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

function dot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return { x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x };
}

function norm(a: Vec3): Vec3 {
  const length = Math.hypot(a.x, a.y, a.z) || 1;
  return { x: a.x / length, y: a.y / length, z: a.z / length };
}
