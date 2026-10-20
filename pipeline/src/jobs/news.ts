import { NEWS_MATCH_THRESHOLD } from "../config.ts";
import { log } from "../log.ts";
import { NEWS_FEEDS, NEWS_FETCH_HEADERS } from "../news/feeds.ts";
import { COMMUNES } from "../news/communes.ts";
import { GAZETTEER } from "../news/gazetteer.ts";
import { matchArticle, type MatchCluster, type NewsArticle } from "../news/match.ts";
import { parseRss } from "../news/rss.ts";
import { isPublicArticleUrl } from "../news/url.ts";

/** Towns plus xã, phường, and thị trấn. The same array is reused so the name index stays warm. */
const PLACES = [...GAZETTEER, ...COMMUNES];

const LOOKBACK_MS = 45 * 86_400_000;

export interface NewsMatchResult {
  fetched: number;
  keyword: number;
  matched: number;
  stored: number;
}

/**
 * Fetch the public RSS list and store explainable matches.
 * Place names come from the catalog and the article text. Workers AI is not called.
 */
export async function runNewsMatch(args: {
  db: D1Database;
  fetch: typeof fetch;
  now?: Date;
}): Promise<NewsMatchResult> {
  const now = args.now ?? new Date();
  const table = await args.db.prepare("SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = 'news_matches'").all<{ ok: number }>();
  if ((table.results ?? []).length === 0) {
    log("warn", "news_table_missing", {});
    return { fetched: 0, keyword: 0, matched: 0, stored: 0 };
  }
  const clusters = await loadClusters(args.db, new Date(now.getTime() - LOOKBACK_MS).toISOString());
  const articles = await fetchArticles(args.fetch);
  let keyword = 0;
  let matched = 0;
  let stored = 0;
  const createdAt = now.toISOString();
  for (const article of articles) {
    const decision = matchArticle(article, clusters, PLACES);
    if (decision.reasons[0] !== "no fire keyword") keyword += 1;
    if (!decision.accepted || !decision.eventId || !decision.detectionId) continue;
    if (!isPublicArticleUrl(article.url)) continue;
    matched += 1;
    const id = await matchId(article.url, decision.eventId);
    await args.db
      .prepare(
        `INSERT OR REPLACE INTO news_matches (
           id, detection_id, event_id, url, title, source, published_at, match_score, place_name, province_code, created_at
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)`,
      )
      .bind(
        id,
        decision.detectionId,
        decision.eventId,
        article.url,
        article.title,
        article.source,
        article.publishedAt,
        decision.score,
        decision.placeName,
        decision.provinceCode,
        createdAt,
      )
      .run();
    stored += 1;
    await clearUrbanUnit(args.db, decision.eventId);
  }
  log("info", "news_match", { fetched: articles.length, keyword, matched, stored, clusters: clusters.length, threshold: NEWS_MATCH_THRESHOLD });
  return { fetched: articles.length, keyword, matched, stored };
}

async function fetchArticles(fetchImpl: typeof fetch): Promise<NewsArticle[]> {
  const articles: NewsArticle[] = [];
  let failures = 0;
  for (const feed of NEWS_FEEDS) {
    try {
      const response = await fetchImpl(feed.url, { headers: NEWS_FETCH_HEADERS });
      if (!response.ok) {
        failures += 1;
        log("warn", "news_feed_failed", { source: feed.source, status: response.status });
        continue;
      }
      const parsed = parseRss(await response.text(), feed.source);
      articles.push(...parsed);
    } catch (error) {
      failures += 1;
      const message = error instanceof Error ? error.message : "unknown error";
      log("warn", "news_feed_failed", { source: feed.source, message });
    }
  }
  if (failures === NEWS_FEEDS.length) throw new Error("all news feeds failed");
  return articles;
}

async function loadClusters(db: D1Database, since: string): Promise<MatchCluster[]> {
  const columns = await db.prepare("PRAGMA table_info(detections)").all<{ name: string }>();
  const names = new Set((columns.results ?? []).map((column) => column.name));
  const urban = names.has("near_built_up") ? "AND (d.near_built_up IS NULL OR d.near_built_up = 0)" : "";
  const landcover = names.has("landcover_class") ? "AND d.landcover_class IN (10, 95)" : "";
  const reason = names.has("filter_reason")
    ? "AND (d.filter_reason IS NULL OR d.filter_reason = '' OR d.filter_reason = 'urban_unit')"
    : "";
  const response = await db
    .prepare(
      `SELECT e.id AS event_id, e.province AS province_code, e.start AS start, e.end AS end,
              e.centroid_lat AS lat, e.centroid_lon AS lon,
              COALESCE(det.district, '') AS district, ed.detection_id AS detection_id, d.acq_datetime_utc AS acq
       FROM fire_events e
       JOIN event_detections ed ON ed.event_id = e.id
       JOIN detections d ON d.id = ed.detection_id
       LEFT JOIN event_detail det ON det.event_id = e.id
       WHERE e.end >= ?1 AND e.province IS NOT NULL ${reason} ${landcover} ${urban}`,
    )
    .bind(since)
    .all<{
      event_id: string;
      province_code: string;
      start: string;
      end: string;
      lat: number;
      lon: number;
      district: string;
      detection_id: string;
      acq: string;
    }>();
  const grouped = new Map<string, MatchCluster>();
  for (const row of response.results ?? []) {
    const current = grouped.get(row.event_id);
    const member = { id: String(row.detection_id), time: String(row.acq) };
    if (current) {
      current.members = [...current.members, member];
      continue;
    }
    grouped.set(row.event_id, {
      eventId: String(row.event_id),
      provinceCode: String(row.province_code),
      district: row.district ? String(row.district) : null,
      lat: Number(row.lat),
      lon: Number(row.lon),
      start: String(row.start),
      end: String(row.end),
      members: [member],
    });
  }
  return [...grouped.values()];
}

/** A later article can bring back a forest pixel that was hidden only because its admin unit is urban. */
async function clearUrbanUnit(db: D1Database, eventId: string): Promise<void> {
  const columns = await db.prepare("PRAGMA table_info(detections)").all<{ name: string }>();
  const names = new Set((columns.results ?? []).map((column) => column.name));
  if (!names.has("filter_reason") || !names.has("landcover_class")) return;
  await db
    .prepare(
      `UPDATE detections SET filter_reason = NULL
       WHERE filter_reason = 'urban_unit'
         AND landcover_class IN (10, 95)
         AND id IN (SELECT detection_id FROM event_detections WHERE event_id = ?1)`,
    )
    .bind(eventId)
    .run();
}

async function matchId(url: string, eventId: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${url}\n${eventId}`));
  const hex = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return `news_${hex.slice(0, 32)}`;
}
