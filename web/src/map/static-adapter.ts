import type { CameraTarget, MapViewState, WildfireMapAdapter } from "./adapter.ts";

/** Shown when WebGL2 is missing. One sentence, both languages. */
export const STATIC_MAP_NOTE =
  "Không hỗ trợ bản đồ 3D trên thiết bị này / 3D map isn't supported on this device";

/** Flat notice used when WebGL2 is missing. No blank map and no thrown error. */
class StaticAdapter implements WildfireMapAdapter {
  private container: HTMLElement | null = null;
  private note: HTMLElement | null = null;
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
    const note = document.createElement("p");
    note.className = "static-note";
    note.dataset.testid = "static-note";
    note.textContent = STATIC_MAP_NOTE;
    const label = container.getAttribute("aria-label");
    if (label) note.setAttribute("aria-label", label);
    const list = document.createElement("div");
    list.className = "static-list";
    container.append(note, list);
    this.note = note;
    this.list = list;
    this.draw();
  }

  destroy(): void {
    this.note?.remove();
    this.list?.remove();
    this.note = null;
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
    const list = this.list;
    if (!list) return;
    list.replaceChildren();
    for (const label of this.view?.labels ?? []) {
      const button = document.createElement("button");
      button.type = "button";
      const full = label.title || label.text;
      button.textContent = full;
      button.title = full;
      button.addEventListener("click", () => this.handler(label.code));
      list.append(button);
    }
  }
}

export function createStaticAdapter(): WildfireMapAdapter {
  return new StaticAdapter();
}
