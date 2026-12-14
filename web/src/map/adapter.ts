export type MapMode = "satellite" | "artistic";

type SatelliteInfo={pc?:import("../../../shared/pcccr.ts").CrossPoint;satellite?:string};
export type MapFire = SatelliteInfo & {
  suspected?: boolean;
  incidentId?: string;
  incidentState?: import("../../../shared/incidents.ts").EvidenceState;
  fireKind?: import("../../../shared/incidents.ts").FireKind;
  lon: number;
  lat: number;
  frp: number | null;
  provinceCode: string;
  /** ISO time, when the detection row has one. Heat bins omit it. */
  time?: string;
  id?: string;
  /** Related news matched by the system; not field verification of this pixel. */
  verified?: boolean;
};

export type CasePin = MapFire & { incidentId:string; title:string; layer:"source"|"verified" };
export type SelectedFire = SatelliteInfo & {
  time?:string;
  incidentId?: string;
  incidentState?: import("../../../shared/incidents.ts").EvidenceState;
  fireKind?: import("../../../shared/incidents.ts").FireKind;
  lon: number;
  lat: number;
  provinceCode: string;
  id?: string;
  verified?: boolean;
};

export type FireHover = (fire: SelectedFire | null, point: {x: number; y: number}, pinned?: boolean, choices?: MapFire[]) => void;

export type LayerFlags = {
  imagery: boolean;
  burn: boolean;
  progression: boolean;
  front: boolean;
  contours: boolean;
  labels: boolean;
  hotspots: boolean;
  provinces: boolean;
  /** Wind-driven spread estimate. Optional so other map work can omit it. */
  spread?: boolean;
  protectedAreas?: boolean;
};

export type MapHeatBin = {
  lon: number;
  lat: number;
  count: number;
  frp: number | null;
  frpMax?: number | null;
};

export type MapLabel = {
  code: string;
  /** Short name. The scene uses this on a phone until the label is opened. */
  text: string;
  /** Full official name. Hover and a tap show this when `text` is the short form. */
  title?: string;
  lon: number;
  lat: number;
};

export type ProvinceCollection = {
  type: "FeatureCollection";
  features: {
    type: "Feature";
    id: string;
    properties: { code: string; name_vi: string; name_en: string };
    geometry: { type: string; coordinates: unknown };
  }[];
};

export type MapForecastCell = {
  lon: number;
  lat: number;
  level: "low" | "moderate" | "high" | "very_high" | "extreme";
};

export type MapRiskCell = {
  lon: number;
  lat: number;
  band: 1 | 2 | 3 | 4 | 5;
};

export type MapViewState = {
  warnings?:import("../../../shared/pcccr.ts").Warnings;
  userLocation?: { lon: number; lat: number; accuracy: number } | null;
  mode: MapMode;
  flat: boolean;
  selected: string | null;
  fires: MapFire[];
  casePins?: CasePin[];
  heat: MapHeatBin[] | null;
  provinces: ProvinceCollection;
  labels: MapLabel[];
  /** Null hides the fire-danger grid. */
  forecast: MapForecastCell[] | null;
  /** Null hides the experimental chance grid. */
  risk: MapRiskCell[] | null;
  layers: LayerFlags;
  lang: "vi" | "en";
  /** 0..1, the timeline playhead. The scene draws fires it is given. */
  playhead: number;
  /** Active window. Binned heat uses the gap radius. Raw discs keep their own size. */
  preset?: import("../parse.ts").Preset;
  /** Burn ring from `GET /api/fire/:id` when that route exists. */
  scar: { code: string; ring: [number, number][] } | null;
};

export type CameraTarget = {
  level?: boolean;
  center: [number, number];
  zoom: number;
};

export type MapAdapterOptions = {
  initialCamera?: CameraTarget;
  streetDefault?: boolean;
  provincePage?: boolean;
  satelliteTiles: string;
  satelliteAttribution: string;
  satelliteMaxZoom: number;
  artisticStyle: string;
  terrainTiles: string | null;
  terrainMaxZoom: number;
};

export interface WildfireMapAdapter {
  mount(container: HTMLElement): void;
  destroy(): void;
  resize(): void;
  setViewState(state: MapViewState): void;
  flyTo(target: CameraTarget): void;
  onSelectProvince(handler: (code: string) => void): void;
  /** A clicked hotspot. The three.js scene may omit `id`; MapLibre includes it when the point has one. */
  onSelectFire?(handler: (fire: SelectedFire) => void): void;
  onHoverFire?(handler: FireHover): void;
  whenReady(): Promise<void>;
  /** One-time flyover. A second call does nothing. The app waits until the tour closes. */
  playIntro(): void;
  /** True when this engine can raise and flatten the land. */
  hasRelief(): boolean;
}
