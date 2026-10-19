import type { FireRead } from "../store/read.ts";

const LOOKBACK_MS = 48 * 3_600_000;

/**
 * Points for the spread cron. This is the same public detection read the map
 * uses (`queryFires`): WorldCover tree cover (10) and mangrove (95), outside
 * the urban buffer, and only a cluster a news article has confirmed.
 */
export async function recentFirePoints(read: FireRead, now: Date, limit = 400): Promise<{ lat: number; lon: number }[]> {
  const end = new Date(now.getTime() + 1000);
  const start = new Date(end.getTime() - LOOKBACK_MS);
  const fires = await read.queryFires({
    start: start.toISOString(),
    end: end.toISOString(),
    bbox: null,
    limit,
  });
  return fires
    .filter((fire) => Number.isFinite(fire.lat) && Number.isFinite(fire.lon))
    .map((fire) => ({ lat: fire.lat, lon: fire.lon }));
}
