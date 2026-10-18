import { PROVINCE_BOUNDARY_SOURCE, provinceIndexFromGeoJson } from "../admin/provinces.ts";
import provincesText from "../../boundaries/vietnam_provinces_34.geojson";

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

const collection = JSON.parse(provincesText) as BoundaryCollection;

/** Fails the isolate if the committed file is not the 34-unit catalog. */
export const bundledProvinceIndex = provinceIndexFromGeoJson(collection);

export function provinceCollection(codes: ReadonlySet<string>, since: string): BoundaryCollection & {
  attribution: string;
  licence: string;
  in_scope_since: string;
} {
  return {
    ...collection,
    attribution: PROVINCE_BOUNDARY_SOURCE.attribution,
    licence: PROVINCE_BOUNDARY_SOURCE.licence,
    in_scope_since: since,
    features: collection.features.map((feature) => {
      const code = String(feature.properties.code ?? "");
      return {
        ...feature,
        properties: { ...feature.properties, in_scope: codes.has(code) },
      };
    }),
  };
}
