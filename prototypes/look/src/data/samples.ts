import { DERIVED_ELEV_M, DERIVED_PATHS } from "./derived.ts";
import type { CameraTarget, Incident } from "../types";

function at(iso: string): number {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) throw new Error(`Bad date ${iso}`);
  return t;
}

interface Draft {
  id: string;
  name: Incident["name"];
  province: Incident["name"];
  district: Incident["name"];
  forest: Incident["name"];
  weather: Incident["name"];
  note: Incident["name"];
  start: string;
  end: string;
  radiiKm: number[];
  camera: Incident["camera"];
}

const SHARED_NOTE: Incident["note"] = {
  vi: "Vết cháy, đường lan và FRP là hình mẫu minh hoạ, không phải số đo FIRMS. Độ cao lấy từ địa hình công khai dọc đường mẫu.",
  en: "The scar, spread path, and FRP are illustrative shapes, not FIRMS measurements. Elevations are sampled from public terrain along the sample path.",
};

const DRAFTS: Draft[] = [
  {
    id: "sample-kon-plong",
    name: { vi: "Mẫu Kon Plông 2024", en: "Kon Plông sample 2024" },
    province: { vi: "Kon Tum", en: "Kon Tum" },
    district: { vi: "Huyện Kon Plông", en: "Kon Plông district" },
    forest: { vi: "Rừng thường xanh núi trung bình", en: "Mid-montane evergreen forest" },
    weather: {
      vi: "32°C · gió tây nam 5 m/s · ẩm 46% · không mưa",
      en: "32°C · SW wind 5 m/s · humidity 46% · no rain",
    },
    note: SHARED_NOTE,
    start: "2024-03-04T06:30:00+07:00",
    end: "2024-03-11T18:00:00+07:00",
    radiiKm: [0.45, 0.62, 0.9, 1.15, 1.35, 1.1, 0.8],
    camera: { center: [108.16, 14.82], zoom: 11.55, pitch: 62, bearing: -32 },
  },
  {
    id: "sample-muong-la",
    name: { vi: "Mẫu Mường La 2023", en: "Mường La sample 2023" },
    province: { vi: "Sơn La", en: "Sơn La" },
    district: { vi: "Huyện Mường La", en: "Mường La district" },
    forest: { vi: "Rừng lá kim hỗn giao trên núi", en: "Montane mixed conifer" },
    weather: {
      vi: "29°C · gió tây 6 m/s · ẩm 41% · không mưa",
      en: "29°C · W wind 6 m/s · humidity 41% · no rain",
    },
    note: SHARED_NOTE,
    start: "2023-04-12T07:00:00+07:00",
    end: "2023-04-16T17:00:00+07:00",
    radiiKm: [0.35, 0.5, 0.7, 0.85, 0.6],
    camera: { center: [104.18, 21.5], zoom: 11.15, pitch: 60, bearing: 24 },
  },
  {
    id: "sample-dam-rong",
    name: { vi: "Mẫu Đam Rông 2025", en: "Đam Rông sample 2025" },
    province: { vi: "Lâm Đồng", en: "Lâm Đồng" },
    district: { vi: "Huyện Đam Rông", en: "Đam Rông district" },
    forest: { vi: "Rừng lá rộng thường xanh", en: "Evergreen broadleaf forest" },
    weather: {
      vi: "31°C · gió đông bắc 4 m/s · ẩm 52% · không mưa",
      en: "31°C · NE wind 4 m/s · humidity 52% · no rain",
    },
    note: SHARED_NOTE,
    start: "2025-02-20T08:00:00+07:00",
    end: "2025-02-24T16:00:00+07:00",
    radiiKm: [0.4, 0.55, 0.8, 0.95, 0.7],
    camera: { center: [108.22, 12.05], zoom: 11.2, pitch: 58, bearing: -18 },
  },
  {
    id: "sample-tuong-duong",
    name: { vi: "Mẫu Tương Dương 2022", en: "Tương Dương sample 2022" },
    province: { vi: "Nghệ An", en: "Nghệ An" },
    district: { vi: "Huyện Tương Dương", en: "Tương Dương district" },
    forest: { vi: "Rừng phục hồi trên đồi", en: "Regenerating hill forest" },
    weather: {
      vi: "34°C · gió tây 7 m/s · ẩm 44% · không mưa",
      en: "34°C · W wind 7 m/s · humidity 44% · no rain",
    },
    note: SHARED_NOTE,
    start: "2022-06-08T06:00:00+07:00",
    end: "2022-06-12T18:00:00+07:00",
    radiiKm: [0.32, 0.48, 0.6, 0.78, 0.5],
    camera: { center: [104.62, 19.31], zoom: 11.05, pitch: 57, bearing: 12 },
  },
  {
    id: "sample-kbang",
    name: { vi: "Mẫu Kbang 2026", en: "Kbang sample 2026" },
    province: { vi: "Gia Lai", en: "Gia Lai" },
    district: { vi: "Huyện Kbang", en: "Kbang district" },
    forest: { vi: "Rừng khộp và rừng thường xanh", en: "Deciduous dipterocarp and evergreen" },
    weather: {
      vi: "33°C · gió đông 5 m/s · ẩm 48% · không mưa",
      en: "33°C · E wind 5 m/s · humidity 48% · no rain",
    },
    note: SHARED_NOTE,
    start: "2026-03-02T07:30:00+07:00",
    end: "2026-03-06T15:00:00+07:00",
    radiiKm: [0.38, 0.55, 0.7, 0.62, 0.45],
    camera: { center: [108.54, 14.3], zoom: 11.1, pitch: 59, bearing: -8 },
  },
];

