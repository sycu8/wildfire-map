export type FrameStats = {
  frames: number;
  fps: number;
  avgMs: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  worstMs: number;
};

function percentile(sorted: number[], p: number): number {
  if (!sorted.length) return 0;
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[index]!;
}

const round = (value: number): number => Math.round(value * 10) / 10;

/** Frame-to-frame intervals in milliseconds. Gaps over a second (a hidden tab) are dropped. */
export function frameStats(deltas: number[]): FrameStats {
  const kept = deltas.filter((delta) => delta > 0 && delta < 1000);
  const sorted = [...kept].sort((a, b) => a - b);
  const total = kept.reduce((sum, delta) => sum + delta, 0);
  const avg = kept.length ? total / kept.length : 0;
  return {
    frames: kept.length,
    fps: avg ? round(1000 / avg) : 0,
    avgMs: round(avg),
    p50Ms: round(percentile(sorted, 50)),
    p95Ms: round(percentile(sorted, 95)),
    p99Ms: round(percentile(sorted, 99)),
    worstMs: round(sorted.at(-1) ?? 0),
  };
}

/** Rolling window of recent frame intervals for the live readout. */
export class FrameWindow {
  private readonly values: number[] = [];
  private readonly size: number;

  constructor(size = 120) {
    this.size = size;
  }

  push(delta: number): void {
    this.values.push(delta);
    if (this.values.length > this.size) this.values.shift();
  }

  stats(): FrameStats {
    return frameStats(this.values);
  }
}
