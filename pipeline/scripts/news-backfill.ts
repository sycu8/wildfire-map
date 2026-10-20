/**
 * Local 30-day forest-fire news backfill. Fetches the Worker feed list and
 * matches articles in memory. It does not write D1 and it does not deploy.
 *
 *   npx tsx scripts/news-backfill.ts --clusters /tmp/news-clusters-30d.json --out data/news-crawl/backfill-30d.json
 *
 * Clusters are a read-only export: event_id, province_code, start, end, lat, lon,
 * district, detection_id, acq. Omit the file to count articles with no satellite side.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { NEWS_FEEDS, type NewsSource } from "../src/news/feeds.ts";
import { fetchArticles } from "../src/jobs/news.ts";
import { COMMUNES } from "../src/news/communes.ts";
import { GAZETTEER } from "../src/news/gazetteer.ts";
import { articleAdmin, hasFireKeyword, matchArticle, type MatchCluster, type NewsArticle } from "../src/news/match.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const WINDOW_START = "2026-09-20T00:00:00.000Z";
const WINDOW_END = "2026-10-21T00:00:00.000Z";
const PLACES = [...GAZETTEER, ...COMMUNES];

interface ClusterRow {
  event_id: string;
  province_code: string;
  start: string;
  end: string;
  lat: number;
  lon: number;
  district: string | null;
  detection_id: string;
  acq: string;
}

interface GroundTruthFire {
  id: string;
  fire_date: string;
  commune: string;
  district: string;
  province: string;
  province_code: string;
  lat: number | null;
  lon: number | null;
  sources: { outlet: string; url: string; title: string }[];
}

interface CountsFile {
  windows_inclusive_start_exclusive_end: Record<string, { before: number; after: number; dropped: number; news_kept: number }>;
  recall_ground_truth_v1: { fires: number; before: number; after: number; day_window: number };
}

function arg(name: string): string | null {
  const index = process.argv.indexOf(name);
  if (index < 0) return null;
  return process.argv[index + 1] ?? null;
}

function inWindow(iso: string): boolean {
  const time = Date.parse(iso);
  return Number.isFinite(time) && time >= Date.parse(WINDOW_START) && time < Date.parse(WINDOW_END);
}

function loadClusters(path: string | null): MatchCluster[] {
  if (!path) return [];
  const rows = JSON.parse(readFileSync(path, "utf8")) as ClusterRow[];
  return rows.map((row) => ({
    eventId: String(row.event_id),
    provinceCode: String(row.province_code),
    district: row.district ? String(row.district) : null,
    lat: Number(row.lat),
    lon: Number(row.lon),
    start: String(row.start),
    end: String(row.end),
    members: [{ id: String(row.detection_id), time: String(row.acq || row.start) }],
  }));
}

function placeLine(fire: GroundTruthFire): string {
  const commune = fire.commune.split(",")[0]?.trim() ?? "";
  const district = fire.district.trim();
  const districtPhrase = /^(huyện|thị xã|thị trấn|thành phố)\b/iu.test(district) ? district : `huyện ${district}`;
  return `Cháy rừng tại xã ${commune}, ${districtPhrase}, tỉnh ${fire.province}.`;
}

function groundTruthMatcher(): { fires: number; accepted: number; rows: { id: string; accepted: boolean; score: number; reason: string }[] } {
  const file = JSON.parse(readFileSync(join(root, "data/ground-truth/fires-v1.json"), "utf8")) as { fires: GroundTruthFire[] };
  const rows = file.fires.map((fire) => {
    const source = fire.sources.find((item) => item.url.startsWith("http://") || item.url.startsWith("https://"));
    const text = `${source?.title ?? ""} ${placeLine(fire)}`;
    const admin = articleAdmin(text);
    const article: NewsArticle = {
      url: source?.url ?? `https://example.invalid/${fire.id}`,
      title: source?.title ?? fire.id,
      source: source?.outlet ?? "ground-truth",
      publishedAt: `${fire.fire_date}T12:00:00.000Z`,
      description: placeLine(fire),
    };
    if (!admin.provinceCode || fire.lat == null || fire.lon == null) {
      return { id: fire.id, accepted: false, score: 0, reason: "no province or coordinate" };
    }
    const cluster: MatchCluster = {
      eventId: fire.id,
      provinceCode: admin.provinceCode,
      district: fire.district,
      lat: fire.lat,
      lon: fire.lon,
      start: `${fire.fire_date}T00:00:00.000Z`,
      end: `${fire.fire_date}T23:59:59.000Z`,
      members: [{ id: `${fire.id}-det`, time: `${fire.fire_date}T12:00:00.000Z` }],
    };
    const decision = matchArticle(article, [cluster], PLACES);
    return {
      id: fire.id,
      accepted: decision.accepted,
      score: decision.score,
      reason: decision.reasons[decision.reasons.length - 1] ?? decision.reasons[0] ?? "",
    };
  });
  return { fires: rows.length, accepted: rows.filter((row) => row.accepted).length, rows };
}

async function main(): Promise<void> {
  const clusters = loadClusters(arg("--clusters"));
  const outPath = join(root, arg("--out") ?? "data/news-crawl/backfill-30d.json");
  const fetched: { url: string; status: number }[] = [];
  const crawl = await fetchArticles(
    async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      const response = await fetch(input, { ...init, signal: AbortSignal.timeout(25_000) });
      fetched.push({ url, status: response.status });
      return response;
    },
    NEWS_FEEDS,
    1500,
    true,
  );
  const byUrl = new Map(fetched.map((item) => [item.url, item.status]));
  const sources = NEWS_FEEDS.map((source: NewsSource) => ({
    source: source.source,
    kind: source.kind,
    url: source.url,
    http_status: byUrl.get(source.url) ?? null,
  }));
  const articlesBySource: Record<string, number> = {};
  for (const article of crawl.articles) articlesBySource[article.source] = (articlesBySource[article.source] ?? 0) + 1;
  const inWindowArticles = crawl.articles.filter((article) => inWindow(article.publishedAt));
  const keyword = inWindowArticles.filter((article) => hasFireKeyword(`${article.title} ${article.description}`));
  const matches: {
    url: string;
    title: string;
    source: string;
    published_at: string;
    score: number;
    event_id: string | null;
    place: string | null;
  }[] = [];
  const incidents: {
    url: string;
    title: string;
    source: string;
    published_at: string;
    province_code: string | null;
    commune: string | null;
    district: string | null;
  }[] = [];
  const unmatched: {
    url: string;
    title: string;
    source: string;
    published_at: string;
    score: number;
    reason: string;
  }[] = [];
  const seen = new Set<string>();
  let deduped = crawl.deduped;
  for (const article of keyword) {
    if (seen.has(article.url)) {
      deduped += 1;
      continue;
    }
    seen.add(article.url);
    if (!article.url.startsWith("http://") && !article.url.startsWith("https://")) continue;
    const decision = matchArticle(article, clusters, PLACES);
    if (decision.accepted && decision.score >= 0.75) {
      matches.push({
        url: article.url,
        title: article.title,
        source: article.source,
        published_at: article.publishedAt,
        score: decision.score,
        event_id: decision.eventId,
        place: decision.placeName,
      });
      continue;
    }
    const admin = articleAdmin(`${article.title} ${article.description.slice(0, 240)}`);
    if (!admin.provinceCode || (!admin.commune && !admin.district)) {
      unmatched.push({
        url: article.url,
        title: article.title,
        source: article.source,
        published_at: article.publishedAt,
        score: decision.score,
        reason: decision.reasons[decision.reasons.length - 1] ?? decision.reasons[0] ?? "",
      });
      continue;
    }
    incidents.push({
      url: article.url,
      title: article.title,
      source: article.source,
      published_at: article.publishedAt,
      province_code: admin.provinceCode,
      commune: admin.commune,
      district: admin.district,
    });
  }
  const counts = JSON.parse(readFileSync(join(root, "sql/admin-forest/counts.json"), "utf8")) as CountsFile;
  const matcher = groundTruthMatcher();
  const report = {
    as_of: "2026-10-20",
    window: { start: WINDOW_START, end_exclusive: WINDOW_END },
    wrote_remote_d1: false,
    sources,
    articles_by_source: articlesBySource,
    excluded: [
      "kiemlam.org.vn",
      "kiemlam.gov.vn",
      "lamnghiep.gov.vn",
      "forest.gov.vn",
      "tongcuclamnghiep.gov.vn",
      "mae.gov.vn",
      "mard.gov.vn",
      "nongnghiep.vn",
      "nongnghiepmoitruong.vn",
    ],
    crawl: {
      fetched: crawl.articles.length,
      in_window: inWindowArticles.length,
      keyword: keyword.length,
      matched: matches.length,
      incidents: incidents.length,
      blocked: crawl.blocked,
      failed: crawl.failed,
      deduped,
      clusters: clusters.length,
    },
    matches,
    incidents: incidents.slice(0, 80),
    incidents_truncated: Math.max(0, incidents.length - 80),
    keyword_unmatched: unmatched.slice(0, 40),
    public_forest_counts: counts.windows_inclusive_start_exclusive_end,
    recall_ground_truth_v1: counts.recall_ground_truth_v1,
    ground_truth_matcher: { fires: matcher.fires, accepted: matcher.accepted, rows: matcher.rows },
  };
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify({ out: outPath, crawl: report.crawl, matcher: { fires: matcher.fires, accepted: matcher.accepted } }));
}

await main();
