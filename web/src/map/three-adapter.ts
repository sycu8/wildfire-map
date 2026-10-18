import type { CameraTarget, MapAdapterOptions, MapViewState, WildfireMapAdapter } from "./adapter.ts";
import type { SceneDetail } from "./engine.ts";
import { createStaticAdapter } from "./static-adapter.ts";
import { FireScene } from "../scene/view.ts";

class ThreeAdapter implements WildfireMapAdapter {
  private scene: FireScene | null = null;
  private fallback: WildfireMapAdapter | null = null;
  private readonly reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  private readonly onMotion = () => this.scene?.setReducedMotion(this.reduced.matches);

  constructor(
    private readonly options: MapAdapterOptions,
    private readonly detail: SceneDetail,
  ) {}

  mount(container: HTMLElement): void {
    try {
      const probe = document.createElement("canvas");
      const gl = probe.getContext("webgl2");
      if (!gl) throw new Error("webgl2");
      gl.getExtension("WEBGL_lose_context")?.loseContext();
      container.dataset.engine = "three";
      container.dataset.viewMaxZoom = "10";
      container.dataset.north = "23.50";
      container.dataset.pitch = "58";
      this.scene = new FireScene(container, {
        imageryTemplate: this.options.satelliteTiles,
        imageryMaxZoom: this.options.satelliteMaxZoom,
        terrainTemplate: this.options.terrainTiles,
        terrainMaxZoom: this.options.terrainMaxZoom,
        detail: this.detail,
        reducedMotion: this.reduced.matches,
      });
      this.reduced.addEventListener("change", this.onMotion);
      const label = container.getAttribute("aria-label");
      const canvas = container.querySelector("canvas");
      if (label && canvas) canvas.setAttribute("aria-label", label);
    } catch (error) {
      console.warn(error);
      this.scene = null;
      container.querySelector("canvas")?.remove();
      this.fallback = createStaticAdapter();
      this.fallback.mount(container);
    }
  }

  destroy(): void {
    this.reduced.removeEventListener("change", this.onMotion);
    this.scene?.destroy();
    this.fallback?.destroy();
    this.scene = null;
    this.fallback = null;
  }

  resize(): void {
    this.scene?.resize();
    this.fallback?.resize();
  }

  setViewState(state: MapViewState): void {
    if (this.fallback) this.fallback.setViewState(state);
    else this.scene?.setState(state);
  }

  flyTo(target: CameraTarget): void {
    if (this.fallback) this.fallback.flyTo(target);
    else this.scene?.flyTo(target);
  }

  onSelectProvince(handler: (code: string) => void): void {
    if (this.fallback) this.fallback.onSelectProvince(handler);
    else this.scene?.onSelectProvince(handler);
  }

  onSelectFire(handler: (fire: { lon: number; lat: number; provinceCode: string }) => void): void {
    this.scene?.onSelectFire(handler);
  }

  whenReady(): Promise<void> {
    return this.fallback?.whenReady() ?? this.scene?.whenReady() ?? Promise.resolve();
  }

  playIntro(): void {
    this.fallback?.playIntro();
  }

  hasRelief(): boolean {
    return this.scene != null;
  }
}

export function createThreeAdapter(options: MapAdapterOptions, detail: SceneDetail): WildfireMapAdapter {
  return new ThreeAdapter(options, detail);
}
