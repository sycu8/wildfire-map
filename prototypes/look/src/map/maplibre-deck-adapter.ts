import { MapboxOverlay } from "@deck.gl/mapbox";
import { PathLayer, ScatterplotLayer } from "@deck.gl/layers";
import maplibregl, { type GeoJSONSource, type Map } from "maplibre-gl";
import type { Layer, LayersList } from "@deck.gl/core";
import contours from "../data/contours.json";
import type { WildfireMapAdapter } from "./adapter";
import type { CameraTarget, FrameGraphic, MapMode, MapViewState, MarkerSpec } from "../types";

const CHEVRON = `data:image/svg+xml;utf8,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64">
    <path d="M14 12 L44 32 L14 52" fill="none" stroke="white" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>`,
)}`;

type ContourCollection = {
  type: "FeatureCollection";
  features: {
    type: "Feature";
    properties: { elev: number; incident: string };
    geometry: { type: "LineString"; coordinates: [number, number][] };
  }[];
};

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpAngle(a: number, b: number, t: number): number {
  const d = ((((b - a) % 360) + 540) % 360) - 180;
  return a + d * t;
}

function lineCollection(graphics: FrameGraphic[], key: "path" | "front"): GeoJSON.FeatureCollection {
  return {
    type: "FeatureCollection",
    features: graphics
      .filter((g) => g[key].length >= 2)
      .map((g) => ({
        type: "Feature" as const,
        properties: { id: g.id, dimmed: g.dimmed ? 1 : 0 },
        geometry: { type: "LineString" as const, coordinates: g[key] },
      })),
  };
}

function burnCollection(graphics: FrameGraphic[]): GeoJSON.FeatureCollection {
  return {
    type: "FeatureCollection",
    features: graphics
      .filter((g) => g.ring.length >= 3)
      .map((g) => ({
        type: "Feature" as const,
        properties: { id: g.id, dimmed: g.dimmed ? 1 : 0 },
        geometry: {
          type: "Polygon" as const,
          coordinates: [[...g.ring, g.ring[0]]],
        },
      })),
  };
}

function hotspotCollection(graphics: FrameGraphic[]): GeoJSON.FeatureCollection {
  return {
    type: "FeatureCollection",
    features: graphics.flatMap((g) =>
      g.hotspots.map((spot, index) => ({
        type: "Feature" as const,
        properties: { id: g.id, frp: spot.frpMw, dimmed: g.dimmed ? 1 : 0, index },
        geometry: { type: "Point" as const, coordinates: [spot.lng, spot.lat] },
      })),
    ),
  };
}

interface Look {
  background: string;
  rasterOpacity: number;
  rasterSaturation: number;
  rasterContrast: number;
  rasterBrightnessMin: number;
  rasterBrightnessMax: number;
  terrain: number | null;
  hillshade: boolean;
  hillshadeShadow: string;
  hillshadeHighlight: string;
  hillshadeAccent: string;
  hillshadeExaggeration: number;
  contourColor: string;
  contourOpacity: number;
}

function lookFor(mode: MapMode, flattened: boolean, imagery: boolean): Look {
  if (flattened) {
    return {
      background: "#e4d8c4",
      rasterOpacity: 0,
      rasterSaturation: 0,
      rasterContrast: 0,
      rasterBrightnessMin: 0,
      rasterBrightnessMax: 1,
      terrain: null,
      hillshade: true,
      hillshadeShadow: "#7d6e5c",
      hillshadeHighlight: "#fffaf3",
      hillshadeAccent: "#c2b09a",
      hillshadeExaggeration: 0.42,
      contourColor: "#5c5348",
      contourOpacity: 0.85,
    };
  }
  if (mode === "artistic") {
    return {
      background: "#120f0c",
      rasterOpacity: imagery ? 0.72 : 0,
      rasterSaturation: -0.85,
      rasterContrast: 0.15,
      rasterBrightnessMin: 0,
      rasterBrightnessMax: 0.38,
      terrain: 1.75,
      hillshade: true,
      hillshadeShadow: "#1a120c",
      hillshadeHighlight: "#5c4634",
      hillshadeAccent: "#3a2a20",
      hillshadeExaggeration: 0.55,
      contourColor: "#d9c7ae",
      contourOpacity: 0.45,
    };
  }
  return {
    background: "#c9c3b6",
    rasterOpacity: imagery ? 1 : 0,
    rasterSaturation: 0,
    rasterContrast: 0.05,
    rasterBrightnessMin: 0,
    rasterBrightnessMax: 1,
    terrain: 1.32,
    hillshade: false,
    hillshadeShadow: "#6d6458",
    hillshadeHighlight: "#f4f0e8",
    hillshadeAccent: "#b7aa96",
    hillshadeExaggeration: 0.25,
      contourColor: "#4a3728",
      contourOpacity: 0.7,
  };
}

/**
 * MapLibre GL draws the basemap, terrain, contours, burn scar, chevrons,
 * and the crisp path. deck.gl draws an extra glow so the artistic mode
 * reads as light rather than a flat stroke. Both are private to this class.
 */
export class MapLibreDeckAdapter implements WildfireMapAdapter {
  private map: Map | null = null;
  private overlay: MapboxOverlay | null = null;
  private deckOk = false;
  private ready: Promise<void>;
  private resolveReady: (() => void) | null = null;
  private pending: MapViewState | null = null;
  private loaded = false;
  private flight = 0;
  private mode: MapMode = "satellite";
  private flattened = false;
  private selectHandler: ((incidentId: string) => void) | null = null;
  private markers = new globalThis.Map<string, maplibregl.Marker>();
  private appliedLookKey = "";

  constructor() {
    this.ready = new Promise((resolve) => {
      this.resolveReady = resolve;
    });
  }

  whenReady(): Promise<void> {
    return this.ready;
  }

  mount(container: HTMLElement): void {
    this.map = new maplibregl.Map({
      container,
      attributionControl: false,
      maxPitch: 72,
      fadeDuration: 0,
      style: {
        version: 8,
        sources: {
          satellite: {
            type: "raster",
            tiles: [
              "https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/BlueMarble_NextGeneration/default/2004-01-01/GoogleMapsCompatible_Level8/{z}/{y}/{x}.jpg",
            ],
            tileSize: 256,
            maxzoom: 8,
          },
          terrain: {
            type: "raster-dem",
            tiles: ["https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"],
            tileSize: 256,
            encoding: "terrarium",
            maxzoom: 15,
          },
          "terrain-shade": {
            type: "raster-dem",
            tiles: ["https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"],
            tileSize: 256,
            encoding: "terrarium",
            maxzoom: 15,
          },
        },
        layers: [
          { id: "bg", type: "background", paint: { "background-color": "#c9c3b6" } },
          {
            id: "hillshade",
            type: "hillshade",
            source: "terrain-shade",
            layout: { visibility: "none" },
            paint: {
              "hillshade-exaggeration": 0.4,
              "hillshade-shadow-color": "#6d6458",
              "hillshade-highlight-color": "#f7f3ec",
              "hillshade-accent-color": "#b7aa96",
            },
          },
          {
            id: "satellite",
            type: "raster",
            source: "satellite",
            paint: { "raster-opacity": 1, "raster-fade-duration": 0 },
          },
        ],
      },
      center: [106.6, 15.55],
      zoom: 5.15,
      pitch: 50,
      bearing: -14,
    });

    this.map.addControl(
      new maplibregl.NavigationControl({ visualizePitch: true, showCompass: true }),
      "top-left",
    );
    this.map.addControl(new maplibregl.ScaleControl({ maxWidth: 120, unit: "metric" }), "bottom-left");

    this.map.on("load", () => {
      if (!this.map) return;
      this.addFireLayers();
      const image = new Image();
      image.onload = () => {
        if (!this.map?.hasImage("chevron")) this.map?.addImage("chevron", image, { sdf: true });
      };
      image.src = CHEVRON;
      try {
        this.overlay = new MapboxOverlay({ interleaved: true, layers: [] });
        this.map.addControl(this.overlay as unknown as maplibregl.IControl);
        this.deckOk = true;
      } catch (error) {
        console.warn("deck.gl overlay did not attach; MapLibre strokes remain.", error);
        this.deckOk = false;
      }
      this.loaded = true;
      this.map.on("click", (event) => {
        if (!this.map) return;
        const hits = this.map.queryRenderedFeatures(event.point, {
          layers: ["burn-fill", "hotspot-core"].filter((id) => this.map?.getLayer(id)),
        });
        const id = hits[0]?.properties?.id;
        if (typeof id === "string") this.selectHandler?.(id);
      });
      this.map.on("mousemove", (event) => {
        if (!this.map) return;
        const hits = this.map.queryRenderedFeatures(event.point, {
          layers: ["burn-fill", "hotspot-core"].filter((id) => this.map?.getLayer(id)),
        });
        this.map.getCanvas().style.cursor = hits.length ? "pointer" : "";
      });
      this.map.on("dragstart", () => {
        this.flight += 1;
      });
      if (this.pending) this.setViewState(this.pending);
      this.resolveReady?.();
    });
  }

  destroy(): void {
    this.flight += 1;
    for (const marker of this.markers.values()) marker.remove();
    this.markers.clear();
    this.overlay = null;
    this.map?.remove();
    this.map = null;
  }

  resize(): void {
    this.map?.resize();
  }

  onSelectIncident(handler: (incidentId: string) => void): void {
    this.selectHandler = handler;
  }

  setViewState(state: MapViewState): void {
    this.pending = state;
    if (!this.map || !this.loaded) return;
    const flattenChanged = state.flattened !== this.flattened;
    this.mode = state.mode;
    this.flattened = state.flattened;
    this.applyLook(state);
    this.syncGraphics(state);
    this.syncMarkers(state.markers, state.layers.labels);
    if (flattenChanged) {
      const center = this.map.getCenter();
      this.flyTo({
        center: [center.lng, center.lat],
        zoom: this.map.getZoom(),
        pitch: state.flattened ? 0 : this.mode === "artistic" ? 64 : 56,
        bearing: state.flattened ? 0 : this.map.getBearing(),
        durationMs: 1100,
      });
    }
  }

  flyTo(target: CameraTarget): void {
    const map = this.map;
    if (!map || !this.loaded) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const duration = reduce ? 1 : (target.durationMs ?? 1600);
    const start = {
      lng: map.getCenter().lng,
      lat: map.getCenter().lat,
      zoom: map.getZoom(),
      pitch: map.getPitch(),
      bearing: map.getBearing(),
    };
    const id = ++this.flight;
    const t0 = performance.now();
    const step = (now: number) => {
      if (id !== this.flight || !this.map) return;
      const u = Math.min(1, (now - t0) / duration);
      const e = easeInOutCubic(u);
      this.map.jumpTo({
        center: [lerp(start.lng, target.center[0], e), lerp(start.lat, target.center[1], e)],
        zoom: lerp(start.zoom, target.zoom, e),
        pitch: lerp(start.pitch, target.pitch, e),
        bearing: lerpAngle(start.bearing, target.bearing, e),
      });
      if (u < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  private addFireLayers(): void {
    const map = this.map;
    if (!map) return;
    map.addSource("contours", { type: "geojson", data: contours as ContourCollection });
    map.addSource("burns", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
    map.addSource("paths", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
    map.addSource("fronts", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
    map.addSource("hotspots", { type: "geojson", data: { type: "FeatureCollection", features: [] } });

    map.addLayer({
      id: "contours",
      type: "line",
      source: "contours",
      paint: { "line-color": "#5c5348", "line-width": 1.15, "line-opacity": 0.8 },
    });
    map.addLayer({
      id: "burn-fill",
      type: "fill",
      source: "burns",
      paint: {
        "fill-color": [
          "case",
          ["==", ["get", "dimmed"], 1],
          "#9a3412",
          "#c2410c",
        ],
        "fill-opacity": ["case", ["==", ["get", "dimmed"], 1], 0.22, 0.4],
      },
    });
    map.addLayer({
      id: "burn-line",
      type: "line",
      source: "burns",
      paint: {
        "line-color": "#7f1d1d",
        "line-width": 1.2,
        "line-opacity": 0.65,
      },
    });
    map.addLayer({
      id: "path-glow",
      type: "line",
      source: "paths",
      paint: {
        "line-color": "#fb923c",
        "line-width": 10,
        "line-blur": 6,
        "line-opacity": 0.55,
      },
    });
    map.addLayer({
      id: "path-core",
      type: "line",
      source: "paths",
      paint: {
        "line-color": "#ffedd5",
        "line-width": 2.2,
        "line-opacity": 0.95,
      },
    });
    map.addLayer({
      id: "chevrons",
      type: "symbol",
      source: "paths",
      layout: {
        "symbol-placement": "line",
        "symbol-spacing": 42,
        "icon-image": "chevron",
        "icon-size": 0.42,
        "icon-allow-overlap": true,
        "icon-ignore-placement": true,
        "icon-rotation-alignment": "map",
        "icon-pitch-alignment": "map",
      },
      paint: { "icon-color": "#ffedd5", "icon-opacity": 0.95 },
    });
    map.addLayer({
      id: "front-glow",
      type: "line",
      source: "fronts",
      paint: {
        "line-color": "#facc15",
        "line-width": 14,
        "line-blur": 8,
        "line-opacity": 0.8,
      },
    });
    map.addLayer({
      id: "front-core",
      type: "line",
      source: "fronts",
      paint: { "line-color": "#fff7ed", "line-width": 2.4, "line-opacity": 1 },
    });
    map.addLayer({
      id: "hotspot-glow",
      type: "circle",
      source: "hotspots",
      paint: {
        "circle-radius": ["interpolate", ["linear"], ["get", "frp"], 5, 8, 80, 18],
        "circle-color": "#f97316",
        "circle-blur": 1,
        "circle-opacity": ["case", ["==", ["get", "dimmed"], 1], 0.25, 0.7],
      },
    });
    map.addLayer({
      id: "hotspot-core",
      type: "circle",
      source: "hotspots",
      paint: {
        "circle-radius": 3.5,
        "circle-color": "#fff7ed",
        "circle-opacity": 0.95,
      },
    });
  }

  private applyLook(state: MapViewState): void {
    const map = this.map;
    if (!map) return;
    const look = lookFor(state.mode, state.flattened, state.layers.imagery);
    const key = JSON.stringify({ ...look, flat: state.flattened, mode: state.mode });
    if (key !== this.appliedLookKey) {
      this.appliedLookKey = key;
      map.setPaintProperty("bg", "background-color", look.background);
      map.setPaintProperty("satellite", "raster-opacity", look.rasterOpacity);
      map.setPaintProperty("satellite", "raster-saturation", look.rasterSaturation);
      map.setPaintProperty("satellite", "raster-contrast", look.rasterContrast);
      map.setPaintProperty("satellite", "raster-brightness-min", look.rasterBrightnessMin);
      map.setPaintProperty("satellite", "raster-brightness-max", look.rasterBrightnessMax);
      map.setLayoutProperty("hillshade", "visibility", look.hillshade ? "visible" : "none");
      map.setPaintProperty("hillshade", "hillshade-shadow-color", look.hillshadeShadow);
      map.setPaintProperty("hillshade", "hillshade-highlight-color", look.hillshadeHighlight);
      map.setPaintProperty("hillshade", "hillshade-accent-color", look.hillshadeAccent);
      map.setPaintProperty("hillshade", "hillshade-exaggeration", look.hillshadeExaggeration);
      if (look.terrain == null) map.setTerrain(null);
      else map.setTerrain({ source: "terrain", exaggeration: look.terrain });
    }
    const contoursOn = state.layers.contours ? "visible" : "none";
    map.setLayoutProperty("contours", "visibility", contoursOn);
    map.setPaintProperty("contours", "line-color", look.contourColor);
    map.setPaintProperty("contours", "line-opacity", state.layers.contours ? look.contourOpacity : 0);

    const burn = state.layers.burn ? "visible" : "none";
    map.setLayoutProperty("burn-fill", "visibility", burn);
    map.setLayoutProperty("burn-line", "visibility", burn);
    const burnAlpha = state.layers.burn ? state.burnOpacity : 0;
    map.setPaintProperty("burn-fill", "fill-opacity", [
      "case",
      ["==", ["get", "dimmed"], 1],
      burnAlpha * 0.55,
      burnAlpha,
    ]);

    const progression = state.layers.progression ? "visible" : "none";
    for (const id of ["path-glow", "path-core", "chevrons"]) {
      map.setLayoutProperty(id, "visibility", progression);
    }
    const front = state.layers.front ? "visible" : "none";
    map.setLayoutProperty("front-glow", "visibility", front);
    map.setLayoutProperty("front-core", "visibility", front);
    const hot = state.layers.hotspots ? "visible" : "none";
    map.setLayoutProperty("hotspot-glow", "visibility", hot);
    map.setLayoutProperty("hotspot-core", "visibility", hot);

    const artistic = state.mode === "artistic" && !state.flattened;
    const onLight = state.flattened;
    map.setPaintProperty("path-glow", "line-color", artistic ? "#fb7185" : "#ea580c");
    map.setPaintProperty("path-glow", "line-width", artistic ? 16 : onLight ? 8 : 10);
    map.setPaintProperty("path-glow", "line-opacity", onLight ? 0.9 : 0.55);
    map.setPaintProperty("path-core", "line-color", onLight ? "#7c2d12" : artistic ? "#ffe08a" : "#fff7ed");
    map.setPaintProperty("chevrons", "icon-color", onLight ? "#7c2d12" : artistic ? "#ffe08a" : "#fff7ed");
    map.setPaintProperty("front-core", "line-color", onLight ? "#b45309" : "#fff7ed");
    map.setPaintProperty("front-glow", "line-color", onLight ? "#f59e0b" : "#facc15");
    map.setPaintProperty("hotspot-core", "circle-color", onLight ? "#7c2d12" : "#fff7ed");
    map.setPaintProperty("hotspot-glow", "circle-color", artistic ? "#fb7185" : "#f97316");
    map.setSky(
      artistic
        ? {
            "sky-color": "#1a120e",
            "horizon-color": "#4a2c1a",
            "fog-color": "#2a1a12",
            "atmosphere-blend": 0.8,
            "sky-horizon-blend": 0.55,
            "horizon-fog-blend": 0.7,
            "fog-ground-blend": 0.08,
          }
        : {
            "sky-color": "#8ec5ef",
            "horizon-color": "#f6efe4",
            "fog-color": "#efe4d4",
            "atmosphere-blend": 0.45,
            "sky-horizon-blend": 0.7,
            "horizon-fog-blend": 0.8,
            "fog-ground-blend": 0.05,
          },
    );
  }

  private syncGraphics(state: MapViewState): void {
    const map = this.map;
    if (!map) return;
    this.setGeo("burns", burnCollection(state.graphics));
    this.setGeo("paths", lineCollection(state.graphics, "path"));
    this.setGeo("fronts", lineCollection(state.graphics, "front"));
    this.setGeo("hotspots", hotspotCollection(state.graphics));
    if (!this.overlay || !this.deckOk) return;
    const artistic = state.mode === "artistic" && !state.flattened;
    const layers: (Layer | null)[] = [];
    if (state.layers.progression) {
      layers.push(
        new PathLayer<{ path: [number, number][] }>({
          id: "deck-path-glow",
          data: state.graphics.filter((g) => g.path.length >= 2).map((g) => ({ path: g.path })),
          getPath: (d) => d.path,
          getColor: artistic ? [255, 90, 40, 160] : [255, 120, 40, 70],
          getWidth: artistic ? 18 : 8,
          widthUnits: "pixels",
          widthMinPixels: 2,
          capRounded: true,
          jointRounded: true,
          parameters: artistic
            ? {
                blendColorSrcFactor: "src-alpha",
                blendColorDstFactor: "one",
                depthCompare: "always",
              }
            : { depthCompare: "always" },
        }),
      );
    }
    if (state.layers.hotspots) {
      const spots = state.graphics.flatMap((g) => g.hotspots);
      layers.push(
        new ScatterplotLayer<(typeof spots)[number]>({
          id: "deck-hotspots",
          data: spots,
          getPosition: (d) => [d.lng, d.lat],
          getRadius: artistic ? 22 : 12,
          radiusUnits: "pixels",
          getFillColor: artistic ? [255, 140, 50, 90] : [255, 120, 40, 30],
          parameters: artistic
            ? { blendColorSrcFactor: "src-alpha", blendColorDstFactor: "one", depthCompare: "always" }
            : { depthCompare: "always" },
        }),
      );
    }
    try {
      this.overlay.setProps({ layers: layers.filter(Boolean) as LayersList });
    } catch (error) {
      console.warn("deck.gl layer update failed", error);
      this.deckOk = false;
    }
  }

  private setGeo(id: string, data: GeoJSON.FeatureCollection): void {
    const source = this.map?.getSource(id) as GeoJSONSource | undefined;
    source?.setData(data);
  }

  private syncMarkers(markers: MarkerSpec[], visible: boolean): void {
    const map = this.map;
    if (!map) return;
    const next = new Set(visible ? markers.map((m) => m.id) : []);
    for (const [id, marker] of this.markers) {
      if (!next.has(id)) {
        marker.remove();
        this.markers.delete(id);
      }
    }
    if (!visible) return;
    for (const spec of markers) {
      let marker = this.markers.get(spec.id);
      if (!marker) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "pill";
        button.addEventListener("click", (event) => {
          event.stopPropagation();
          if (spec.incidentId) this.selectHandler?.(spec.incidentId);
        });
        marker = new maplibregl.Marker({ element: button, anchor: "bottom" }).setLngLat([spec.lng, spec.lat]).addTo(map);
        this.markers.set(spec.id, marker);
      }
      const button = marker.getElement() as HTMLButtonElement;
      button.className = `pill pill-${spec.kind}`;
      if (!spec.incidentId) button.tabIndex = -1;
      const text = button.querySelector("span") ?? document.createElement("span");
      text.textContent = spec.label;
      const stem = button.querySelector("i") ?? document.createElement("i");
      if (!text.parentElement) button.append(text, stem);
      marker.setLngLat([spec.lng, spec.lat]);
    }
  }
}

export function createMapAdapter(): WildfireMapAdapter {
  return new MapLibreDeckAdapter();
}
