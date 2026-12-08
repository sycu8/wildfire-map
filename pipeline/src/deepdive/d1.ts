import { NEWS_MATCH_THRESHOLD } from "../config.ts";
import { forestSql } from "../filter/public.ts";
import { isPublicArticleUrl } from "../news/url.ts";
import { isVerifiedFireId, type VerifiedFire, type VerifiedFireArticle, type VerifiedFirePoint, type VerifiedFireSource } from "./types.ts";

/** Newest points kept per fire. The earliest detection is always added so the origin stays right. */
export const VERIFIED_POINT_CAP = 1500;

const HTTP_URL = "(lower(substr(m.url, 1, 8)) = 'https://' OR lower(substr(m.url, 1, 7)) = 'http://')";

interface MemberRow {
  id: string;
  lat: number;
  lon: number;
  acq_datetime_utc: string;
  frp: number | null;
  confidence: string | null;
  satellite: string | null;
  province: string | null;
  commune_vi?: string | null;
  commune_en?: string | null;
  district_vi?: string | null;
  district_en?: string | null;
}

interface MatchRow {
  url: string;
  title: string;
  source: string | null;
  published_at: string | null;
  province_code: string | null;
  created_at: string;
}

/**
 * Verified fires from migration 0011: a `fire_events` cluster whose `news_matches` row scores at
 * least `NEWS_MATCH_THRESHOLD`, and that still has a detection the public map shows. The verified
 * fire id is the cluster's `event_id`. Before 0011 is applied every id is unknown.
 */
export class D1VerifiedFireSource implements VerifiedFireSource {
  private tableReady: boolean | null = null;
  private columnNames: Set<string> | null = null;

  constructor(private readonly db: D1Database) {}

  async get(id: string): Promise<VerifiedFire | null> {
    if (!isVerifiedFireId(id) || !(await this.ready())) return null;
    const matches = await this.db
      .prepare(
        `SELECT m.url AS url, m.title AS title, m.source AS source, m.published_at AS published_at,
                m.province_code AS province_code, m.created_at AS created_at
         FROM news_matches m
         WHERE m.event_id = ?1 AND m.match_score >= ?2 AND ${HTTP_URL}
         ORDER BY m.match_score DESC, m.published_at DESC, m.url`,
      )
      .bind(id, NEWS_MATCH_THRESHOLD)
      .all<MatchRow>();
    const rows = (matches.results ?? []).filter((row) => isPublicArticleUrl(row.url));
    if (rows.length === 0) return null;
    const cols = await this.columns();
    if (!(await this.hasPublicMember(id, cols))) return null;

    const kept = this.keptWhere(cols);
    const admin = cols.has("commune_vi")
      ? "d.commune_vi AS commune_vi, d.commune_en AS commune_en, d.district_vi AS district_vi, d.district_en AS district_en"
      : "NULL AS commune_vi, NULL AS commune_en, NULL AS district_vi, NULL AS district_en";
    const select = `SELECT d.id AS id, d.lat AS lat, d.lon AS lon, d.acq_datetime_utc AS acq_datetime_utc, d.frp AS frp,
                           d.confidence AS confidence, d.satellite AS satellite, d.province AS province, ${admin}
                    FROM event_detections ed INNER JOIN detections d ON d.id = ed.detection_id
                    WHERE ed.event_id = ?1 AND ${kept}`;
    const newest = await this.db.prepare(`${select} ORDER BY d.acq_datetime_utc DESC, d.id LIMIT ?2`).bind(id, VERIFIED_POINT_CAP).all<MemberRow>();
    const members = newest.results ?? [];
    if (members.length === VERIFIED_POINT_CAP) {
      const first = await this.db.prepare(`${select} ORDER BY d.acq_datetime_utc ASC, d.id LIMIT 1`).bind(id).all<MemberRow>();
      const origin = first.results?.[0];
      if (origin && !members.some((row) => row.id === origin.id)) members.push(origin);
    }
    if (members.length === 0) return null;
    members.sort((a, b) => a.acq_datetime_utc.localeCompare(b.acq_datetime_utc) || a.id.localeCompare(b.id));

    const points: VerifiedFirePoint[] = members.map((row) => ({
      lat: Number(row.lat),
      lon: Number(row.lon),
      time_utc: row.acq_datetime_utc,
      frp: row.frp == null ? null : Number(row.frp),
      confidence: row.confidence ?? null,
      satellite: row.satellite ?? null,
      detection_id: row.id,
    }));
    const articles: VerifiedFireArticle[] = [];
    const seen = new Set<string>();
    for (const row of rows) {
      if (seen.has(row.url)) continue;
      seen.add(row.url);
      articles.push({ url: row.url, title: row.title, source: row.source ?? null, published_at: row.published_at ?? null });
    }
    const province = members.find((row) => row.province)?.province ?? rows.find((row) => row.province_code)?.province_code ?? null;
    const verifiedAt = rows.map((row) => row.created_at).sort()[0] ?? null;
    const origin = members[0];
    return {
      id,
      province_code: province == null ? null : String(province),
      points,
      articles,
      verified_at: verifiedAt,
      commune_vi: origin?.commune_vi || null,
      commune_en: origin?.commune_en || null,
      district_vi: origin?.district_vi || null,
      district_en: origin?.district_en || null,
    };
  }