function build(draft: Draft): Incident {
  const path = DERIVED_PATHS[draft.id];
  const elevM = DERIVED_ELEV_M[draft.id];
  if (!path || !elevM) throw new Error(`Missing terrain for ${draft.id}`);
  if (path.length !== draft.radiiKm.length || elevM.length !== path.length) {
    throw new Error(`Path length mismatch for ${draft.id}`);
  }
  return {
    id: draft.id,
    name: draft.name,
    province: draft.province,
    district: draft.district,
    forest: draft.forest,
    weather: draft.weather,
    note: draft.note,
    start: at(draft.start),
    end: at(draft.end),
    path,
    elevM,
    radiiKm: draft.radiiKm,
    camera: draft.camera,
  };
}

export const INCIDENTS: Incident[] = DRAFTS.map(build);

export function incidentById(id: string | null): Incident | null {
  if (!id) return null;
  return INCIDENTS.find((item) => item.id === id) ?? null;
}

export interface PlaceTarget {
  id: string;
  label: "placeVietnam" | "placeNorthwest" | "placeHighlands" | "placeHoangSa" | "placeTruongSa";
  camera: CameraTarget;
  marker?: { lng: number; lat: number };
}

export const HOME_CAMERA: CameraTarget = {
  center: [106.6, 15.55],
  zoom: 5.15,
  pitch: 50,
  bearing: -14,
  durationMs: 1500,
};

export const PLACES: PlaceTarget[] = [
  {
    id: "vietnam",
    label: "placeVietnam",
    camera: { center: [106.6, 15.55], zoom: 5.15, pitch: 50, bearing: -14, durationMs: 1600 },
  },
  {
    id: "northwest",
    label: "placeNorthwest",
    camera: { center: [103.9, 21.7], zoom: 7.15, pitch: 58, bearing: 18, durationMs: 1600 },
  },
  {
    id: "highlands",
    label: "placeHighlands",
    camera: { center: [108.05, 13.7], zoom: 7.05, pitch: 56, bearing: -20, durationMs: 1600 },
  },
  {
    id: "hoang-sa",
    label: "placeHoangSa",
    camera: { center: [112.2, 16.5], zoom: 7.6, pitch: 46, bearing: -8, durationMs: 1700 },
    marker: { lng: 112.0, lat: 16.55 },
  },
  {
    id: "truong-sa",
    label: "placeTruongSa",
    camera: { center: [114.0, 9.6], zoom: 6.7, pitch: 44, bearing: 6, durationMs: 1800 },
    marker: { lng: 114.3, lat: 9.55 },
  },
];
