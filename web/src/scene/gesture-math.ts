export type PointerSample = { x: number; y: number };

export type IdentifiedPointer = PointerSample & { id: number };

/** Stable left-to-right order. The event target is not a stable "first" finger. */
export function orderedPointers(points: IdentifiedPointer[]): [IdentifiedPointer, IdentifiedPointer] | null {
  if (points.length < 2) return null;
  const sorted = points.slice().sort((a, b) => a.id - b.id);
  const first = sorted[0];
  const second = sorted[1];
  if (!first || !second) return null;
  return [first, second];
}

/** Same scale the three.js scene uses to place the camera. */
export const CAMERA_SCALE = 1_520_000;

export function distanceFromZoom(zoom: number): number {
  return CAMERA_SCALE * 2 ** (5 - zoom);
}

export function zoomFromDistance(distance: number): number {
  if (!(distance > 0)) return 5;
  return 5 - Math.log2(distance / CAMERA_SCALE);
}

export function fingerDistance(a: PointerSample, b: PointerSample): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function fingerAngle(a: PointerSample, b: PointerSample): number {
  return Math.atan2(b.y - a.y, b.x - a.x);
}

/** Shortest signed turn from `from` to `to`, in radians. */
export function angleDelta(from: number, to: number): number {
  let delta = to - from;
  const turn = Math.PI * 2;
  while (delta > Math.PI) delta -= turn;
  while (delta < -Math.PI) delta += turn;
  return delta;
}

/**
 * Ratio of the current pinch to the pinch that opened the gesture.
 * An unknown or zero start returns 1 so the camera does not jump.
 */
export function pinchScale(startDistance: number, distance: number): number {
  if (!(startDistance > 0) || !(distance > 0)) return 1;
  return distance / startDistance;
}

export function cameraAngles(
  offsetX: number,
  offsetY: number,
  offsetZ: number,
): { pitch: number; bearing: number; distance: number } {
  const distance = Math.hypot(offsetX, offsetY, offsetZ);
  if (!(distance > 0)) return { pitch: 0, bearing: 0, distance: 0 };
  const pitch = (Math.acos(Math.min(1, Math.max(-1, offsetY / distance))) * 180) / Math.PI;
  const bearing = (Math.atan2(offsetX, offsetZ) * 180) / Math.PI;
  return { pitch, bearing, distance };
}

export type GestureOrigin = {
  distance: number;
  angle: number;
  midY: number;
};

export function gestureOrigin(a: PointerSample, b: PointerSample): GestureOrigin | null {
  const distance = fingerDistance(a, b);
  if (!(distance > 0)) return null;
  return { distance, angle: fingerAngle(a, b), midY: (a.y + b.y) / 2 };
}

export type GestureStep = {
  /** 1 when the fingers have not spread or the baseline is missing. */
  scale: number;
  /** Radians of twist since the previous sample. */
  twist: number;
  /** Radians of tilt from the vertical travel of the pinch centre. */
  tilt: number;
  origin: GestureOrigin;
};

/**
 * One sample of a two-finger gesture.
 * The first sample after a fresh origin is measured against that origin,
 * so a pointer that has not moved yet leaves the camera where it is.
 */
export function gestureStep(
  origin: GestureOrigin,
  a: PointerSample,
  b: PointerSample,
  height: number,
): GestureStep {
  const distance = fingerDistance(a, b);
  const scale = pinchScale(origin.distance, distance);
  const angle = distance > 0 ? fingerAngle(a, b) : origin.angle;
  const twist = angleDelta(origin.angle, angle);
  const midY = (a.y + b.y) / 2;
  const tilt = height > 0 ? ((midY - origin.midY) / height) * Math.PI * 0.65 : 0;
  return {
    scale,
    twist,
    tilt,
    origin: {
      distance: distance > 0 ? distance : origin.distance,
      angle,
      midY,
    },
  };
}
