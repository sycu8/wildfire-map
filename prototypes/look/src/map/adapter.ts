import type { CameraTarget, MapViewState } from "../types";

/**
 * Thin port the UI talks to. The spike branch can replace the body with
 * Cesium or another MapLibre+deck.gl stack without rewriting panels,
 * the timeline, or the language toggle.
 *
 * The adapter draws what it is given: it does not own the playhead.
 */
export interface WildfireMapAdapter {
  mount(container: HTMLElement): void;
  destroy(): void;
  resize(): void;
  /** Basemap, camera pitch for flatten, and every fire graphic for this instant. */
  setViewState(state: MapViewState): void;
  /** Custom eased flight. Not the engine's default flyTo curve. */
  flyTo(target: CameraTarget): void;
  onSelectIncident(handler: (incidentId: string) => void): void;
  whenReady(): Promise<void>;
}
