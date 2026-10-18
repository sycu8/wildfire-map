import { MapControls } from "three/addons/controls/MapControls.js";
import type { PerspectiveCamera, Spherical, Vector3 } from "three";
import { distanceFromZoom, gestureOrigin, gestureStep, type GestureOrigin, type PointerSample } from "./gesture-math.ts";

type TouchPoint = { x: number; y: number };

type GestureHost = MapControls & {
  domElement: HTMLElement;
  _handleTouchStartDollyRotate: (event: PointerEvent) => void;
  _handleTouchMoveDollyRotate: (event: PointerEvent) => void;
  _getSecondPointerPosition: (event: PointerEvent) => TouchPoint | undefined;
  _dollyOut: (scale: number) => void;
  _rotateLeft: (angle: number) => void;
  _rotateUp: (angle: number) => void;
  _panOffset: Vector3;
  _sphericalDelta: Spherical;
  _scale: number;
};

/**
 * MapControls with one-finger pan and a two-finger pinch that also twists and tilts.
 * Pan speed is 1 and damping stays off so a finger still on the glass is not left short.
 * The pinch baseline is the finger distance at gesture start, and any leftover pan is
 * dropped when the second finger lands so the first pinch sample cannot jump.
 */
export function createFireControls(camera: PerspectiveCamera, element: HTMLElement): MapControls {
  const controls = new MapControls(camera, element) as GestureHost;
  // Screen-space pan is incremental. The world-plane pan replaces the offset each move.
  controls.screenSpacePanning = true;
  controls.enableDamping = false;
  controls.panSpeed = 1;
  controls.zoomSpeed = 0.7;
  controls.rotateSpeed = 0.8;
  controls.zoomToCursor = false;
  controls.minDistance = distanceFromZoom(11);
  controls.maxDistance = distanceFromZoom(2.2);
  controls.minPolarAngle = 0;
  controls.maxPolarAngle = (70 * Math.PI) / 180;
  element.style.touchAction = "none";

  let origin: GestureOrigin | null = null;
  const originalStart = controls._handleTouchStartDollyRotate.bind(controls);

  controls._handleTouchStartDollyRotate = (event: PointerEvent) => {
    clearGestureInertia(controls);
    originalStart(event);
    const other = controls._getSecondPointerPosition(event);
    origin = other ? gestureOrigin(sample(event), other) : null;
  };

  controls._handleTouchMoveDollyRotate = (event: PointerEvent) => {
    const other = controls._getSecondPointerPosition(event);
    if (!other) return;
    const current = sample(event);
    if (!origin) {
      // Missed the start event: adopt this sample and wait for the next one.
      origin = gestureOrigin(current, other);
      return;
    }
    const step = gestureStep(origin, current, other, controls.domElement.clientHeight || 1);
    origin = step.origin;
    if (controls.enableZoom && step.scale !== 1) controls._dollyOut(step.scale);
    // Flat / 2D locks rotation. Twist and tilt belong to the raised view only.
    if (!controls.enableRotate) return;
    if (Math.abs(step.twist) > 1e-4) controls._rotateLeft(-step.twist * controls.rotateSpeed);
    if (Math.abs(step.tilt) > 1e-4) controls._rotateUp(step.tilt * controls.rotateSpeed);
  };

  return controls;
}

/** Drop pan and tilt that have not been applied yet. */
export function clearGestureInertia(controls: MapControls): void {
  const host = controls as GestureHost;
  host._panOffset.set(0, 0, 0);
  host._sphericalDelta.set(0, 0, 0);
  host._scale = 1;
}

/** Phones pan, pinch, and (in 3D) twist. A desktop pointer does not orbit the scene. */
export function configureFireControls(controls: MapControls, phone: boolean, flat: boolean): void {
  controls.enablePan = phone;
  controls.enableZoom = phone;
  controls.enableRotate = phone && !flat;
  controls.minPolarAngle = 0;
  // A flat map stays top-down. Desktop keeps the raised camera; only the pointer is locked.
  controls.maxPolarAngle = flat ? 0.02 : (70 * Math.PI) / 180;
  if (!controls.enableRotate) clearGestureInertia(controls);
}

function sample(event: PointerEvent): PointerSample {
  return { x: event.pageX, y: event.pageY };
}
