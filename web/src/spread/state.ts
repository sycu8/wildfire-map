export type SpreadFire = {
  lon: number;
  lat: number;
  time: number;
  frp: number | null;
  provinceCode: string;
};

export type SpreadCell = {
  id: string;
  lat: number;
  lon: number;
  tempC: number;
  rhPct: number;
  windKmh: number;
  windFromDeg: number;
  modelIndex: number;
};

export type SpreadSnapshot = {
  enabled: boolean;
  /** Synthetic weather is permitted only in the explicitly labelled demo dataset. */
  demo?: boolean;
  lang: "vi" | "en";
  horizonHours: 6 | 12 | 24;
  cursor: number;
  fromMs: number;
  toMs: number;
  selected: string | null;
  cells: SpreadCell[];
  /** True only when GET /api/spread returned a fresh cache with cells. */
  live: boolean;
  /** GFS cycle id from that cache. Null while the map is simulating. */
  run: string | null;
  /** Short map label, already translated. */
  label: string;
  fires: SpreadFire[];
};

const empty: SpreadSnapshot = {
  enabled: true,
  lang: "vi",
  horizonHours: 12,
  cursor: 1,
  fromMs: 0,
  toMs: 1,
  selected: null,
  cells: [],
  live: false,
  run: null,
  label: "",
  fires: [],
};

let current: SpreadSnapshot = empty;
const listeners = new Set<() => void>();

export function publishSpread(next: SpreadSnapshot): void {
  current = next;
  for (const listener of listeners) listener();
}

/** Fires after a snapshot change. The map repaints from this, not from every frame. */
export function onSpread(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function spreadSnapshot(): SpreadSnapshot {
  return current;
}