  async idForDetection(detectionId: string): Promise<string | null> {
    if (!(await this.ready())) return null;
    const cols = await this.columns();
    const response = await this.db
      .prepare(
        `SELECT ed.event_id AS event_id
         FROM event_detections ed INNER JOIN news_matches m ON m.event_id = ed.event_id
         INNER JOIN detections d ON d.id = ed.detection_id
         WHERE ${this.keptWhere(cols)} AND ed.detection_id = ?1 AND m.match_score >= ?2 AND ${HTTP_URL}
         ORDER BY m.match_score DESC, ed.event_id
         LIMIT 1`,
      )
      .bind(detectionId, NEWS_MATCH_THRESHOLD)
      .all<{ event_id: string }>();
    const id = response.results?.[0]?.event_id;
    return id && isVerifiedFireId(String(id)) ? String(id) : null;
  }

  /** The public map shows this cluster: one member in Vietnam that the forest filter kept. */
  private async hasPublicMember(id: string, cols: Set<string>): Promise<boolean> {
    
    const response = await this.db
      .prepare(
        `SELECT 1 AS ok FROM event_detections ed INNER JOIN detections d ON d.id = ed.detection_id
         WHERE ed.event_id = ?1 AND ${this.keptWhere(cols)} LIMIT 1`,
      )
      .bind(id)
      .all<{ ok: number }>();
    return (response.results ?? []).length > 0;
  }

  /** Members the filter did not drop. Unknown land-cover and known built-up points never appear. */
  private keptWhere(cols: Set<string>): string {
    const parts = ["d.province IS NOT NULL"];
    if (cols.has("filter_reason")) parts.push("(d.filter_reason IS NULL OR d.filter_reason = '')");
    if (cols.has("landcover_class")) parts.push(forestSql("d.landcover_class"));
    if (cols.has("near_built_up")) parts.push("(d.near_built_up IS NULL OR d.near_built_up = 0)");
    return parts.join(" AND ");
  }

  private async ready(): Promise<boolean> {
    if (this.tableReady) return true;
    const response = await this.db
      .prepare("SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = 'news_matches'")
      .all<{ ok: number }>();
    // Only a positive answer is cached, so applying 0011 takes effect without a redeploy.
    this.tableReady = (response.results ?? []).length > 0;
    return this.tableReady;
  }

  private async columns(): Promise<Set<string>> {
    if (this.columnNames) return this.columnNames;
    const response = await this.db.prepare("PRAGMA table_info(detections)").all<{ name: string }>();
    this.columnNames = new Set((response.results ?? []).map((row) => row.name));
    return this.columnNames;
  }
}
