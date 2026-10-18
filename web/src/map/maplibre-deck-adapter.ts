import * as maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import maplibreWorkerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";

maplibregl.setWorkerUrl(maplibreWorkerUrl);
import { SATELLITE_VIEW_MAX_ZOOM } from "../config.ts";
import type { CameraTarget, MapAdapterOptions, MapViewState, WildfireMapAdapter } from "./adapter.ts";

type DeckOverlay = { setProps(props: Record<string, unknown>): void };
type LayerCtor = new (props: Record<string, unknown>) => unknown;

function reducedMotion(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function padding(): maplibregl.PaddingOptions {
  const mobile = window.matchMedia("(max-width: 760px)").matches;
  if (!mobile) return { top: 24, right: 16, bottom: 16, left: 12 };
  return { top: 12, right: 8, bottom: Math.round(window.innerHeight * 0.26), left: 8 };
}

function frpColor(frp: number | null): [number, number, number, number] {
  const value = frp ?? 0;
  if (value >= 50) return [122, 36, 12, 235];
  if (value >= 20) return [194, 65, 12, 225];
  if (value >= 8) return [234, 88, 12, 215];
  return [251, 146, 60, 205];
}

function satelliteStyle(options: MapAdapterOptions): maplibregl.StyleSpecification {
  return {
    version: 8,
    glyphs: "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf",
    sources: {
      satellite: {
        type: "raster",
        tiles: [options.satelliteTiles],
        tileSize: 256,
        maxzoom: options.satelliteMaxZoom,
        attribution: options.satelliteAttribution,
      },
    },
    layers: [
      { id: "background", type: "background", paint: { "background-color": "#c9d5c8" } },
      { id: "satellite", type: "raster", source: "satellite" },
    ],
  };
}

class MapLibreDeckAdapter implements WildfireMapAdapter {
  constructor(private readonly options: MapAdapterOptions) {}
  private map: maplibregl.Map | null = null;
  private view: MapViewState | null = null;
  private booted = false;
  private appliedFlat = false;
  private overlay: DeckOverlay | null = null;
  private overlayControl: maplibregl.IControl | null = null;
  private overlayAttached = false;
  private deckReady: Promise<void> | null = null;
  private Scatter: LayerCtor | null = null;
  private Heat: LayerCtor | null = null;
  private markers = new Map<string, maplibregl.Marker>();
  private handler: (code: string) => void = () => {};
  private pendingFly: CameraTarget | null = null;
  private listenersBound = false;
  private restyling = false;
  private resolveReady = () => {};
  private ready = new Promise<void>((resolve) => {
    this.resolveReady = resolve;
  });
  private readonly onResize = () => this.resize();

  mount(container: HTMLElement): void {
    this.map = new maplibregl.Map({
      container,
      style: satelliteStyle(this.options),
      center: [108.6, 15.4],
      zoom: 4.7,
      pitch: this.options.terrainTiles ? 52 : 0,
      bearing: -14,
      maxPitch: 68,
      minZoom: 3.4,
      maxZoom: SATELLITE_VIEW_MAX_ZOOM,
      maxBounds: [
        [100, 6],
        [120, 24.5],
      ],
      attributionControl: false,
      fadeDuration: 0,
    });
    this.map.setPadding(padding());
    this.map.fitBounds(
      [
        [102, 6.5],
        [117.5, 23.5],
      ],
      { padding: padding(), animate: false, maxZoom: 5.2 },
    );
    this.map.on("error", (event) => {
      const message = event.error?.message ?? "";
      if (/tile|ajax|terrain|sentinel|gibs|Failed to fetch/i.test(message)) return;
      console.warn(message);
    });
    this.map.on("load", () => this.decorate());
    this.map.on("idle", () => {
      if (this.restyling) return;
      this.syncData();
      this.flushFly();
    });
    window.addEventListener("resize", this.onResize);
  }

  destroy(): void {
    window.removeEventListener("resize", this.onResize);
    this.markers.forEach((marker) => marker.remove());
    this.markers.clear();
    this.map?.remove();
    this.map = null;
  }

  resize(): void {
    this.map?.resize();
    this.map?.setPadding(padding());
  }

  setViewState(state: MapViewState): void {
    const previous = this.view?.mode;
    this.view = state;
    if (!this.map || !this.booted) return;
    this.map?.setMaxZoom(state.mode === "satellite" ? SATELLITE_VIEW_MAX_ZOOM : 14);
    if (previous && previous !== state.mode) {
      this.useStyle(state.mode === "artistic" ? this.options.artisticStyle : satelliteStyle(this.options));
      return;
    }
    this.syncData();
  }

  flyTo(target: CameraTarget): void {
    this.pendingFly = target;
    document.documentElement.dataset.camera = reducedMotion() ? "jump" : "fly";
    this.flushFly();
  }

  onSelectProvince(handler: (code: string) => void): void {
    this.handler = handler;
  }

  whenReady(): Promise<void> {
    return this.ready;
  }

  private useStyle(style: maplibregl.StyleSpecification | string): void {
    const map = this.map;
    if (!map) return;
    this.restyling = true;
    if (this.overlayControl && this.overlayAttached) {
      map.removeControl(this.overlayControl);
      this.overlayAttached = false;
    }
    map.once("style.load", () => {
      this.restyling = false;
      this.decorate();
    });
    map.setStyle(style, { diff: false });
  }

  private decorate(): void {
    if (!this.map) return;
    this.booted = true;
    this.markFrame();
    this.addTerrain();
    this.addProvinces();
    this.bindPointer();
    this.syncData();
    this.flushFly();
    void this.ensureDeck();
    this.resolveReady();
  }

  private addTerrain(): void {
    const map = this.map;
    const tiles = this.options.terrainTiles;
    if (!tiles || !map || (this.view?.mode ?? "satellite") === "artistic" || map.getSource("terrain")) return;
    const terrain = {
      type: "raster-dem" as const,
      tiles: [tiles],
      tileSize: 256,
      encoding: "terrarium" as const,
      maxzoom: this.options.terrainMaxZoom,
    };
    map.addSource("terrain", terrain);
    map.addSource("hillshade-dem", terrain);
    if (!map.getLayer("hillshade") && map.getLayer("satellite")) {
      map.addLayer(
        {
          id: "hillshade",
          type: "hillshade",
          source: "hillshade-dem",
          paint: {
            "hillshade-exaggeration": 0.45,
            "hillshade-shadow-color": "#3f3428",
            "hillshade-highlight-color": "#f7f4ee",
            "hillshade-accent-color": "#8a8175",
          },
        },
        "satellite",
      );
    }
  }

  private addProvinces(): void {
    const map = this.map;
    const view = this.view;
    if (!map) return;
    const data = view?.provinces ?? { type: "FeatureCollection", features: [] };
    const source = map.getSource("provinces");
    if (source?.type === "geojson") {
      (source as maplibregl.GeoJSONSource).setData(data as never);
      return;
    }
    map.addSource("provinces", { type: "geojson", data: data as never });
    map.addLayer({
      id: "provinces-fill",
      type: "fill",
      source: "provinces",
      paint: { "fill-color": "#1c1917", "fill-opacity": 0.05 },
    });
    map.addLayer({
      id: "provinces-line",
      type: "line",
      source: "provinces",
      paint: { "line-color": "#7c2d12", "line-width": 1.25, "line-opacity": 0.75 },
    });
  }

  private bindPointer(): void {
    const map = this.map;
    if (!map || this.listenersBound) return;
    this.listenersBound = true;
    map.on("click", "provinces-fill", (event) => {
      const code = event.features?.[0]?.properties?.code;
      if (typeof code === "string" && code) this.handler(code);
    });
    map.on("mouseenter", "provinces-fill", () => {
      map.getCanvas().style.cursor = "pointer";
    });
    map.on("mouseleave", "provinces-fill", () => {
      map.getCanvas().style.cursor = "";
    });
    map.on("zoomend", () => this.syncDeck());
  }

  private syncData(): void {
    if (!this.map || !this.view || this.restyling) return;
    try {
      this.addProvinces();
      this.paintSelection();
      this.syncLabels();
      this.syncPitch();
      this.syncTerrain();
      this.syncDeck();
    } catch {
      /* Sources are added again once the style is ready. */
    }
  }

  private paintSelection(): void {
    const map = this.map;
    const selected = this.view?.selected ?? "";
    if (!map?.getLayer("provinces-fill")) return;
    map.setPaintProperty("provinces-fill", "fill-color", [
      "case",
      ["==", ["get", "code"], selected],
      "#c2410c",
      "#1c1917",
    ]);
    map.setPaintProperty("provinces-fill", "fill-opacity", [
      "case",
      ["==", ["get", "code"], selected],
      0.28,
      0.05,
    ]);
  }

  private syncLabels(): void {
    const map = this.map;
    const view = this.view;
    if (!map || !view) return;
    const keep = new Set(view.labels.map((label) => label.code));
    for (const [code, marker] of this.markers) {
      if (keep.has(code)) continue;
      marker.remove();
      this.markers.delete(code);
    }
    for (const label of view.labels) {
      let marker = this.markers.get(label.code);
      if (!marker) {
        const element = document.createElement("div");
        element.className = "place-label";
        element.setAttribute("role", "img");
        marker = new maplibregl.Marker({ element, anchor: "bottom" })
          .setLngLat([label.lon, label.lat])
          .addTo(map);
        this.markers.set(label.code, marker);
      }
      marker.setLngLat([label.lon, label.lat]);
      const element = marker.getElement();
      element.textContent = label.text;
      element.setAttribute("aria-label", label.text);
      const selected = view.selected === label.code;
      element.classList.toggle("selected", selected);
      element.classList.toggle("pulse", selected && !reducedMotion());
    }
  }

  private syncPitch(): void {
    const map = this.map;
    const view = this.view;
    if (!map || !view || this.appliedFlat === view.flat) return;
    this.appliedFlat = view.flat;
    const pitch = view.flat ? 0 : 52;
    if (reducedMotion()) map.jumpTo({ pitch });
    else map.easeTo({ pitch, duration: 700 });
  }

  private syncTerrain(): void {
    const map = this.map;
    if (!map?.getSource("terrain")) return;
    try {
      if (this.view?.flat) map.setTerrain(null);
      else map.setTerrain({ source: "terrain", exaggeration: 1.35 });
    } catch {
      /* Preview relief is optional. */
    }
  }

  private async ensureDeck(): Promise<void> {
    if (!this.deckReady) this.deckReady = this.loadDeck();
    try {
      await this.deckReady;
    } catch (error) {
      console.warn(error);
      return;
    }
    this.attachOverlay();
    this.syncDeck();
  }

  private async loadDeck(): Promise<void> {
    const [{ MapboxOverlay }, layers, heat] = await Promise.all([
      import("@deck.gl/mapbox"),
      import("@deck.gl/layers"),
      import("@deck.gl/aggregation-layers"),
    ]);
    this.Scatter = layers.ScatterplotLayer as unknown as LayerCtor;
    this.Heat = heat.HeatmapLayer as unknown as LayerCtor;
    const overlay = new MapboxOverlay({ interleaved: false, layers: [] });
    this.overlay = overlay as unknown as DeckOverlay;
    this.overlayControl = overlay as unknown as maplibregl.IControl;
  }

  private attachOverlay(): void {
    if (!this.map || !this.overlayControl || this.overlayAttached) return;
    this.map.addControl(this.overlayControl);
    this.overlayAttached = true;
  }

  private markFrame(): void {
    const map = this.map;
    if (!map) return;
    const bounds = map.getBounds();
    const container = map.getContainer();
    container.dataset.north = bounds.getNorth().toFixed(2);
    container.dataset.south = bounds.getSouth().toFixed(2);
    container.dataset.viewMaxZoom = String(map.getMaxZoom());
    const canvas = map.getCanvas();
    const label = container.getAttribute("aria-label");
    if (label) canvas.setAttribute("aria-label", label);
    const nodes = container.querySelectorAll<HTMLElement>("canvas, [tabindex]");
    let seen = false;
    for (const node of nodes) {
      if (node === canvas) {
        node.tabIndex = 0;
        seen = true;
        continue;
      }
      if (seen && node.tabIndex >= 0) node.tabIndex = -1;
    }
  }

  private syncDeck(): void {
    if (!this.overlay || !this.Scatter || !this.Heat || !this.map || !this.view) return;
    const bins = this.view.heat;
    const fires = bins?.length
      ? bins.map((bin) => ({ lon: bin.lon, lat: bin.lat, frp: bin.frp ?? bin.count, provinceCode: "" }))
      : this.view.fires;
    const zoom = this.map.getZoom();
    const heatLayer = new this.Heat({
      id: "heat",
      data: fires,
      getPosition: (fire: { lon: number; lat: number }) => [fire.lon, fire.lat],
      getWeight: (fire: { frp: number | null }) => Math.max(0.4, fire.frp ?? 0.4),
      radiusPixels: zoom < 6 ? 28 : 18,
      intensity: zoom < 7.5 ? 1 : 0.35,
      threshold: 0.08,
      colorRange: [
        [255, 237, 213],
        [254, 215, 170],
        [251, 146, 60],
        [234, 88, 12],
        [154, 52, 18],
        [122, 36, 12],
      ],
    });
    const points = new this.Scatter({
      id: "fires",
      data: bins?.length ? [] : fires,
      pickable: true,
      stroked: true,
      getPosition: (fire: { lon: number; lat: number }) => [fire.lon, fire.lat],
      getFillColor: (fire: { frp: number }) => frpColor(fire.frp),
      getLineColor: [255, 252, 247, 230],
      getRadius: (fire: { frp: number | null }) => 900 + (fire.frp ?? 0) * 50,
      radiusUnits: "meters",
      radiusMinPixels: zoom < 6 ? 2 : 4,
      radiusMaxPixels: 16,
      lineWidthMinPixels: 1,
      onClick: (info: { object?: { provinceCode?: string } }) => {
        const code = info.object?.provinceCode;
        if (code) this.handler(code);
      },
    });
    this.overlay.setProps({ layers: [heatLayer, points] });
  }

  private flushFly(): void {
    const map = this.map;
    const target = this.pendingFly;
    if (!map || !target) return;
    const camera = {
      center: target.center,
      zoom: target.zoom,
      pitch: this.view?.flat ? 0 : 52,
      bearing: reducedMotion() ? 0 : -14,
    };
    try {
      if (reducedMotion()) map.jumpTo(camera);
      else map.flyTo({ ...camera, duration: 1100, essential: true });
      this.pendingFly = null;
    } catch {
      /* The style is still starting. idle retries the flight. */
    }
  }
}

/** Swap point: replace this factory to mount a different map engine. */
export function createMapAdapter(options: MapAdapterOptions): WildfireMapAdapter {
  return new MapLibreDeckAdapter(options);
}
