import { PROVINCE_BOUNDARY_SOURCE, provinceIndexFromGeoJson, type ProvinceIndex } from "../admin/provinces.ts";
import { readBoundaryText } from "./geojson-file.ts";

export interface BoundaryFeature {
  type: "Feature";
  id?: string;
  bbox?: number[];
  properties: Record<string, unknown>;
  geometry: unknown;
}

export interface BoundaryCollection {
  type: "FeatureCollection";
  vn_wildfire?: Record<string, unknown>;
  features: BoundaryFeature[];
}

let collection: BoundaryCollection | null = null;
let index: ProvinceIndex | null = null;

function provinces(): BoundaryCollection {
  if (!collection) {
    collection = JSON.parse(readBoundaryText("vietnam_provinces_34.geojson")) as BoundaryCollection;
  }
  return collection;
}

function loadIndex(): ProvinceIndex {
  if (!index) index = provinceIndexFromGeoJson(provinces());
  return index;
}

/** Fails the isolate if the committed file is not the 34-unit catalog. */
export const bundledProvinceIndex: ProvinceIndex = {
  get provinces() {
    return loadIndex().provinces;
  },
};

export function provinceCollection(codes: ReadonlySet<string>, since: string): BoundaryCollection & {
  attribution: string;
  licence: string;
  in_scope_since: string;
} {
  const source = provinces();
  return {
    ...source,
    attribution: PROVINCE_BOUNDARY_SOURCE.attribution,
    licence: PROVINCE_BOUNDARY_SOURCE.licence,
    in_scope_since: since,
    features: source.features.map((feature) => {
      const code = String(feature.properties.code ?? "");
      return {
        ...feature,
        properties: { ...feature.properties, in_scope: codes.has(code) },
      };
    }),
  };
}
