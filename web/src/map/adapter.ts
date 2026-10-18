export type MapMode = "satellite" | "artistic";

export type MapFire = {
  lon: number;
  lat: number;
  frp: number | null;
  provinceCode: string;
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
  text: string;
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

export type MapViewState = {
  mode: MapMode;
  flat: boolean;
  selected: string | null;
  fires: MapFire[];
  heat: MapHeatBin[] | null;
  provinces: ProvinceCollection;
  labels: MapLabel[];
  /** Null hides the fire-danger grid. */
  forecast: MapForecastCell[] | null;
};

export type CameraTarget = {
  center: [number, number];
  zoom: number;
};

export type MapAdapterOptions = {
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
  whenReady(): Promise<void>;
  /** One-time flyover. A second call does nothing. The app waits until the tour closes. */
  playIntro(): void;
}
