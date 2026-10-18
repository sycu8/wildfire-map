import { MapControls } from "three/addons/controls/MapControls.js";
import type { PerspectiveCamera } from "three";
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
};

/**
 * MapControls with one-finger pan and a two-finger pinch that also twists and tilts.
 * The pinch baseline is the finger distance at gesture start, so the first sample
 * cannot scale the camera from zero.
 */
export function createFireControls(camera: PerspectiveCamera, element: HTMLElement): MapControls {
  const controls = new MapControls(camera, element) as GestureHost;
  // Screen-space pan stays incremental, including while damping is on.
  controls.screenSpacePanning = true;
  controls.enableDamping = true;
  controls.dampingFactor = 0.14;
  controls.zoomSpeed = 0.7;
  controls.rotateSpeed = 0.8;
  controls.panSpeed = 0.85;
  controls.zoomToCursor = false;
  controls.minDistance = distanceFromZoom(11);
  controls.maxDistance = distanceFromZoom(2.2);
  controls.minPolarAngle = 0;
  controls.maxPolarAngle = (70 * Math.PI) / 180;
  element.style.touchAction = "none";

  let origin: GestureOrigin | null = null;
  const originalStart = controls._handleTouchStartDollyRotate.bind(controls);

  controls._handleTouchStartDollyRotate = (event: PointerEvent) => {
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
    if (!controls.enableRotate) return;
    if (Math.abs(step.twist) > 1e-4) controls._rotateLeft(-step.twist * controls.rotateSpeed);
    if (Math.abs(step.tilt) > 1e-4) controls._rotateUp(step.tilt * controls.rotateSpeed);
  };

  return controls;
}

function sample(event: PointerEvent): PointerSample {
  return { x: event.pageX, y: event.pageY };
}
