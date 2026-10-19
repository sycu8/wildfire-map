import * as THREE from "three";
import { project, unproject } from "./geo.ts";

type Cam = { lon: number; lat: number; zoom: number; pitch: number; bearing: number };

type PointerSession = {
  id: number;
  x: number;
  y: number;
  mode: "pan" | "rotate";
  cam: Cam;
  moved: boolean;
  hit: THREE.Vector3 | null;
};

export type PointerHost = {
  element: HTMLElement;
  dom: HTMLElement;
  camera: THREE.PerspectiveCamera;
  /** When this returns false, touch controls own the camera. */
  enabled?: () => boolean;
  isFlat: () => boolean;
  getCam: () => Cam;
  setCam: (cam: Cam) => void;
  cancelFlight: () => void;
  redraw: () => void;
  onDrag: () => void;
  maxZoom: () => number;
};

const MIN_ZOOM = 3.2;
const LON_MIN = 96;
const LON_MAX = 124;
const LAT_MIN = 0;
const LAT_MAX = 28;

/** Buttons, sliders, and floating panels keep their own gestures. */
export function isMapChrome(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(target.closest("button, a, input, textarea, select, label, .compare, .dock"));
}

/**
 * Left-drag pans. Wheel zooms. Right-drag and ctrl-drag rotate while the view is 3D.
 * The scene had no pointer camera before this, so a desktop drag did not move the map.
 */
export function bindScenePointer(host: PointerHost): () => void {
  const raycaster = new THREE.Raycaster();
  const ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  let session: PointerSession | null = null;
  const live = () => host.enabled?.() !== false;
  host.dom.style.touchAction = "none";

  const groundAt = (clientX: number, clientY: number): THREE.Vector3 | null => {
    const rect = host.dom.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) return null;
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    raycaster.setFromCamera(ndc, host.camera);
    const hit = new THREE.Vector3();
    return raycaster.ray.intersectPlane(ground, hit);
  };

  const onDown = (event: PointerEvent) => {
    if (!live()) return;
    if (event.button !== 0 && event.button !== 2) return;
    if (isMapChrome(event.target)) return;
    const rotate = !host.isFlat() && (event.button === 2 || event.ctrlKey || event.metaKey);
    host.cancelFlight();
    session = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      mode: rotate ? "rotate" : "pan",
      cam: { ...host.getCam() },
      moved: false,
      hit: groundAt(event.clientX, event.clientY),
    };
    host.element.setPointerCapture(event.pointerId);
  };

  const onMove = (event: PointerEvent) => {
    if (!session || event.pointerId !== session.id) return;
    const dx = event.clientX - session.x;
    const dy = event.clientY - session.y;
    if (!session.moved && dx * dx + dy * dy < 16) return;
    session.moved = true;
    event.preventDefault();
    const next = { ...session.cam };
    if (session.mode === "rotate") {
      next.bearing = session.cam.bearing + dx * 0.25;
      next.pitch = clamp(session.cam.pitch - dy * 0.2, 8, 75);
    } else {
      host.setCam(session.cam);
      const hit = groundAt(event.clientX, event.clientY);
      if (session.hit && hit) {
        const origin = project(session.cam.lon, session.cam.lat);
        const shifted = unproject(origin.x + (session.hit.x - hit.x), origin.z + (session.hit.z - hit.z));
        next.lon = clamp(shifted.lon, LON_MIN, LON_MAX);
        next.lat = clamp(shifted.lat, LAT_MIN, LAT_MAX);
      } else {
        const rect = host.dom.getBoundingClientRect();
        const distance = 1_520_000 * 2 ** (5 - session.cam.zoom);
        const perPixel = (2 * distance * Math.tan((38 * Math.PI) / 360)) / Math.max(1, rect.height);
        const bearing = (session.cam.bearing * Math.PI) / 180;
        const east = dx * perPixel;
        const north = -dy * perPixel;
        const worldX = east * Math.cos(bearing) + north * Math.sin(bearing);
        const worldZ = -east * Math.sin(bearing) + north * Math.cos(bearing);
        const origin = project(session.cam.lon, session.cam.lat);
        const shifted = unproject(origin.x - worldX, origin.z - worldZ);
        next.lon = clamp(shifted.lon, LON_MIN, LON_MAX);
        next.lat = clamp(shifted.lat, LAT_MIN, LAT_MAX);
      }
    }
    host.setCam(next);
    host.redraw();
  };

  const finish = (event: PointerEvent) => {
    if (!session || event.pointerId !== session.id) return;
    if (session.moved) host.onDrag();
    session = null;
    if (host.element.hasPointerCapture(event.pointerId)) host.element.releasePointerCapture(event.pointerId);
  };

  const onWheel = (event: WheelEvent) => {
    if (!live()) return;
    if (isMapChrome(event.target)) return;
    event.preventDefault();
    host.cancelFlight();
    const cam = host.getCam();
    const scale = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 400 : 1;
    const steps = (event.deltaY * scale) / 120;
    host.setCam({ ...cam, zoom: clamp(cam.zoom - steps * 0.35, MIN_ZOOM, host.maxZoom()) });
    host.redraw();
  };

  const onMenu = (event: Event) => {
    if (!isMapChrome(event.target)) event.preventDefault();
  };

  host.element.addEventListener("pointerdown", onDown);
  host.element.addEventListener("pointermove", onMove);
  host.element.addEventListener("pointerup", finish);
  host.element.addEventListener("pointercancel", finish);
  host.element.addEventListener("wheel", onWheel, { passive: false });
  host.element.addEventListener("contextmenu", onMenu);
  return () => {
    host.element.removeEventListener("pointerdown", onDown);
    host.element.removeEventListener("pointermove", onMove);
    host.element.removeEventListener("pointerup", finish);
    host.element.removeEventListener("pointercancel", finish);
    host.element.removeEventListener("wheel", onWheel);
    host.element.removeEventListener("contextmenu", onMenu);
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
