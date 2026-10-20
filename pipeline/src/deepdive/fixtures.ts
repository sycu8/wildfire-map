import type { VerifiedFire, VerifiedFirePoint, VerifiedFireSource } from "./types.ts";

/**
 * Demo verified fires. Point times are hours before `now`, so the demo stays active.
 * The places are real forest (WorldCover class 10) with real relief, but the fires,
 * points, and articles are made up and the page labels them as demo data.
 */
type FixturePoint = { hoursAgo: number; dLatKm: number; dLonKm: number; frp: number; satellite: string; confidence: string };

type Fixture = {
  id: string;
  province_code: string;
  lat: number;
  lon: number;
  points: FixturePoint[];
  articles: { title: string; source: string; hoursAgo: number }[];
};

const KM_PER_DEG_LAT = 110.574;

function trail(count: number, firstHoursAgo: number, lastHoursAgo: number, heading: number, lengthKm: number, frpPeak: number): FixturePoint[] {
  const points: FixturePoint[] = [];
  const rad = (heading * Math.PI) / 180;
  for (let i = 0; i < count; i += 1) {
    const t = count === 1 ? 1 : i / (count - 1);
    // A fixed wobble keeps the cluster from being a straight line without a random source.
    const side = Math.sin(i * 2.399) * 0.35 * (0.3 + t);
    const along = lengthKm * t;
    points.push({
      hoursAgo: Math.round((firstHoursAgo + (lastHoursAgo - firstHoursAgo) * t) * 10) / 10,
      dLatKm: along * Math.cos(rad) - side * Math.sin(rad),
      dLonKm: along * Math.sin(rad) + side * Math.cos(rad),
      frp: Math.round((frpPeak * (0.35 + 0.65 * Math.sin(Math.PI * Math.min(1, t * 1.2))) + (i % 3) * 1.7) * 10) / 10,
      satellite: i % 3 === 0 ? "N20" : i % 3 === 1 ? "N" : "Terra",
      confidence: i % 4 === 0 ? "h" : "n",
    });
  }
  return points;
}

const FIXTURES: readonly Fixture[] = [
  {
    id: "demo-nghe-an",
    province_code: "40",
    lat: 19.08,
    lon: 104.7,
    points: trail(18, 38, 2.5, 52, 2.6, 34),
    articles: [
      { title: "Cháy rừng ở huyện miền núi Nghệ An (bài minh hoạ)", source: "Dữ liệu demo", hoursAgo: 20 },
      { title: "Lực lượng kiểm lâm khoanh vùng đám cháy (bài minh hoạ)", source: "Dữ liệu demo", hoursAgo: 6 },
    ],
  },
  {
    id: "demo-lao-cai",
    province_code: "15",
    lat: 22.33,
    lon: 103.8,
    points: trail(9, 70, 31, 20, 1.4, 22),
    articles: [{ title: "Cháy rừng trên dãy Hoàng Liên (bài minh hoạ)", source: "Dữ liệu demo", hoursAgo: 40 }],
  },
];

export const DEMO_VERIFIED_FIRE_IDS = FIXTURES.map((fixture) => fixture.id);

function kmPerDegLon(lat: number): number {
  return Math.max(1, 111.32 * Math.cos((lat * Math.PI) / 180));
}

function iso(now: Date, hoursAgo: number): string {
  return new Date(now.getTime() - hoursAgo * 3_600_000).toISOString().replace(/\.\d{3}Z$/, "Z");
}

export function fixtureFire(id: string, now: Date): VerifiedFire | null {
  const fixture = FIXTURES.find((item) => item.id === id);
  if (!fixture) return null;
  const points: VerifiedFirePoint[] = fixture.points.map((point, index) => ({
    lat: Math.round((fixture.lat + point.dLatKm / KM_PER_DEG_LAT) * 1e4) / 1e4,
    lon: Math.round((fixture.lon + point.dLonKm / kmPerDegLon(fixture.lat)) * 1e4) / 1e4,
    time_utc: iso(now, point.hoursAgo),
    frp: point.frp,
    confidence: point.confidence,
    satellite: point.satellite,
    detection_id: `${fixture.id}-${index + 1}`,
  }));
  return {
    id: fixture.id,
    province_code: fixture.province_code,
    points,
    articles: fixture.articles.map((article, index) => ({
      url: `https://example.org/firetrace-demo/${fixture.id}/${index + 1}`,
      title: article.title,
      source: article.source,
      published_at: iso(now, article.hoursAgo),
    })),
    verified_at: iso(now, Math.min(...fixture.articles.map((article) => article.hoursAgo))),
    demo: true,
  };
}

/** Serves the fixtures. Only wired when `VERIFIED_FIRES_DEMO` is "true" (wrangler dev, e2e). */
export function fixtureSource(clock: () => Date = () => new Date()): VerifiedFireSource {
  return {
    async get(id) {
      return fixtureFire(id, clock());
    },
    async idForDetection(detectionId) {
      const match = /^(demo-[a-z-]+)-\d+$/.exec(detectionId);
      return match && DEMO_VERIFIED_FIRE_IDS.includes(match[1]) ? match[1] : null;
    },
  };
}
