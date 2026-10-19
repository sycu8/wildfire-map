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
  if (span > Math.max(64, expected * 5)) return null;
  return points;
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
