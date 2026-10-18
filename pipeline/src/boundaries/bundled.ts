import { PROVINCE_BOUNDARY_SOURCE, provinceIndexFromGeoJson } from "../admin/provinces.ts";
import { slugForCode } from "../province/units.ts";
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

const FEATURE_BY_CODE = new Map(collection.features.map((feature) => [String(feature.properties.code ?? ""), feature]));

export function boundaryFeature(code: string): BoundaryFeature | null {
  return FEATURE_BY_CODE.get(code) ?? null;
}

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
      const slug = slugForCode(code);
      return {
        ...feature,
        properties: { ...feature.properties, in_scope: codes.has(code), ...(slug ? { slug } : {}) },
      };
    }),
  };
}
