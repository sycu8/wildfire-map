import type { CameraTarget, MapViewState, WildfireMapAdapter } from "./adapter.ts";

/** Flat drawing used when WebGL2 is missing. No blank map and no thrown error. */
class StaticAdapter implements WildfireMapAdapter {
  private container: HTMLElement | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private list: HTMLElement | null = null;
  private view: MapViewState | null = null;
  private handler: (code: string) => void = () => {};

  mount(container: HTMLElement): void {
    this.container = container;
    container.dataset.engine = "static";
    container.dataset.viewMaxZoom = "10";
    container.dataset.north = "23.50";
    container.dataset.pitch = "0";
    container.dataset.relief = "off";
    const canvas = document.createElement("canvas");
    canvas.width = 640;
    canvas.height = 800;
    const label = container.getAttribute("aria-label");
    if (label) canvas.setAttribute("aria-label", label);
    const list = document.createElement("div");
    list.className = "static-list";
    container.append(canvas, list);
    this.canvas = canvas;
    this.list = list;
    this.draw();
  }

  destroy(): void {
    this.canvas?.remove();
    this.list?.remove();
    this.canvas = null;
    this.list = null;
  }

  resize(): void {
    this.draw();
  }

  setViewState(state: MapViewState): void {
    this.view = state;
    this.draw();
  }

  flyTo(_target: CameraTarget): void {
    if (this.container) this.container.dataset.camera = "jump";
  }

  onSelectProvince(handler: (code: string) => void): void {
    this.handler = handler;
  }

  whenReady(): Promise<void> {
    return Promise.resolve();
  }

  playIntro(): void {
    /* The static map has no camera flight. */
  }

  hasRelief(): boolean {
    return false;
  }

  private draw(): void {
    const canvas = this.canvas;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    ctx.fillStyle = "#e7eef2";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#d9e2cf";
    ctx.beginPath();
    ctx.moveTo(180, 80);
    ctx.lineTo(430, 120);
    ctx.lineTo(470, 620);
    ctx.lineTo(220, 700);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = "#f7fbff";
    ctx.lineWidth = 3;
    ctx.stroke();
    const fires = this.view?.heat?.length ? this.view.heat : (this.view?.fires ?? []);
    ctx.fillStyle = "#c2410c";
    for (const fire of fires) {
      const x = ((fire.lon - 102) / 15.5) * canvas.width;
      const y = ((23.5 - fire.lat) / 17) * canvas.height;
      ctx.beginPath();
      ctx.arc(x, y, 4, 0, Math.PI * 2);
      ctx.fill();
    }
    const list = this.list;
    if (!list) return;
    list.replaceChildren();
    for (const label of this.view?.labels ?? []) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = label.text;
      button.addEventListener("click", () => this.handler(label.code));
      list.append(button);
    }
  }
}

export function createStaticAdapter(): WildfireMapAdapter {
  return new StaticAdapter();
}
