import {enqueue,extractLeads,paragraphs,parseVov,trusted} from "../news/press.ts";
import { NEWS_MATCH_THRESHOLD } from "../config.ts";
import { log } from "../log.ts";
import { collectBulletin } from "../news/collect.ts";
import type { R2ObjectStore } from "../store/r2.ts";
import { waitTurn, NEWS_FEEDS, NEWS_FETCH_HEADERS, NEWS_HOST_GAP_MS, type NewsSource } from "../news/feeds.ts";
import { COMMUNES } from "../news/communes.ts";
import { GAZETTEER } from "../news/gazetteer.ts";
import { articleAdmin, articleLede, isReportableFire, matchArticle, type MatchCluster, type NewsArticle } from "../news/match.ts";
import { descriptionFromHtml } from "../news/search.ts";
import { parseRss } from "../news/rss.ts";
import { robotsDecision } from "../news/robots.ts";
import { parseSearchHtml } from "../news/search.ts";
import { isPublicArticleUrl } from "../news/url.ts";

/** Towns plus xã, phường, and thị trấn. The same array is reused so the name index stays warm. */
const PLACES = [...GAZETTEER, ...COMMUNES];

const LOOKBACK_MS = 45 * 86_400_000;


export interface NewsMatchResult {
  fetched: number;
  keyword: number;
  matched: number;
  stored: number;
  incidents: number;
  blocked: number;
  deduped: number;
  /** Forest clusters the matcher was allowed to link. */
  clusters: number;
}

export interface NewsCrawlOptions {
  db: D1Database;
  fetch: typeof fetch;
  now?: Date;
  /** Gap between requests to one host. Tests pass 0. The cron uses NEWS_HOST_GAP_MS. */
  gapMs?: number;
  /** When false, robots.txt is not fetched. The cron checks it. */
  polite?: boolean;
  sources?: readonly NewsSource[];
  bulletin?: R2ObjectStore;
}

/**
 * Fetch the public RSS list and each site's own search, then store explainable matches.
 * An article with a place and no satellite detection is a ground-truth incident.
 * Place names come from the catalog and the article text. Workers AI is not called.
 */
