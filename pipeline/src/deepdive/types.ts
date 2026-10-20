/**
 * The contract between the verified-fire store and the per-fire deep dive.
 *
 * A verified fire is a cluster of FIRMS detections that news articles matched to a
 * forest fire. The store that fills it (a D1 table of article matches) lives outside
 * this module; anything that implements `VerifiedFireSource` can back the deep dive.
 */

/** URL-safe id. It is a path segment of `/fire/<id>` and `/api/verified-fires/<id>`. */
export const VERIFIED_FIRE_ID = /^[A-Za-z0-9_-]{1,96}$/;

export interface VerifiedFirePoint {
  lat: number;
  lon: number;
  /** ISO 8601 UTC acquisition time. */
  time_utc: string;
  frp: number | null;
  confidence: string | null;
  satellite: string | null;
  /** `detections.id` when the point came from D1. */
  detection_id?: string | null;
}

export interface VerifiedFireArticle {
  url: string;
  title: string;
  source: string | null;
  /** ISO 8601, or null when the article has no date. */
  published_at: string | null;
}

export interface VerifiedFire {
  id: string;
  province_code: string | null;
  points: VerifiedFirePoint[];
  articles: VerifiedFireArticle[];
  verified_at: string | null;
  /** Official commune of the earliest detection, when sql/admin-forest has been applied. */
  commune_vi?: string | null;
  commune_en?: string | null;
  /** Old district or town, when OSM still has a place node inside that commune. */
  district_vi?: string | null;
  district_en?: string | null;
  /** Fixture data for demos and tests. The page says so. */
  demo?: boolean;
}

export interface VerifiedFireSource {
  get(id: string): Promise<VerifiedFire | null>;
  /** The verified fire a detection belongs to, so the map popup can link to it. */
  idForDetection(detectionId: string): Promise<string | null>;
}

export function isVerifiedFireId(id: string): boolean {
  return VERIFIED_FIRE_ID.test(id);
}
