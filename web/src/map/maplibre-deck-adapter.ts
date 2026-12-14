import {ALERT_RADIUS_KM} from "../nearby.ts";
import {OverlapPins} from "./overlap-pins.ts";
import {CasePins} from "./case-pins.ts";
import * as maplibregl from "maplibre-gl";
import type { MapFire } from "./adapter.ts";
import "maplibre-gl/dist/maplibre-gl.css";
import maplibreWorkerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";

maplibregl.setWorkerUrl(maplibreWorkerUrl);
import { cellRing, FWI_LEVEL_FILL, type FwiLevelName } from "../forecast.ts";
import { RISK_BAND_FILL, type RiskBand } from "../risk.ts";
import { frpFill, heatRange, hexRgb, palette } from "../brand/palette.ts";
import { publicHeatColor } from "../plain.ts";
import { spreadCollection, spreadFronts } from "../spread/animate.ts";
import { placeCaption } from "../spread/screen.ts";
import { spreadSnapshot } from "../spread/state.ts";
import { SATELLITE_VIEW_MAX_ZOOM, TERRAIN_EXAGGERATION, VIEW_PITCH } from "../config.ts";
import { columnHeightMeters, columnIntensity, glowRadiusMeters, withinColumnCap } from "./columns.ts";
import { createUserMarker } from "./user-marker.ts";
import { flattenTerrariumSea } from "./sea-level.ts";

const VIETNAM_BOUNDS: [[number, number], [number, number]] = [
  [102, 6.5],
  [117.5, 23.5],
];
import type { CameraTarget, MapAdapterOptions, MapForecastCell, MapRiskCell, MapViewState, WildfireMapAdapter, FireHover, SelectedFire } from "./adapter.ts";
import { PHONE_MEDIA } from "../phone.ts";

type DeckOverlay = {
  setProps(props: Record<string, unknown>): void;
  pickObject(options: { x: number; y: number }): {object?:unknown} | null;
};
type LayerCtor = new (props: Record<string, unknown>) => unknown;

