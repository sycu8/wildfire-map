import type { FirePoint } from "./parse.ts";

/**
 * Forest filter, filled in by the parallel forest-filter work.
 * `keep` returns false to hide a detection, true to keep it, or null when
 * the class is unknown (the map keeps the dot).
 */
export interface ForestFilter {
  keep(point: { lon: number; lat: number; provinceCode: string }): boolean | null;
}

export type FirePanelState = {
  lang: "vi" | "en";
  provinceCode: string | null;
  playhead: number;
  fires: { lon: number; lat: number; frp: number | null; time: string; provinceCode: string }[];
};

/**
 * Fire panel, filled in by the parallel fire-panel work.
 * Mount into the host the map provides. `update` runs whenever the
 * selection, language, or playhead changes.
 */
export interface FirePanel {
  mount(host: HTMLElement): void;
  update(state: FirePanelState): void;
  destroy(): void;
}

const forestFilters: ForestFilter[] = [];
let firePanel: FirePanel | null = null;

export function registerForestFilter(filter: ForestFilter): void {
  forestFilters.push(filter);
}

export function registerFirePanel(panel: FirePanel): void {
  firePanel = panel;
}

export function activeFirePanel(): FirePanel | null {
  return firePanel;
}

export function applyForestFilter(fires: FirePoint[]): FirePoint[] {
  if (!forestFilters.length) return fires;
  return fires.filter((fire) =>
    forestFilters.every((filter) => filter.keep(fire) !== false),
  );
}
