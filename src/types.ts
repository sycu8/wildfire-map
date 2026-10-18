export type Lang = "vi" | "en";

export type MapMode = "satellite" | "artistic";

export type AppTab = "incident" | "forecast" | "about";

export type PanelTab = "layers" | "detail";

export interface LayerVisibility {
  imagery: boolean;
  burn: boolean;
  progression: boolean;
  front: boolean;
  contours: boolean;
  labels: boolean;
  hotspots: boolean;
}

export interface Bilingual {
  vi: string;
  en: string;
}

export interface Incident {
  id: string;
  name: Bilingual;
  province: Bilingual;
  district: Bilingual;
  forest: Bilingual;
  weather: Bilingual;
  note: Bilingual;
  start: number;
  end: number;
  path: [number, number][];
  elevM: number[];
  /** Full-grown half-width of the scar at each path vertex, kilometres. */
  radiiKm: number[];
  camera: {
    center: [number, number];
    zoom: number;
    pitch: number;
    bearing: number;
  };
}

export interface SeriesPoint {
  t: number;
  areaHa: number;
  rosMPerH: number;
  elevM: number;
}

export interface Hotspot {
  lng: number;
  lat: number;
  t: number;
  frpMw: number;
}

export interface CameraTarget {
  center: [number, number];
  zoom: number;
  pitch: number;
  bearing: number;
  durationMs?: number;
}

export interface MarkerSpec {
  id: string;
  lng: number;
  lat: number;
  label: string;
  kind: "fire" | "ignition" | "front" | "place";
  incidentId?: string;
}

export interface FrameGraphic {
  id: string;
  ring: [number, number][];
  path: [number, number][];
  front: [number, number][];
  hotspots: { lng: number; lat: number; frpMw: number }[];
  dimmed: boolean;
}

export interface MapViewState {
  mode: MapMode;
  flattened: boolean;
  layers: LayerVisibility;
  burnOpacity: number;
  graphics: FrameGraphic[];
  markers: MarkerSpec[];
}
