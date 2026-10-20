import assert from "node:assert/strict";
import test from "node:test";
import {
  angleDelta,
  cameraAngles,
  distanceFromZoom,
  gestureOrigin,
  gestureStep,
  orderedPointers,
  pinchScale,
  zoomFromDistance,
} from "./gesture-math.ts";

test("pinch scale stays at 1 until the fingers actually move", () => {
  assert.equal(pinchScale(0, 80), 1);
  assert.equal(pinchScale(80, 0), 1);
  assert.equal(pinchScale(Number.NaN, 80), 1);
  assert.equal(pinchScale(100, 100), 1);
  assert.equal(pinchScale(100, 150), 1.5);
});

test("the first two-finger sample does not zoom, twist, or tilt", () => {
  const start = gestureOrigin({ x: 100, y: 200 }, { x: 180, y: 200 });
  assert.ok(start);
  const step = gestureStep(start, { x: 100, y: 200 }, { x: 180, y: 200 }, 800);
  assert.equal(step.scale, 1);
  assert.equal(step.twist, 0);
  assert.equal(step.tilt, 0);
});

test("a later pinch sample zooms from the previous finger distance", () => {
  const start = gestureOrigin({ x: 120, y: 200 }, { x: 200, y: 200 });
  assert.ok(start);
  const spread = gestureStep(start, { x: 100, y: 200 }, { x: 220, y: 200 }, 800);
  assert.ok(Math.abs(spread.scale - 1.5) < 1e-9);
  assert.ok(Math.abs(spread.twist) < 1e-9);
  const held = gestureStep(spread.origin, { x: 100, y: 200 }, { x: 220, y: 200 }, 800);
  assert.equal(held.scale, 1);
});

test("sorting by pointer id keeps a pinch from flipping by half a turn", () => {
  const low = { id: 3, x: 100, y: 200 };
  const high = { id: 9, x: 180, y: 200 };
  const forward = orderedPointers([low, high]);
  const backward = orderedPointers([high, low]);
  assert.ok(forward && backward);
  assert.equal(forward[0].id, backward[0].id);
  const origin = gestureOrigin(forward[0], forward[1]);
  assert.ok(origin);
  const stable = gestureStep(origin, backward[0], backward[1], 800);
  assert.ok(Math.abs(stable.twist) < 1e-9);
  const flipped = gestureStep(origin, high, low, 800);
  assert.ok(Math.abs(Math.abs(flipped.twist) - Math.PI) < 1e-6);
});

test("twist uses the short turn and tilt follows the pinch centre", () => {
  assert.ok(Math.abs(angleDelta(Math.PI - 0.1, -Math.PI + 0.1) - 0.2) < 1e-9);
  const start = gestureOrigin({ x: 100, y: 100 }, { x: 180, y: 100 });
  assert.ok(start);
  const turned = gestureStep(start, { x: 140, y: 60 }, { x: 140, y: 140 }, 400);
  assert.ok(Math.abs(turned.twist - Math.PI / 2) < 1e-9);
  const dropped = gestureStep(start, { x: 100, y: 180 }, { x: 180, y: 180 }, 400);
  assert.ok(dropped.tilt > 0.2);
});

test("camera distance and angles round-trip", () => {
  const zoom = 4.62;
  const distance = distanceFromZoom(zoom);
  assert.ok(Math.abs(zoomFromDistance(distance) - zoom) < 1e-9);
  const pitch = (58 * Math.PI) / 180;
  const bearing = (-16 * Math.PI) / 180;
  const offsetX = Math.sin(bearing) * distance * Math.sin(pitch);
  const offsetY = distance * Math.cos(pitch);
  const offsetZ = Math.cos(bearing) * distance * Math.sin(pitch);
  const angles = cameraAngles(offsetX, offsetY, offsetZ);
  assert.ok(Math.abs(angles.pitch - 58) < 1e-6);
  assert.ok(Math.abs(angles.bearing - -16) < 1e-6);
  assert.ok(Math.abs(zoomFromDistance(angles.distance) - zoom) < 1e-6);
});
