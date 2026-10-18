import { createRequire } from "node:module";

/**
 * Union overlapping parts of one province so the multipolygon is valid.
 * Hoàng Sa reefs overlap the islands inside them, and a Trường Sa reef sits
 * inside another. buffer(0) is the JTS equivalent of a zero-width buffer /
 * make-valid: overlapping filled parts become one polygon, and open water
 * that was not inside any part stays outside.
 */
const require = createRequire(import.meta.url);
const jsts = require("jsts") as {
  io: {
    GeoJSONReader: new () => { read: (geometry: unknown) => JstsGeometry };
    GeoJSONWriter: new () => { write: (geometry: JstsGeometry) => GeoJsonGeometry };
  };
  operation: {
    valid: {
      IsValidOp: new (geometry: JstsGeometry) => {
        isValid: () => boolean;
        getValidationError: () => { getMessage: () => string } | null;
      };
    };
  };
};

interface JstsGeometry {
  buffer: (distance: number) => JstsGeometry;
  intersection: (other: JstsGeometry) => JstsGeometry;
  getGeometryType: () => string;
}

interface GeoJsonGeometry {
  type: string;
  coordinates?: unknown;
  geometries?: GeoJsonGeometry[];
}

export interface Validity {
  valid: boolean;
  reason: string | null;
}

type Ring = [number, number][];
type Polygon = Ring[];
type Multi = Polygon[];

export function repairMultiPolygon(polygons: Multi): Multi {
  if (polygons.length === 0) return polygons;
  const reader = new jsts.io.GeoJSONReader();
  const writer = new jsts.io.GeoJSONWriter();
  const source = { type: "MultiPolygon", coordinates: polygons };
  let geometry = reader.read(source).buffer(0);
  let multi = roundMulti(toMulti(writer.write(geometry)));
  const check = validityOf({ type: "MultiPolygon", coordinates: multi });
  if (!check.valid) {
    geometry = reader.read({ type: "MultiPolygon", coordinates: multi }).buffer(0);
    multi = roundMulti(toMulti(writer.write(geometry)));
  }
  return multi;
}

/** Keep the part of `subject` that lies inside `mask`. Empty when they do not meet. */
export function clipMultiPolygon(subject: Multi, mask: Multi): Multi {
  if (subject.length === 0 || mask.length === 0) return [];
  const reader = new jsts.io.GeoJSONReader();
  const writer = new jsts.io.GeoJSONWriter();
  const hit = reader
    .read({ type: "MultiPolygon", coordinates: subject })
    .intersection(reader.read({ type: "MultiPolygon", coordinates: mask }));
  return roundMulti(toMulti(writer.write(hit)));
}

export function validityOf(geometry: { type: string; coordinates: unknown }): Validity {
  const reader = new jsts.io.GeoJSONReader();
  const parsed = reader.read(geometry);
  const op = new jsts.operation.valid.IsValidOp(parsed);
  if (op.isValid()) return { valid: true, reason: null };
  return { valid: false, reason: op.getValidationError()?.getMessage() ?? "invalid" };
}

function toMulti(geometry: GeoJsonGeometry): Multi {
  if (geometry.type === "Polygon") return [cleanPolygon(geometry.coordinates)];
  if (geometry.type === "MultiPolygon") {
    const polygons = geometry.coordinates as unknown[];
    return polygons.map((polygon) => cleanPolygon(polygon)).filter((polygon) => polygon.length > 0);
  }
  if (geometry.type === "GeometryCollection") {
    const polygons: Multi = [];
    for (const child of geometry.geometries ?? []) polygons.push(...toMulti(child));
    return polygons;
  }
  throw new Error(`repaired geometry is ${geometry.type}`);
}

function cleanPolygon(coordinates: unknown): Polygon {
  if (!Array.isArray(coordinates)) return [];
  const rings: Polygon = [];
  for (const ring of coordinates) {
    const cleaned = cleanRing(ring);
    if (cleaned) rings.push(cleaned);
  }
  return rings;
}

function cleanRing(ring: unknown): Ring | null {
  if (!Array.isArray(ring)) return null;
  const out: Ring = [];
  for (const point of ring) {
    if (!Array.isArray(point) || point.length < 2) continue;
    const next: [number, number] = [round5(Number(point[0])), round5(Number(point[1]))];
    if (!Number.isFinite(next[0]) || !Number.isFinite(next[1])) continue;
    const prev = out[out.length - 1];
    if (prev && prev[0] === next[0] && prev[1] === next[1]) continue;
    out.push(next);
  }
  if (out.length < 3) return null;
  const first = out[0];
  const last = out[out.length - 1];
  if (first[0] !== last[0] || first[1] !== last[1]) out.push(first);
  return out.length >= 4 ? out : null;
}

function roundMulti(polygons: Multi): Multi {
  return polygons.filter((polygon) => polygon.length > 0 && polygon[0].length >= 4);
}

function round5(value: number): number {
  return Math.round(value * 1e5) / 1e5;
}
