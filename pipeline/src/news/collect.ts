import type { ObjectStore } from "../store/types.ts";
import { NEWS_FETCH_HEADERS, NEWS_HOST_GAP_MS, waitTurn } from "./feeds.ts";
import { robotsDecision } from "./robots.ts";
import { descriptionFromHtml } from "./search.ts";
import {
  BULLETIN_KEY,
  articleEvidence,
  classify,
  listingLinks,
  storyDate,
  type Bulletin,
  type Story,
} from "./bulletin.ts";
import type { NewsArticle } from "./match.ts";

export const listings = [
  "https://nhandan.vn/tu-khoa/trongrung-tag60766.html",
  "https://nhandan.vn/tu-khoa/rung-tag79308.html",
  "https://nhandan.vn/tu-khoa/chayrung-tag1699.html",
  "https://vnexpress.net/tag/chay-rung-738583",
  "https://thanhnien.vn/chay-rung-tags529686.html",
  "https://nhandan.vn/bao-ve-rung-tag251.html",
  "https://www.vietnamplus.vn/bao-ve-rung-tag4373.vnp",
  "https://vnexpress.net/tag/bao-ve-rung-161913",
];
type Store = Pick<ObjectStore, "putJson"> & { readForUpdate(key: string): Promise<unknown> };
export async function collectBulletin(
  store: Store,
  rss: NewsArticle[],
  fetcher: typeof fetch,
  now: Date,
  limit = 5,
  pages = listings,
) {
  const previous = (await store.readForUpdate(BULLETIN_KEY)) as Bulletin | null;
  if (previous && !Array.isArray(previous.stories)) throw Error("Invalid bulletin snapshot");
  const time = now.getTime(),
    day = 86400000;
  const byUrl = new Map<string, Story>();
  const checked: Record<string, number> = {};
  for (const [link, stamp] of Object.entries(previous?.checked ?? {}))
    if (time - stamp < 7 * day) checked[link] = stamp;
  for (const s of previous?.stories ?? []) if (time - Date.parse(s.publishedAt) < 365 * day) byUrl.set(s.url, s);
  const add = (item: NewsArticle, body?: string) => {
    const story = classify(item, time);
    if (story && body) {
      const info = articleEvidence(body);
      Object.assign(story, info);
      story.score += info.facts ?? 0;
    }
    if (!story) return;
    const old = byUrl.get(story.url);
    if (!old || (!old.fingerprint && story.fingerprint) || old.score < story.score) byUrl.set(story.url, story);
  };
  for (const item of rss) add(item);
  const pending = [...byUrl.values()].filter(
    (s) => !s.fingerprint && !checked[s.url] && time - Date.parse(s.publishedAt) < 7 * day,
  );
  const hosts = [...new Set([...pages, ...pending.map((s) => s.url)].map((x) => new URL(x).origin))];
  let success = 0;
  await Promise.all(
    hosts.map(async (origin) => {
      const host = new URL(origin).host;
      let stopped = false;
      async function request(url: string, delay = NEWS_HOST_GAP_MS) {
        if (stopped) return null;
        await waitTurn(host, delay);
        try {
          const r = await fetcher(url, {
            headers: NEWS_FETCH_HEADERS,
            redirect: "error",
            signal: AbortSignal.timeout(10000),
          });
          if (r.status === 429 || r.status === 403) stopped = true;
          if (!r.ok) return r.status === 404 && url.endsWith("/robots.txt") ? "" : null;
          if (Number(r.headers.get("content-length")) > 3000000) return null;
          const body = await r.text();
          return body.length <= 3000000 ? body : null;
        } catch {
          return null;
        }
      }
      const robots = await request(origin + "/robots.txt");
      if (robots === null) return;
      const read = (url: string) => {
        if (new URL(url).origin !== origin) return null;
        const decision = robotsDecision(robots, new URL(url));
        return decision.allow ? request(url, decision.delayMs) : null;
      };
      for (const page of pages.filter((link) => new URL(link).origin === origin)) {
        const html = await read(page);
        if (!html) continue;
        const links = listingLinks(html, page);
        if (links.length) success++;
        let n = 0;
        for (const { url, title } of links) {
          if (byUrl.get(url)?.fingerprint || checked[url]) continue;
          if (stopped || n++ >= limit) break;
          const body = await read(url);
          if (!body) continue;
          checked[url] = time;
          const publishedAt = storyDate(body);
          if (publishedAt)
            add({ url, title, publishedAt, source: "", description: descriptionFromHtml(body) }, body);
        }
      }
      for (const item of pending.filter((s) => new URL(s.url).origin === origin && !checked[s.url]).slice(0, 2)) {
        const body = await read(item.url);
        if (!body) continue;
        checked[item.url] = time;
        add({ ...item, description: descriptionFromHtml(body) || item.description }, body);
      }
    }),
  );
  if (!success && !rss.length) throw Error("No feeds available");
  const stories = [...byUrl.values()].sort((a, b) => b.publishedAt.localeCompare(a.publishedAt)).slice(0, 600);
  if (!stories.length) return { success, count: 0 };
  const value: Bulletin = { updated: now.toISOString(), stories, checked };
  await store.putJson(BULLETIN_KEY, value);
  return { success, count: stories.length };
}
