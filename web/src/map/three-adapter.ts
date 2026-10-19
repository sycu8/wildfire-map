import type { CameraTarget, MapAdapterOptions, MapViewState, WildfireMapAdapter } from "./adapter.ts";
import type { SceneDetail } from "./engine.ts";
import { createStaticAdapter } from "./static-adapter.ts";
import { installSpreadHook } from "../spread/three-hook.ts";
import { FireScene } from "../scene/view.ts";

class ThreeAdapter implements WildfireMapAdapter {
  private scene: FireScene | null = null;
  private fallback: WildfireMapAdapter | null = null;
  private pendingState: MapViewState | null = null;
  private pendingFly: CameraTarget | null = null;
  private pendingProvince: ((code: string) => void) | null = null;
  private closed = false;
  private uninstallSpread: (() => void) | null = null;
  private ready: Promise<void> = Promise.resolve();
  private readonly reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  private readonly onMotion = () => this.scene?.setReducedMotion(this.reduced.matches);

  constructor(
    private readonly options: MapAdapterOptions,
    private readonly detail: SceneDetail,
  ) {}

  mount(container: HTMLElement): void {
    const probe = document.createElement("canvas");
    let gl: WebGL2RenderingContext | null = null;
    try {
      gl = probe.getContext("webgl2");
    } catch {
      gl = null;
    }
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
    if (!gl) {
      this.useStatic(container);
      return;
    }
    try {
      this.uninstallSpread = installSpreadHook();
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
      this.flushPending();
    } catch (error) {
      console.warn(error);
      this.scene = null;
      container.querySelector("canvas")?.remove();
      this.useMapLibre(container);
    }
  }

  /** WebGL2 is up, but the three.js scene threw. MapLibre can draw on that context. */
  private useMapLibre(container: HTMLElement): void {
    container.dataset.engine = "maplibre";
    this.ready = import("./maplibre-deck-adapter.ts")
      .then((module) => {
        if (this.closed) return;
        this.fallback = module.createMapAdapter(this.options);
        this.fallback.mount(container);
        this.flushPending();
      })
      .catch((error: unknown) => {
        console.warn(error);
        if (!this.closed) this.useStatic(container);
      });
  }

  private useStatic(container: HTMLElement): void {
    this.fallback = createStaticAdapter();
    this.fallback.mount(container);
    this.flushPending();
  }

  private flushPending(): void {
    const target = this.fallback ?? null;
    const scene = this.scene;
    if (this.pendingProvince) {
      if (target) target.onSelectProvince(this.pendingProvince);
      else scene?.onSelectProvince(this.pendingProvince);
    }
    if (this.pendingState) {
      if (target) target.setViewState(this.pendingState);
      else scene?.setState(this.pendingState);
    }
    if (this.pendingFly) {
      if (target) target.flyTo(this.pendingFly);
      else scene?.flyTo(this.pendingFly);
    }
  }

  destroy(): void {
    this.closed = true;
    this.uninstallSpread?.();
    this.uninstallSpread = null;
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
    this.pendingState = state;
    if (this.fallback) this.fallback.setViewState(state);
    else this.scene?.setState(state);
  }

  flyTo(target: CameraTarget): void {
    this.pendingFly = target;
    if (this.fallback) this.fallback.flyTo(target);
    else this.scene?.flyTo(target);
  }

  onSelectProvince(handler: (code: string) => void): void {
    this.pendingProvince = handler;
    if (this.fallback) this.fallback.onSelectProvince(handler);
    else this.scene?.onSelectProvince(handler);
  }

  onSelectFire(handler: (fire: { lon: number; lat: number; provinceCode: string; id?: string }) => void): void {
    this.scene?.onSelectFire(handler);
  }

  whenReady(): Promise<void> {
    return this.ready.then(() => this.fallback?.whenReady() ?? this.scene?.whenReady() ?? Promise.resolve());
  }

  playIntro(): void {
    this.fallback?.playIntro();
  }

  hasRelief(): boolean {
    if (this.scene) return true;
    return this.fallback?.hasRelief() ?? false;
  }
}

export function createThreeAdapter(options: MapAdapterOptions, detail: SceneDetail): WildfireMapAdapter {
  return new ThreeAdapter(options, detail);
}