export async function runNewsMatch(args: NewsCrawlOptions): Promise<NewsMatchResult> {
  const now = args.now ?? new Date();
  const table = await args.db.prepare("SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = 'news_matches'").all<{ ok: number }>();
  if ((table.results ?? []).length === 0) {
    log("warn", "news_table_missing", {});
    return { fetched: 0, keyword: 0, matched: 0, stored: 0, incidents: 0, blocked: 0, deduped: 0, clusters: 0 };
  }
  const pressReady = await tableExists(args.db,"press_leads");
  const incidentsReady = await tableExists(args.db, "ground_truth_incidents");
  const clusters = await loadClusters(args.db, new Date(now.getTime() - LOOKBACK_MS).toISOString());
  const robots = new Map<string, string | null>();
  const gapMs = args.gapMs ?? NEWS_HOST_GAP_MS;
  const polite = args.polite !== false;
  async function refreshBulletin(articles: NewsArticle[]) {
    if (!args.bulletin) return;
    try {
      const stats = await collectBulletin(args.bulletin, articles, args.fetch, now);
      log("info", "bulletin_refresh", stats);
    } catch {
      log("warn", "bulletin_refresh_failed", {});
    }
  }
  const crawl = await fetchArticles(args.fetch, args.sources ?? NEWS_FEEDS, gapMs, polite, robots)
    .catch(async error => {
      // Tag listings can still be available during a feed outage.
      await refreshBulletin([]);
      throw error;
    });
  await refreshBulletin(crawl.articles);
  let keyword = 0;
  let matched = 0;
  let stored = 0;
  let incidents = 0;
  let deduped = 0;
  let pageFetches = 0;
  const createdAt = now.toISOString();
  const seen = new Set<string>();
  for (const article of crawl.articles) {
    if (seen.has(article.url)) {
      deduped += 1;
      continue;
    }
    seen.add(article.url);
    let decision = matchArticle(article, clusters, PLACES);
    if (decision.reasons[0] !== "no fire keyword") keyword += 1;
    if (!isPublicArticleUrl(article.url)) continue;
    if ((!decision.accepted || pressReady) && decision.reasons[0] !== "no fire keyword" && pageFetches < 12 && trusted(article.url)) {
      pageFetches += 1;
      const html = await readArticleHtml(args.fetch, article.url, robots, gapMs, polite);
      const extra = descriptionFromHtml(html);
      if (pressReady && html && Date.parse(article.publishedAt)<=now.getTime()) {
        const leads=extractLeads(article,paragraphs(html));
        for(const lead of leads.slice(0,12)){
          try{await enqueue(args.db,lead);}catch{log("warn","press_lead_deferred",{source:article.source});}
        }
        // Never assign one roundup to a single event.
        if(leads.length>1) continue;
      }
      if (extra) decision = matchArticle({ ...article, description: extra }, clusters, PLACES);
    }
    if (decision.accepted && decision.eventId && decision.detectionId) {
      const existing = await args.db
        .prepare("SELECT id FROM news_matches WHERE url = ?1 AND event_id = ?2")
        .bind(article.url, decision.eventId)
        .all<{ id: string }>();
      if ((existing.results ?? []).length > 0) {
        deduped += 1;
        continue;
      }
      matched += 1;
      const id = await matchId(article.url, decision.eventId);
      await args.db
        .prepare(
          `INSERT OR IGNORE INTO news_matches (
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
      continue;
    }
    if (!incidentsReady || decision.reasons[0] === "no fire keyword" || !isReportableFire(article, PLACES)) continue;
    const admin = articleAdmin(`${article.title} ${articleLede(article.description)}`);
    if (!admin.provinceCode || (!admin.commune && !admin.district)) continue;
    const known = await args.db
      .prepare("SELECT url FROM ground_truth_incidents WHERE url = ?1 UNION SELECT url FROM news_matches WHERE url = ?1")
      .bind(article.url)
      .all<{ url: string }>();
    if ((known.results ?? []).length > 0) {
      deduped += 1;
      continue;
    }
    const id = await incidentId(article.url);
    const place = [admin.commune, admin.district, admin.provinceName].filter(Boolean).join(", ");
    await args.db
      .prepare(
        `INSERT OR IGNORE INTO ground_truth_incidents (
           id, url, title, source, published_at, commune_vi, district_vi, province_code, place_name, created_at
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)`,
      )
      .bind(id, article.url, article.title, article.source, article.publishedAt, admin.commune, admin.district, admin.provinceCode, place, createdAt)
      .run();
    incidents += 1;
  }
  log("info", "news_match", {
    fetched: crawl.articles.length,
    keyword,
    matched,
    stored,
    incidents,
    blocked: crawl.blocked,
    deduped,
    clusters: clusters.length,
    threshold: NEWS_MATCH_THRESHOLD,
    pages: pageFetches,
  });
  return {
    fetched: crawl.articles.length,
    keyword,
    matched,
    stored,
    incidents,
    blocked: crawl.blocked,
    deduped: deduped + crawl.deduped,
    clusters: clusters.length,
  };
}

export async function fetchArticles(
  fetchImpl: typeof fetch,
  sources: readonly NewsSource[] = NEWS_FEEDS,
  gapMs = NEWS_HOST_GAP_MS,
  polite = true,
  robots = new Map<string, string | null>(),
): Promise<{ articles: NewsArticle[]; blocked: number; failed: number; deduped: number }> {
  const articles: NewsArticle[] = [];
  const seen = new Set<string>();
  let failures = 0;
  let blocked = 0;
  let attempted = 0;
  let deduped = 0;
  for (const source of sources) {
    let target: URL;
    try {
      target = new URL(source.url);
    } catch {
      failures += 1;
      continue;
    }
    if (polite) {
      const decision = await robotsFor(fetchImpl, target, robots, gapMs);
      if (!decision.allow) {
        blocked += 1;
        log("info", "news_robots_blocked", { source: source.source, path: target.pathname });
        continue;
      }
      await waitTurn(target.host, target.hostname==="vov.vn"?Math.max(decision.delayMs,20000):decision.delayMs);
    }
    attempted += 1;
    try {
      const response = await fetchImpl(source.url, { headers: NEWS_FETCH_HEADERS });
      if (!response.ok) {
        failures += 1;
        log("warn", "news_feed_failed", { source: source.source, status: response.status });
        continue;
      }
      const body = await response.text();
      const parsed = source.kind==="sitemap" ? parseVov(body) : source.kind === "html" ? parseSearchHtml(body, source.source, source.url) : parseRss(body, source.source);
      for (const article of parsed) {
        if (seen.has(article.url)) {
          deduped += 1;
          continue;
        }
        seen.add(article.url);
        articles.push(article);
      }
    } catch (error) {
      failures += 1;
      const message = error instanceof Error ? error.message : "unknown error";
      log("warn", "news_feed_failed", { source: source.source, message });
    }
  }
  if (attempted > 0 && failures === attempted) throw new Error("all news feeds failed");
  return { articles, blocked, failed: failures, deduped };
}

async function robotsFor(fetchImpl: typeof fetch, target: URL, cache: Map<string, string | null>, gapMs: number) {
  const cached = cache.get(target.host);
  if (cached !== undefined) return robotsDecision(cached ?? "", target, "FireTrace", gapMs);
  const robotsUrl = `${target.origin}/robots.txt`;
  await waitTurn(target.host, gapMs);
  try {
    const response = await fetchImpl(robotsUrl, { headers: NEWS_FETCH_HEADERS });
    const body = response.ok ? await response.text() : "";
    cache.set(target.host, body);
    return robotsDecision(body, target, "FireTrace", gapMs);
  } catch {
    cache.set(target.host, null);
    return robotsDecision("", target, "FireTrace", gapMs);
  }
}


async function tableExists(db: D1Database, name: string): Promise<boolean> {
  const table = await db.prepare("SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = ?1").bind(name).all<{ ok: number }>();
  return (table.results ?? []).length > 0;
}

async function loadClusters(db: D1Database, since: string): Promise<MatchCluster[]> {
  const columns = await db.prepare("PRAGMA table_info(detections)").all<{ name: string }>();
  const names = new Set((columns.results ?? []).map((column) => column.name));
  // Distance is ranked in the review queue. Do not discard press evidence here.
  const landcover = names.has("landcover_class") ? "AND d.landcover_class IN (10, 95)" : "";
  const reason = names.has("filter_reason")
    ? "AND (d.filter_reason IS NULL OR d.filter_reason = '' OR d.filter_reason = 'urban_unit')"
    : "";
  const commune = names.has("commune_vi") ? "d.commune_vi" : "''";
  const district = names.has("district_vi") ? "d.district_vi" : "''";
  // SQLite preserves CROSS JOIN order. Start at the recent event range, then
  // look up members by primary key instead of scanning historical land cover.
  const response = await db
    .prepare(
      `SELECT e.id AS event_id, e.province AS province_code, e.start AS start, e.end AS end,
              e.centroid_lat AS lat, e.centroid_lon AS lon,
              COALESCE(NULLIF(${district}, ''), det.district, '') AS district,
              COALESCE(${commune}, '') AS commune,
              ed.detection_id AS detection_id, d.acq_datetime_utc AS acq
       FROM fire_events e
       CROSS JOIN event_detections ed ON ed.event_id = e.id
       CROSS JOIN detections d ON d.id = ed.detection_id
       LEFT JOIN event_detail det ON det.event_id = e.id
       WHERE e.end >= ?1 AND e.province IS NOT NULL ${reason} ${landcover}`,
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
      commune: string;
      detection_id: string;
      acq: string;
    }>();
  const grouped = new Map<string, MatchCluster>();
  for (const row of response.results ?? []) {
    const current = grouped.get(row.event_id);
    const member = { id: String(row.detection_id), time: String(row.acq) };
    const district = row.district ? String(row.district) : row.commune ? String(row.commune) : null;
    if (current) {
      current.members = [...current.members, member];
      if (!current.district && district) current.district = district;
      continue;
    }
    grouped.set(row.event_id, {
      eventId: String(row.event_id),
      provinceCode: String(row.province_code),
      district,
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

async function incidentId(url: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(url));
  const hex = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return `gti_${hex.slice(0, 32)}`;
}

/** Keyword articles often name the xã only in the page summary, not the RSS title. */
async function readArticleHtml(
  fetchImpl: typeof fetch,
  url: string,
  robots: Map<string, string | null>,
  gapMs: number,
  polite: boolean,
): Promise<string> {
  let target: URL;
  try {
    target = new URL(url);
  } catch {
    return "";
  }
  if (polite) {
    const decision = await robotsFor(fetchImpl, target, robots, gapMs);
    if (!decision.allow) return "";
    await waitTurn(target.host, target.hostname==="vov.vn"?Math.max(decision.delayMs,20000):decision.delayMs);
  }
  try {
    const response = await fetchImpl(url, { headers: NEWS_FETCH_HEADERS, redirect:"error" });
    if (!response.ok) return "";
    return (await response.text()).slice(0,1_500_000);
  } catch {
    return "";
  }
}