function reducedMotion(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** The first-visit tour sits on top of the map. The flyover waits until it closes. */
function tourIsOpen(): boolean {
  const tour = document.querySelector("[data-testid='tour']");
  return tour instanceof HTMLElement && !tour.hidden;
}

function padding(provincePage = false): maplibregl.PaddingOptions {
  if(provincePage) return {top:16,right:16,bottom:16,left:16};
  const compact = document.querySelector<HTMLElement>(".compact-map #map");
  if (compact) {
    const short = compact.clientHeight < 380 && compact.clientWidth > 560;
    return { top: short ? 36 : 54, right: 8, bottom: short ? 16 : 66, left: 8 };
  }
  const mobile = window.matchMedia(PHONE_MEDIA).matches;
  if (!mobile) return { top: 24, right: 16, bottom: 16, left: 12 };
  const open = document.querySelector("[data-testid='sheet']")?.classList.contains("fire-open");
  return { top: 12, right: 8, bottom: Math.round(window.innerHeight * (open ? 0.72 : 0.26)), left: 8 };
}

function frpColor(frp: number | null): [number, number, number, number] {
  return frpFill(frp);
}

/** Off-white drape. The three.js scene is the command-center view; this is only the fallback. */
function paperStyle(options: MapAdapterOptions): maplibregl.StyleSpecification | string {
  if (options.streetDefault) return "https://tiles.openfreemap.org/styles/liberty";
  const style = satelliteStyle(options);
  style.layers = [
    { id: "background", type: "background", paint: { "background-color": "#efeae2" } },
    {
      id: "satellite",
      type: "raster",
      source: "satellite",
      paint: { "raster-saturation": -0.85, "raster-opacity": 0.55 },
    },
  ];
  return style;
}

function satelliteStyle(options: MapAdapterOptions): maplibregl.StyleSpecification {
  return {
    version: 8,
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
  private fallbackStyle = false;
  private introStarted = false;
  private userPitch = false;
  private appliedRaised: boolean | null = null;
  private dirty = true;
  private overlay: DeckOverlay | null = null;
  private overlayControl: maplibregl.IControl | null = null;
  private overlayAttached = false;
  private deckReady: Promise<void> | null = null;
  private Scatter: LayerCtor | null = null;
  private Icon: LayerCtor | null = null;
  private Heat: LayerCtor | null = null;
  private Column: LayerCtor | null = null;
  private Polygon: LayerCtor | null = null;
  private userMarker: maplibregl.Marker | null = null;
  private markers = new Map<string, maplibregl.Marker>();
  private handler: (code: string) => void = () => {};
  private fireHandler: (fire: { lon: number; lat: number; provinceCode: string; id?: string }) => void = () => {};
  private overlaps=new OverlapPins((...args)=>this.hoverFire(...args));
  private pins=new CasePins((...args)=>this.hoverFire(...args));
  private syncPins = () => {
    const map=this.map;
    if(map&&this.view)this.pins.sync(this.view,map.getZoom(),p=>{
      const {x,y}=map.project([p.lon,p.lat]);return [x,y];
    });
  };
  private hoverFire: FireHover = () => {};
  private pendingFly: CameraTarget | null = null;
  private listenersBound = false;
  private spreadMoveBound = false;
  private restyling = false;
  private startupError:unknown;
  private resolveReady = () => {};
  private ready = new Promise<void>((resolve) => {
    this.resolveReady = resolve;
  });
  private readonly onResize = () => this.resize();

  mount(container: HTMLElement): void {
    this.map = new maplibregl.Map({
      container,
      style: this.options.streetDefault && this.view?.mode !== "satellite" ? paperStyle(this.options) : satelliteStyle(this.options),
      center: this.options.initialCamera?.center??[108.6, 15.4],
      zoom: this.options.initialCamera?.zoom??4.7,
      pitch: this.options.streetDefault ? 0 : this.options.terrainTiles ? VIEW_PITCH : 0,
      bearing: this.options.streetDefault ? 0 : -16,
      maxPitch: 68,
      minZoom: 3.4,
      maxZoom: this.options.streetDefault ? 16 : SATELLITE_VIEW_MAX_ZOOM,
      maxBounds: [
        [100, 6],
        [120, 24.5],
      ],
      attributionControl: this.options.streetDefault ? { compact: true } : false,
      fadeDuration: 0,
    });
    this.pins.mount(container);
    this.overlaps.mount(container);
    this.map.on("move",()=>this.overlaps.move());
    this.map.on("move",this.syncPins);
    this.map.on("resize",this.syncPins);
    this.syncPins();
    container.dataset.engine = "maplibre";
    // Fetch the point renderer while the basemap loads; attach only in decorate.
    if (!this.deckReady) this.deckReady = this.loadDeck();
    void this.deckReady.catch(() => undefined); // ensureDeck reports failures on attachment.
    this.map.setPadding(padding(this.options.provincePage));
    if(!this.options.initialCamera)this.map.fitBounds(VIETNAM_BOUNDS, {
      padding: padding(this.options.provincePage),
      pitch: this.options.streetDefault ? 0 : this.options.terrainTiles ? VIEW_PITCH : 0,
      bearing: this.options.streetDefault ? 0 : -16,
      animate: false,
      maxZoom: 5.2,
    });
    this.map.on("error", (event) => {
      const message = event.error?.message ?? "";
      if (!this.booted && this.options.streetDefault && !this.fallbackStyle) {
        this.fallbackStyle = true;
        container.dataset.basemapFallback = "satellite";
        this.useStyle(satelliteStyle(this.options));
        return;
      }
      if (/tile|ajax|terrain|sentinel|gibs|Failed to fetch/i.test(message)) return;
      console.warn(message);
    });
    this.map.on("load", () => { if (!this.booted) this.decorate(); });
    this.map.on("moveend", () => this.markFrame());
    this.map.on("pitchstart", (event) => {
      if (!event.originalEvent) return;
      this.userPitch = true;
      if (this.map?.isMoving()) this.map.stop();
    });
    this.map.on("idle", () => {
      if (this.restyling || !this.dirty) return;
      this.syncData();
      this.flushFly();
    });
    window.addEventListener("resize", this.onResize);
  }

  destroy(): void {
    window.removeEventListener("resize", this.onResize);
    this.userMarker?.remove();
    this.userMarker = null;
    this.markers.forEach((marker) => marker.remove());
    this.markers.clear();
    this.pins.destroy();
    this.overlaps.destroy();
    this.map?.remove();
    this.map = null;
  }

  resize(): void {
    this.map?.resize();
    this.map?.setPadding(padding(this.options.provincePage));
  }

  setViewState(state: MapViewState): void {
    const previous = this.view?.mode;
    this.view = state;
    this.syncPins();
    this.dirty = true;
    this.syncUserMarker();
    if (!this.map || !this.booted) return;
    this.map?.setMaxZoom(state.mode === "satellite" ? SATELLITE_VIEW_MAX_ZOOM : 16);
    if (previous && previous !== state.mode) {
      this.fallbackStyle = false;
      delete this.map.getContainer().dataset.basemapFallback;
      this.useStyle(state.mode === "artistic" ? paperStyle(this.options) : satelliteStyle(this.options));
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

  onSelectFire(handler: (fire: { lon: number; lat: number; provinceCode: string; id?: string }) => void): void {
    this.fireHandler = handler;
  }

  onHoverFire(handler: FireHover): void { this.hoverFire = handler; }

  async whenReady(): Promise<void> {
    await this.ready;
    if(this.startupError)throw this.startupError;
  }

  hasRelief(): boolean {
    return Boolean(this.options.terrainTiles);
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
    if (!tourIsOpen()) this.startIntro();
    void this.ensureDeck().then(this.resolveReady,error=>{
      this.startupError=error;
      this.resolveReady();
      console.warn("Map layers unavailable",error);
    });
  }

  private addTerrain(): void {
    const map = this.map;
    const tiles = this.options.terrainTiles;
    if (!tiles || !map || (!this.options.streetDefault && (this.view?.mode ?? "satellite") === "artistic") || map.getSource("terrain")) return;
    registerSeaLevelTiles();
    const dem = {
      type: "raster-dem" as const,
      tiles: [seaLevelTileUrl(tiles)],
      tileSize: 256,
      encoding: "terrarium" as const,
      maxzoom: this.options.terrainMaxZoom,
    };
    map.addSource("terrain", dem);
    // A second source keeps the mesh and the hillshade from sharing one tile cache.
    // The browser can still reuse the HTTP response.
    map.addSource("hillshade-dem", dem);
    if (!map.getLayer("hillshade")) {
      map.addLayer({
        id: "hillshade",
        type: "hillshade",
        source: "hillshade-dem",
        paint: {
          "hillshade-exaggeration": 0.32,
          "hillshade-shadow-color": "#2c261f",
          "hillshade-highlight-color": "#fffaf3",
          "hillshade-accent-color": "#6e655c",
          "hillshade-illumination-direction": 335,
        },
      });
    }
  }

  /** Optional fly-in. A tap cancels it. Reduced motion keeps the pitched frame with no animation. */
  playIntro(): void {
    const map = this.map;
    // Closing the tour must not replay the fly-in. The map is already at the raised pitch,
    // and jumping to 18 then back to 58 reads as a dip.
    if (this.view?.flat) return;
    if (map && Math.abs(map.getPitch() - VIEW_PITCH) < 2) {
      this.introStarted = true;
      return;
    }
    this.startIntro();
  }

  private startIntro(): void {
    const map = this.map;
    if (!map || this.introStarted || !this.options.terrainTiles || reducedMotion() || this.view?.flat) return;
    if (!this.options.streetDefault && (this.view?.mode ?? "satellite") === "artistic") return;
    this.introStarted = true;
    try {
      const frame = map.cameraForBounds(VIETNAM_BOUNDS, { padding: padding(this.options.provincePage), maxZoom: 5.2 });
      const center = frame?.center ?? ([108.6, 15.4] as [number, number]);
      const zoom = frame?.zoom ?? 4.7;
      map.jumpTo({ center, zoom: Math.max(3.5, zoom - 0.35), pitch: 18, bearing: -38 });
      map.easeTo({
        center,
        zoom,
        pitch: VIEW_PITCH,
        bearing: this.options.streetDefault ? 0 : -16,
        duration: 3000,
        essential: false,
      });
    } catch {
      /* The still frame from mount is already the pitched view. */
    }
  }

  private warningData?:MapViewState["warnings"];
  private syncWarnings(){
    const m=this.map, data=this.view?.warnings;
    if(!m)return;
    if(!data){
      if(m.getLayer("pc-fill")&&m.getLayoutProperty("pc-fill","visibility")!=="none")m.setLayoutProperty("pc-fill","visibility","none");
      return;
    }
    if(!m.getSource("pc-areas")){
      m.addSource("pc-areas",{type:"geojson",data:data.regions as never});
      const before=m.getStyle().layers.find(l=>l.type==="symbol")?.id??"provinces-line";
      m.addLayer({id:"pc-fill",type:"fill",source:"pc-areas",paint:{
        "fill-color":["match",["get","level"],"III","#ffdc7a","IV","#ff841c","#dc272d"],
        "fill-opacity":0.59,"fill-outline-color":"#844120"
      }},before);
    }else{
      if(this.warningData!==data)(m.getSource("pc-areas") as maplibregl.GeoJSONSource).setData(data.regions as never);
      if(m.getLayoutProperty("pc-fill","visibility")==="none")m.setLayoutProperty("pc-fill","visibility","visible");
    }
    this.warningData=data;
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
      paint: { "fill-color": palette.ink, "fill-opacity": 0.05 },
    });
    map.addLayer({
      id: "provinces-line",
      type: "line",
      source: "provinces",
      paint: { "line-color": palette.accentStrong, "line-width": 2, "line-opacity": 0.9 },
    });
  }

  private bindPointer(): void {
    const map = this.map;
    if (!map || this.listenersBound) return;
    this.listenersBound = true;
    map.on("click", "provinces-fill", (event) => {
      // MapLibre's polygon listener runs independently of deck.gl's point click.
      // A hit on a marker or cluster must not fly to the province underneath.
      if (this.options.streetDefault && this.overlayAttached &&
          this.overlay?.pickObject({x:event.point.x,y:event.point.y})?.object) return;
      const code = event.features?.[0]?.properties?.code;
      if (typeof code === "string" && code) this.handler(code);
    });
    map.on("mouseenter", "provinces-fill", () => {
      map.getCanvas().style.cursor = "pointer";
    });
    map.on("mouseleave", "provinces-fill", () => {
      map.getCanvas().style.cursor = "";
    });
    map.on("moveend", () => this.syncDeck());
    map.on("resize", () => this.syncDeck());
  }

  private syncSpread(): void {
    const map = this.map;
    if (!map) return;
    const show = this.view?.layers.spread !== false;
    const data = spreadCollection(show ? spreadFronts(spreadSnapshot()) : []);
    const source = map.getSource("spread");
    if (!(source && source.type === "geojson")) {
      map.addSource("spread", { type: "geojson", data: data as never });
      map.addLayer({
        id: "spread-fill",
        type: "fill",
        source: "spread",
        paint: { "fill-color": "#9a3412", "fill-opacity": 0.16 },
      });
      map.addLayer({
        id: "spread-line",
        type: "line",
        source: "spread",
        paint: { "line-color": "#9a3412", "line-width": 2 },
      });
    } else {
      (source as maplibregl.GeoJSONSource).setData(data as never);
    }
    if (!this.spreadMoveBound) {
      this.spreadMoveBound = true;
      map.on("move", () => this.placeSpreadLabel());
    }
    this.placeSpreadLabel();
  }

  /** Same model-estimate words as the 3D overlay, placed on this shape. */
  private placeSpreadLabel(): void {
    const map = this.map;
    if (!map) return;
    const container = map.getContainer();
    const snapshot = spreadSnapshot();
    const front = snapshot.enabled ? spreadFronts(snapshot)[0] : undefined;
    let label = container.querySelector<HTMLElement>("[data-testid='spread-label']");
    if (!front || !snapshot.label) {
      label?.remove();
      return;
    }
    if (!label) {
      label = document.createElement("p");
      label.dataset.testid = "spread-label";
      label.className = "spread-map-label";
      container.append(label);
    }
    label.textContent = snapshot.label;
    const point = map.project(front.head);
    const width = container.clientWidth;
    const height = container.clientHeight;
    const mapBox = container.getBoundingClientRect();
    const blockers = [...document.querySelectorAll(".compare, .dock, .topbar, .map-credit, .panel, .pill, button")]
      .filter((node): node is HTMLElement => node instanceof HTMLElement && node !== label && !node.hidden)
      .map((node) => {
        const box = node.getBoundingClientRect();
        return { x: box.left - mapBox.left, y: box.top - mapBox.top, width: box.width, height: box.height };
      })
      .filter((box) => box.width > 2 && box.height > 2 && box.x < width && box.y < height && box.x + box.width > 0 && box.y + box.height > 0);
    label.style.whiteSpace = "nowrap";
    label.style.maxWidth = "none";
    const placed = placeCaption({ width, height }, point, blockers, { width: Math.max(72, label.offsetWidth), height: Math.max(16, label.offsetHeight) });
    label.style.whiteSpace = "normal";
    if (!placed) {
      label.remove();
      return;
    }
    label.style.left = `${Math.round(placed.x)}px`;
    label.style.top = `${Math.round(placed.y)}px`;
    label.style.maxWidth = `${Math.round(placed.width)}px`;
  }

  private syncData(): void {
    if (!this.map || !this.view || this.restyling) return;
    try {
      if (this.view.flat) { this.map.dragRotate.disable(); this.map.touchZoomRotate.disableRotation(); }
      else { this.map.dragRotate.enable(); this.map.touchZoomRotate.enableRotation(); }
      this.addProvinces();
      this.syncProtectedAreas();
      this.syncWarnings();
      this.syncSpread();
      this.paintSelection();
      this.syncLabels();
      this.syncPitch();
      this.syncTerrain();
      this.syncSky();
      this.syncDeck();
      this.dirty = false;
    } catch {
      this.dirty = true;
    }
  }

  /** Uses actual OpenMapTiles park polygons, not synthetic boundaries. */
  private syncProtectedAreas(): void {
    const map=this.map;
    if(!map || this.view?.layers.protectedAreas===undefined) return;
    const visible=this.view.layers.protectedAreas;
    const style=map.getStyle();
    const sourceLayer=style.layers.find(layer=>"source-layer" in layer && layer["source-layer"]==="park" && "source" in layer);
    if(!sourceLayer || !("source" in sourceLayer) || typeof sourceLayer.source!=="string") {
      map.getContainer().dataset.protectedAreas="unavailable";
      return;
    }
    map.getContainer().dataset.protectedAreas=visible?"visible":"hidden";
    for(const [kind,color,classes] of [
      ["national-park","#15803d",["national_park"]],
      ["reserve","#0d9488",["nature_reserve"]],
      ["protected","#2563eb",["protected_area","protection_forest","protected_forest","forest_reserve"]]
    ] as const) {
      const id="ft-protected-"+kind;
      if(!map.getLayer(id)) {
        const before=style.layers.find(layer=>layer.type==="symbol")?.id;
        map.addLayer({id,type:"fill",source:sourceLayer.source,"source-layer":"park",
          filter:["all",["==",["geometry-type"],"Polygon"],["in",["get","class"],["literal",[...classes]]]],
          paint:{"fill-color":color,"fill-opacity":0.48,"fill-outline-color":color},
          layout:{visibility:visible?"visible":"none"}},before);
      } else map.setLayoutProperty(id,"visibility",visible?"visible":"none");
    }
  }

  private paintSelection(): void {
    const map = this.map;
    const selected = this.view?.selected ?? "";
    if (!map?.getLayer("provinces-fill")) return;
    map.setPaintProperty("provinces-fill", "fill-color", [
      "case",
      ["==", ["get", "code"], selected],
      palette.heat[4],
      palette.ink,
    ]);
    map.setPaintProperty("provinces-fill", "fill-opacity", [
      "case",
      ["==", ["get", "code"], selected],
      this.view?.layers.protectedAreas !== undefined ? 0.03 : 0.28,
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
      const full = label.title || label.text;
      const narrow = window.innerWidth <= 760;
      if (!element.dataset.bound) {
        element.dataset.bound = "1";
        element.addEventListener("click", () => {
          element.dataset.open = "1";
          element.textContent = element.dataset.full || element.textContent;
        });
      }
      element.dataset.full = full;
      element.textContent = narrow && element.dataset.open !== "1" ? label.text : full;
      element.title = full;
      element.setAttribute("aria-label", full);
      const selected = view.selected === label.code;
      element.classList.toggle("selected", selected);
      element.classList.toggle("pulse", selected && !reducedMotion());
    }
  }

  private raised(): boolean {
    const view = this.view;
    return Boolean(this.options.terrainTiles && view && !view.flat && (this.options.streetDefault || view.mode !== "artistic"));
  }

  private syncPitch(): void {
    const map = this.map;
    const view = this.view;
    if (!map || !view || map.isMoving() || tourIsOpen()) return;
    const raised = this.raised();
    if (this.appliedRaised !== raised) {
      this.appliedRaised = raised;
      this.userPitch = false;
    }
    if (this.userPitch) return;
    const pitch = raised ? VIEW_PITCH : 0;
    if (Math.abs(map.getPitch() - pitch) < 1 && (raised || Math.abs(map.getBearing()) < 1)) return;
    if (reducedMotion()) map.jumpTo({ pitch, ...(raised ? {} : { bearing: 0 }) });
    else map.easeTo({ pitch, ...(raised ? {} : { bearing: 0 }), duration: 700, essential: false });
  }

  private syncTerrain(): void {
    const map = this.map;
    if (!map?.getSource("terrain")) return;
    const raised = this.raised();
    try {
      if (map.getLayer("hillshade")) {
        map.setLayoutProperty("hillshade", "visibility", raised ? "visible" : "none");
      }
      if (raised) map.setTerrain({ source: "terrain", exaggeration: TERRAIN_EXAGGERATION });
      else map.setTerrain(null);
    } catch {
      /* Preview relief is optional. */
    }
  }

  private syncSky(): void {
    const map = this.map;
    const view = this.view;
    if (!map || !view || view.mode === "artistic") return;
    try {
      if (!this.raised()) {
        map.setSky({ "fog-ground-blend": 0, "atmosphere-blend": 0 });
        return;
      }
      map.setSky({
        "sky-color": "#8eb6d6",
        "horizon-color": "#f4efe4",
        "fog-color": "#d5e2d2",
        "fog-ground-blend": 0.42,
        "horizon-fog-blend": 0.16,
        "sky-horizon-blend": 0.58,
        "atmosphere-blend": 0.5,
      });
    } catch {
      /* Sky is optional. */
    }
  }

  private async ensureDeck(): Promise<void> {
    if (!this.deckReady) this.deckReady = this.loadDeck();
    await this.deckReady;
    if(!this.map)return;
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
    this.Icon = layers.IconLayer as unknown as LayerCtor;
    this.Heat = heat.HeatmapLayer as unknown as LayerCtor;
    this.Column = layers.ColumnLayer as unknown as LayerCtor;
    this.Polygon = layers.PolygonLayer as unknown as LayerCtor;
    const overlay = new MapboxOverlay({ interleaved: false, layers: [] });
    this.overlay = overlay as unknown as DeckOverlay;
    this.overlayControl = overlay as unknown as maplibregl.IControl;
  }

  private attachOverlay(): void {
    const map = this.map;
    if (!map || !this.overlayControl || this.overlayAttached) return;
    // deck.gl 9.4 reads map.transform.elevation when terrain is on. On MapLibre 6.14
    // that field is not visible, so the overlay throws and the columns never attach.
    // Install a stand-in only when it is missing, and keep any later real assignment.
    const host = map as maplibregl.Map & { transform?: { elevation?: number; height?: number } };
    if (!host.transform) {
      const height = map.getContainer().clientHeight || 1;
      let real: { elevation?: number; height?: number } | null = null;
      const standIn = { elevation: 0, height };
      Object.defineProperty(host, "transform", {
        configurable: true,
        enumerable: false,
        get: () => real ?? standIn,
        set: (value: { elevation?: number; height?: number } | null) => {
          real = value;
        },
      });
    }
    map.addControl(this.overlayControl);
    this.overlayAttached = true;
  }

  private markFrame(): void {
    const map = this.map;
    if (!map) return;
    const bounds = map.getBounds();
    const container = map.getContainer();
    container.dataset.zoom = map.getZoom().toFixed(2);
    container.dataset.north = bounds.getNorth().toFixed(2);
    container.dataset.south = bounds.getSouth().toFixed(2);
    container.dataset.pitch = map.getPitch().toFixed(0);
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

  private syncUserMarker(): void {
    const location = this.view?.userLocation;
    if (!this.map || !location) {
      this.userMarker?.remove();
      this.userMarker = null;
      return;
    }
    if (!this.userMarker) {
      this.userMarker = new maplibregl.Marker({ element: createUserMarker(), anchor: "center", pitchAlignment: "viewport", rotationAlignment: "viewport" })
        .setLngLat([location.lon, location.lat]).addTo(this.map);
    }
    this.userMarker.setLngLat([location.lon, location.lat]);
    this.userMarker.getElement().setAttribute("aria-label", this.view?.lang === "en" ? "My location" : "Vị trí của tôi");
  }

  private syncDeck(): void {
    if (!this.overlay || !this.Scatter || !this.Heat || !this.map || !this.view) return;
    const location = this.view.userLocation;
    const locationLayers = location ? [
      new this.Scatter({id:"user-radius",data:[location],getPosition:()=>[location.lon,location.lat],getRadius:ALERT_RADIUS_KM*1000,radiusUnits:"meters",stroked:true,getLineColor:[37,99,235,220],getFillColor:[37,99,235,25],lineWidthMinPixels:2,pickable:false})
    ] : [];
    const bins = this.view.heat;
    if (this.view.layers.hotspots === false) {
      this.overlaps.clear();
      this.overlay.setProps({ layers: [...([this.riskLayer(), this.forecastLayer()].filter((layer) => layer != null)), ...locationLayers] });
      return;
    }
    const map=this.map,zoom=map.getZoom(),all=this.view.fires;
    const cluster=this.options.streetDefault&&this.Icon&&!bins?.length&&zoom<8&&all.length>40;
    const detail=this.options.streetDefault&&!bins?.length&&zoom>=8&&!this.raised()&&all.length>1;
    if(!detail)this.overlaps.clear();
    const {singles,groups}=detail?{singles:this.overlaps.layout(this.view,zoom+1,map.getCanvas().clientWidth,map.getCanvas().clientHeight,(lon,lat)=>{
      const xy=map.project([lon,lat]);return [xy.x,xy.y];
    }),groups:[]}:cluster?groupObservations(all,zoom+1,map.getCanvas().clientWidth,map.getCanvas().clientHeight,(lon,lat)=>{
      const xy=map.project([lon,lat]);return [xy.x,xy.y];
    }):{singles:all,groups:[]};
    const observations=singles.filter(f=>!f.incidentId);
    const groupLayers=this.Icon&&groups.length?[new this.Icon({
      id:"fire-groups",data:groups,pickable:true,
      getPosition:(g:{x:number;y:number})=>map.unproject([g.x,g.y]).toArray(),
      getIcon:(g:{count:number})=>({url:"data:image/svg+xml,"+encodeURIComponent(
        '<svg xmlns="http://www.w3.org/2000/svg" width="42" height="42"><circle cx="21" cy="21" r="19" fill="#88391c" stroke="white" stroke-width="2"/><text x="21" y="26" text-anchor="middle" font-family="sans-serif" font-size="'+(g.count>999?12:15)+'" font-weight="bold" fill="white">'+g.count+'</text></svg>'),width:42,height:42}),
      getSize:34,sizeUnits:"pixels",
      onClick:(info:{object?:{x:number;y:number}})=>{
        if(!info.object)return;
        const {x,y}=info.object;
        map.easeTo({center:map.unproject([x,y]),zoom:zoom+1.65,duration:reducedMotion()?0:400});
        return true;
      }
    })]:[];
    const fires = bins?.length
      ? bins.map((bin) => ({
          lon: bin.lon,
          lat: bin.lat,
          frp: columnIntensity({ frp: bin.frp, frpMax: bin.frpMax, count: bin.count }),
          provinceCode: "",
        }))
      : observations;
    if (!cluster && this.raised() && this.Column && !bins?.length && withinColumnCap(fires.length)) {
      const glow = new this.Scatter({
        id: "fire-glow",
        data: fires,
        pickable: false,
        getPosition: (fire: { lon: number; lat: number }) => [fire.lon, fire.lat],
        getFillColor: (fire: { frp: number | null }) => {
          const [red, green, blue] = this.options.streetDefault ? hexRgb(publicHeatColor(fire.frp)) : frpColor(fire.frp);
          return [red, green, blue, 80];
        },
        getRadius: (fire: { frp: number | null }) => glowRadiusMeters(fire.frp),
        radiusUnits: "meters",
        radiusMinPixels: 8,
        radiusMaxPixels: 40,
      });
      const columns = new this.Column({
        id: "fire-columns",
        data: fires,
        pickable: true,
        extruded: true,
        diskResolution: 6,
        radius: 5,
        radiusUnits: "pixels",
        elevationScale: 1,
        getPosition: (fire: { lon: number; lat: number }) => [fire.lon, fire.lat],
        getElevation: (fire: { frp: number | null }) => columnHeightMeters(fire.frp),
        getFillColor: (fire: { frp: number | null; verified?: boolean }) => [...hexRgb(publicHeatColor(fire.frp)), 255],
        onHover: (info: {object?: SelectedFire; x:number; y:number}) => this.hoverFire(info.object??null,info),
        onClick: (info: {object?: SelectedFire; x:number; y:number}) => {
          if(this.options.streetDefault && info.object) { this.hoverFire(info.object,info,true); return true; }
          const code = info.object?.provinceCode;
          if (code) this.handler(code);
        },
      });
      const underColumns = [this.riskLayer(), this.forecastLayer()].filter((layer) => layer != null);
      this.overlay.setProps({ layers: [...underColumns, glow, columns, ...this.reportLayers(), ...locationLayers] });
      return;
    }

    const heatLayer = new this.Heat({
      id: "heat",
      data: fires,
      getPosition: (fire: { lon: number; lat: number }) => [fire.lon, fire.lat],
      getWeight: (fire: { frp: number | null }) => Math.max(0.4, fire.frp ?? 0.4),
      radiusPixels: zoom < 6 ? 28 : 18,
      intensity: zoom < 7.5 ? 1 : 0.35,
      threshold: 0.08,
      colorRange: heatRange.map((rgb) => [...rgb]),
    });
    const points = new this.Scatter({
      id: "fires",
      data: bins?.length ? observations : fires,
      pickable: true,
      stroked: observations.length <= 2000 || observations.some(f=>!!f.pc),
      getPosition: (fire: { lon: number; lat: number }) => [fire.lon, fire.lat],
      getFillColor: (fire: { frp: number; verified?: boolean;pc?:unknown;id?:string }) => fire.pc&&!fire.id?[244,231,255,255]:[...hexRgb(publicHeatColor(fire.frp)), 255],
      getLineColor: (fire: { verified?: boolean;pc?:unknown }) => fire.pc?[102,38,167,255]:this.options.streetDefault && fire.verified ? [38, 50, 56, 255] : [255, 252, 247, 230],
      getRadius: (fire: { frp: number | null }) => 900 + (fire.frp ?? 0) * 50,
      radiusUnits: "meters",
      radiusMinPixels: observations.length > 2000 ? 1.2 : zoom < 6 ? 2 : 6,
      radiusMaxPixels: observations.length > 2000 ? 4 : 16,
      lineWidthMinPixels: 1,
      getLineWidth: (fire: { verified?: boolean;pc?:unknown }) => fire.pc?(zoom<6?1:2.5):this.options.streetDefault && fire.verified ? 2 : 1,
      lineWidthUnits: "pixels",
      onHover: (info: {object?: SelectedFire; x:number; y:number}) => this.hoverFire(info.object??null,info),
      onClick: (info: {object?: SelectedFire; x:number; y:number}) => {
        const object = info.object;
        if (this.options.streetDefault && object) { this.hoverFire(object,info,true); return true; }
        if (object?.id && object.lon != null && object.lat != null) {
          this.fireHandler({
            id: object.id,
            lon: object.lon,
            lat: object.lat,
            provinceCode: object.provinceCode ?? "",
          });
          return;
        }
        const code = object?.provinceCode;
        if (code) this.handler(code);
      },
    });
    const forecast = this.forecastLayer();
    const risk = this.riskLayer();
    const under = [risk, forecast].filter((layer) => layer != null);
    // A density gradient can make clustered low-FRP points red. Public markers
    // instead encode observed intensity, and historical bins use the bin peak.
    const publicBins = this.options.streetDefault && bins?.length ? new this.Scatter({
      id: "fire-bins",
      data: fires,
      pickable: false,
      getPosition: (fire: { lon: number; lat: number }) => [fire.lon, fire.lat],
      getFillColor: (fire: { frp: number | null }) => [...hexRgb(publicHeatColor(fire.frp)), 235],
      getRadius: 6,
      radiusUnits: "pixels",
      radiusMinPixels: 4,
      radiusMaxPixels: 10,
    }) : null;
    this.overlay.setProps({ layers: [...under, ...(this.options.streetDefault ? (publicBins ? [publicBins] : []) : [heatLayer]), points, ...groupLayers, ...this.reportLayers(singles), ...locationLayers] });
  }

  private reportLayers(fires=this.view?.fires??[]): unknown[] {
    if (!this.Icon) return [];
    const reports = fires.filter(fire => fire.verified);
    const cases = fires.filter(fire => fire.incidentId || fire.suspected);
    if (!reports.length && !cases.length) return [];
    const url = "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"><rect x="4" y="4" width="16" height="16" rx="2" fill="#663493" stroke="white" stroke-width="2"/></svg>');
    const badge = (confirmed: boolean) => "data:image/svg+xml," + encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"><rect x="1" y="1" width="22" height="22" rx="5" fill="' +
      (confirmed ? "#125336" : "#b4232c") + '" stroke="white" stroke-width="2"/><text x="12" y="18" text-anchor="middle" font-family="sans-serif" font-size="19" font-weight="bold" fill="white">' +
      (confirmed ? "✓" : "?") + '</text></svg>');
    const green = badge(true), amber = badge(false);
    const Icon = this.Icon;
    const layer = (data: MapFire[], report: boolean) => new Icon({
      id: report ? "fire-report-badges" : "fire-case-badges", data, pickable: true,
      getIcon: (fire: MapFire) => ({url: report ? url : fire.incidentState === "confirmed" ? green : amber, width:24, height:24, anchorY:12}),
      getSize: report ? 20 : 24, sizeUnits: "pixels", getPixelOffset: report ? [12, -12] : [0, 0],
      getPosition: (fire: {lon:number; lat:number; frp:number|null}) => [fire.lon, fire.lat,
        this.raised() && !this.view?.heat?.length && withinColumnCap(this.view?.fires.length ?? 0) ? columnHeightMeters(fire.frp) : 0],
      onHover: (info: {object?: SelectedFire; x:number; y:number}) => this.hoverFire(info.object ?? null, info),
      onClick: (info: {object?: SelectedFire; x:number; y:number}) => {
        if (info.object) { this.hoverFire(info.object, info, true); return true; }
      },
    });
    return [...(cases.length ? [layer(cases, false)] : []), ...(reports.length ? [layer(reports, true)] : [])];
  }

  private riskLayer(): unknown | null {
    const cells = this.view?.risk;
    if (!this.Polygon || !cells?.length) return null;
    return new this.Polygon({
      id: "risk",
      data: cells,
      filled: true,
      stroked: false,
      pickable: false,
      getPolygon: (cell: MapRiskCell) => cellRing(cell.lon, cell.lat, 0.08),
      getFillColor: (cell: MapRiskCell) => RISK_BAND_FILL[cell.band as RiskBand] ?? RISK_BAND_FILL[1],
    });
  }

  private forecastLayer(): unknown | null {
    const cells = this.view?.forecast;
    if (!this.Polygon || !cells?.length) return null;
    return new this.Polygon({
      id: "fwi",
      data: cells,
      filled: true,
      stroked: false,
      pickable: false,
      getPolygon: (cell: MapForecastCell) => cellRing(cell.lon, cell.lat),
      getFillColor: (cell: MapForecastCell) => FWI_LEVEL_FILL[cell.level as FwiLevelName] ?? FWI_LEVEL_FILL.moderate,
    });
  }

  private flushFly(): void {
    const map = this.map;
    const target = this.pendingFly;
    if (!map || !target) return;
    if(target.level)this.userPitch=false;
    const camera = {
      center: target.center,
      zoom: target.zoom,
      pitch: this.userPitch ? map.getPitch() : this.raised() ? VIEW_PITCH : 0,
      bearing: !this.raised() || reducedMotion() ? 0 : -14,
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

function seaLevelTileUrl(tileUrl: string): string {
  return `flatsea://${tileUrl}`;
}

let seaLevelRegistered = false;

/** Rewrite Terrarium tiles so the sea surface is flat before MapLibre builds the mesh. */
function registerSeaLevelTiles(): void {
  if (seaLevelRegistered) return;
  seaLevelRegistered = true;
  maplibregl.addProtocol("flatsea", async (params, abort) => {
    const remote = params.url.replace(/^flatsea:\/\//, "");
    const response = await fetch(remote, { signal: abort.signal });
    if (!response.ok) throw new Error(`terrain ${response.status}`);
    const bytes = new Uint8Array(await response.arrayBuffer());
    try {
      const bitmap = await createImageBitmap(new Blob([bytes]));
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const context = canvas.getContext("2d", { willReadFrequently: true });
      if (!context) return { data: bytes };
      context.drawImage(bitmap, 0, 0);
      const image = context.getImageData(0, 0, bitmap.width, bitmap.height);
      flattenTerrariumSea(image.data);
      context.putImageData(image, 0, 0);
      bitmap.close();
      const blob = await canvas.convertToBlob({ type: "image/png" });
      return { data: new Uint8Array(await blob.arrayBuffer()) };
    } catch {
      return { data: bytes };
    }
  });
}

import {groupObservations} from "./clusters.ts";
