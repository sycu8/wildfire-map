import { generateSynthetic } from "./synth.js";

const SEED = 20261018;

export async function loadFires() {
  const response = await fetch("/data/firms-vietnam.json");
  if (!response.ok) throw new Error(`fire sample ${response.status}`);
  return response.json();
}

export function buildPoints(data, mode) {
  const real = data.points.map((point) => ({ ...point, source: "viirs" }));
  if (mode === "real") {
    return { points: real, realCount: real.length, syntheticCount: 0 };
  }
  const target = Number(mode);
  const need = Math.max(0, target - real.length);
  const synthetic = need
    ? generateSynthetic(data.mask, need, SEED + target, data.window.startMs, data.window.endMs)
    : [];
  return {
    points: real.concat(synthetic),
    realCount: real.length,
    syntheticCount: synthetic.length,
  };
}

export function visibleUntil(points, frac, window) {
  const t = window.startMs + frac * (window.endMs - window.startMs);
  return points.filter((point) => point.t <= t);
}
