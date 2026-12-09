import { ARCHIPELAGOS, PROVINCE_CATALOG } from "../admin/provinces.ts";
import { haversineKm } from "../cluster/geo.ts";
import { NEWS_DATE_WINDOW_DAYS, NEWS_MATCH_THRESHOLD, NEWS_PLACE_RADIUS_KM } from "../config.ts";

/** Title or description must mention a forest or hillside fire. */
export const FIRE_KEYWORD = /cháy rừng|cháy đồi|cháy thực bì|cháy thảm thực vật|cháy vườn quốc gia|forest fire/i;

/**
 * Opening of a summary. A related-link tail after this can name a different xã.
 * Nhân Dân appends other headlines to the RSS description with no sentence break.
 */
export const ARTICLE_LEDE_CHARS = 240;

/** Lowercase, strip accents, and turn đ into d. */
export function fold(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "d")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function articleLede(description: string): string {
  return description.replace(/\s+/g, " ").trim().slice(0, ARTICLE_LEDE_CHARS);
}

export function hasFireKeyword(text: string): boolean {
  if (FIRE_KEYWORD.test(text)) return true;
  // Unaccented copy only. Folding "chảy đổi" and "chạy đôi" also yields "chay doi".
  for (const phrase of ["chay rung", "chay doi", "chay thuc bi", "chay tham thuc vat", "chay vuon quoc gia", "forest fire"]) {
    if (mentionsAscii(text, phrase)) return true;
  }
  const folded = fold(text);
  // "Cháy 400 ha rừng" and "rừng ... bốc cháy" name the same event without the exact phrase.
  return /chay(?:\s+\S+){0,8}\s+rung|rung(?:\s+\S+){0,8}\s+(?:boc\s+)?chay|lua thieu(?:\s+\S+){0,8}\s+rung|rung(?:\s+\S+){0,8}\s+lua thieu/.test(folded);
}

/**
 * A forecast is not an incident. "nguy cơ cháy rừng" and "cảnh báo cháy rừng"
 * stay in the keyword list so the article is counted, but they do not confirm a fire.
 * Commas are allowed, so "nguy cơ nắng nóng, hạn hán, cháy rừng" is the same forecast.
 */
const WARNING_FIRE =
  /(?:nguy\s+cơ|cảnh\s+báo|phòng\s*,?\s*chống|ngăn\s+ngừa)(?:[\s,;:]+[\p{L}\p{N}]+){0,14}[\s,;:]+cháy(?:[\s,;:]+(?:rừng|đồi|thảm|thực|bì|vườn|quốc|gia)){0,4}/giu;
const WARNING_FIRE_ASCII =
  /(?:nguy\s+co|canh\s+bao|phong\s*,?\s*chong|ngan\s+ngua)(?:[\s,;:]+[a-z0-9]+){0,14}[\s,;:]+chay(?:[\s,;:]+(?:rung|doi|tham|thuc|bi|vuon|quoc|gia)){0,4}/gi;

export function hasIncidentWording(text: string): boolean {
  const stripped = text.replace(WARNING_FIRE, " ").replace(WARNING_FIRE_ASCII, " ");
  return hasFireKeyword(stripped);
}

/** The commune, town, or other matched place, not only the province, is in the headline. */
export function placeInHeadline(title: string, tokens: readonly string[]): boolean {
  if (tokens.length === 0) return false;
  const padded = ` ${fold(title)} `;
  return tokens.some((token) => token.length >= 3 && padded.includes(` ${token} `));
}

/**
 * A keyword article can be stored when it reports a fire, or when the headline
 * names the place. A forecast that only mentions the place in the body cannot.
 */
/** Do not let RSS related-story text turn a flood headline into a fire report. */
function unrelatedDisasterHeadline(title: string): boolean {
  return !hasFireKeyword(title) && /\b(mua lon|mua lu|lu quet|ngap lut|sat lo|bao lu)\b/.test(fold(title));
}

export function isReportableFire(article: NewsArticle, places: readonly GazetteerPlace[] = []): boolean {
  const text = `${article.title} ${articleLede(article.description)}`;
  if (unrelatedDisasterHeadline(article.title) || !hasFireKeyword(text)) return false;
  if (hasIncidentWording(text)) return true;
  const province = findProvince(text);
  if (!province) return false;
  const tokens = [...new Set([...placeTokens(text, province.code), ...placesAfter(fold(text), places)])];
  return placeInHeadline(article.title, tokens);
}

const DATE_SCORE = [1, 0.85, 0.7, 0.55] as const;
const DAY_MS = 86_400_000;

export interface NewsArticle {
  url: string;
  title: string;
  source: string;
  publishedAt: string;
  description: string;
}

export interface GazetteerPlace {
  name: string;
  lat: number;
  lon: number;
}

export interface MatchCluster {
  eventId: string;
  provinceCode: string;
  district: string | null;
  lat: number;
  lon: number;
  start: string;
  end: string;
  members: readonly { id: string; time: string }[];
}

export interface MatchDecision {
  accepted: boolean;
  score: number;
  eventId: string | null;
  detectionId: string | null;
  provinceCode: string | null;
  placeName: string | null;
  reasons: string[];
}

interface NameHit {
  code: string;
  folded: string;
  raw: string;
}

const NAMES: NameHit[] = [];
for (const entry of PROVINCE_CATALOG) {
  for (const label of [entry.name_vi, entry.full_name_vi, entry.name_en, entry.full_name_en, ...entry.old_provinces]) {
    pushName(entry.code, label);
  }
}
for (const entry of ARCHIPELAGOS) {
  pushName(entry.id, entry.name_vi);
  pushName(entry.id, entry.name_en);
}
NAMES.sort((a, b) => b.folded.length - a.folded.length);

function pushName(code: string, label: string): void {
  const folded = fold(label);
  if (folded.length < 3) return;
  if (NAMES.some((item) => item.code === code && item.folded === folded)) return;
  NAMES.push({ code, folded, raw: label });
}


/**
 * Match one article to at most one cluster.
 * Score = 0.4 province + 0.3 date + 0.3 place.
 * "diễn biến" is not Điện Biên, and "xã Quảng Ninh" is not tỉnh Quảng Ninh.
 * Province miss, or a date more than 3 days outside the cluster, rejects.
 * A named place scores 1 when an OpenStreetMap town or commune of that name
 * is within 25 km of the cluster. The commune pattern is "xã X", "phường X",
 * "thị trấn X", "X commune", or "ở" / "tại" followed by a known multi-word place.
 * "huyện A và B" keeps both names. event_detail.district is usually empty, so
 * the coordinate is the closeness test. A named place farther away scores 0.
 * Province-only copy has no place to measure, so place stays 0. One cluster
 * in a merged province is not enough: Lâm Đồng's only cluster in a window
 * can sit more than 100 km from the named town. 0.4 + 0.3 + 0 is 0.70.
 * A warning still has to clear 0.75, and it links only when the copy reports
 * an incident or the headline names the place. "Nguy cơ cháy rừng tại Điện Biên Phủ"
 * under a WMO headline does not.
 */
export function matchArticle(
  article: NewsArticle,
  clusters: readonly MatchCluster[],
  places: readonly GazetteerPlace[] = [],
): MatchDecision {
  const text = `${article.title} ${articleLede(article.description)}`;
  if (unrelatedDisasterHeadline(article.title) || !hasFireKeyword(text)) {
    return reject("no fire keyword");
  }
  const province = findProvince(text);
  if (!province) return reject("no province in the article");
  const published = Date.parse(article.publishedAt);
  if (!Number.isFinite(published)) return reject("article has no date", province.code);
  const tokens = [...new Set([...placeTokens(text, province.code), ...placesAfter(fold(text), places)])];
  const placeName = tokens.length ? tokens.join(", ") : province.raw;
  const reportable = hasIncidentWording(text) || placeInHeadline(article.title, tokens);
  const inProvince = clusters.filter((cluster) => cluster.provinceCode === province.code);
  const dated = inProvince.flatMap((cluster) => {
    const days = daysApart(published, cluster.start, cluster.end);
    if (days == null || days > NEWS_DATE_WINDOW_DAYS) return [];
    return [{ cluster, days, dateScore: DATE_SCORE[Math.min(3, Math.floor(days))]! }];
  });
  if (dated.length === 0) {
    return reject(`no ${province.raw} cluster within ${NEWS_DATE_WINDOW_DAYS} days`, province.code, placeName);
  }
  const towns = locateTowns(tokens, places);
  let best: MatchDecision | null = null;
  for (const item of dated) {
    const districtHit = tokens.length > 0 && placesMatch(tokens, item.cluster.district);
    const nearest = nearestTownKm(towns, item.cluster);
    let placeScore = 0;
    const reasons = [
      `province ${province.raw} (${province.code})`,
      `date ${item.days.toFixed(1)} days from the cluster (${item.dateScore})`,
    ];
    if (tokens.length === 0) {
      placeScore = 0;
      reasons.push(`province only, no named place (${dated.length} clusters in the window)`);
    } else if (nearest && nearest.km <= NEWS_PLACE_RADIUS_KM) {
      placeScore = 1;
      reasons.push(`${nearest.name} is ${nearest.km.toFixed(1)} km from the cluster`);
    } else if (nearest) {
      reasons.push(`${nearest.name} is ${nearest.km.toFixed(1)} km from the cluster, past ${NEWS_PLACE_RADIUS_KM} km`);
    } else if (districtHit) {
      placeScore = 1;
      reasons.push(`place matches district ${item.cluster.district}`);
    } else {
      reasons.push(
        item.cluster.district
          ? `place ${tokens.join(", ")} does not match district ${item.cluster.district}`
          : `place ${tokens.join(", ")} but the cluster has no district`,
      );
    }
    const score = round3(0.4 + 0.3 * item.dateScore + 0.3 * placeScore);
    const detectionId = closestMember(item.cluster, published);
    if (!detectionId) reasons.push("cluster has no detection");
    let accepted = score >= NEWS_MATCH_THRESHOLD && detectionId != null;
    if (accepted && !reportable) {
      accepted = false;
      reasons.push("warning article: no incident wording and the place is not in the headline");
    } else {
      reasons.push(accepted ? `score ${score} passes ${NEWS_MATCH_THRESHOLD}` : `score ${score} is under ${NEWS_MATCH_THRESHOLD}`);
    }
    const decision: MatchDecision = {
      accepted,
      score,
      eventId: item.cluster.eventId,
      detectionId,
      provinceCode: province.code,
      placeName,
      reasons,
    };
    if (!best || decision.score > best.score) best = decision;
  }
  return best ?? reject("no cluster", province.code, placeName);
}

export function matchArticles(
  articles: readonly NewsArticle[],
  clusters: readonly MatchCluster[],
  places: readonly GazetteerPlace[] = [],
): MatchDecision[] {
  return articles.map((article) => matchArticle(article, clusters, places));
}

const PLACE_INDEX = new WeakMap<readonly GazetteerPlace[], Map<string, GazetteerPlace[]>>();

function placesByName(places: readonly GazetteerPlace[]): Map<string, GazetteerPlace[]> {
  const cached = PLACE_INDEX.get(places);
  if (cached) return cached;
  const index = new Map<string, GazetteerPlace[]>();
  for (const place of places) {
    const folded = fold(place.name);
    if (folded.length < 3) continue;
    const list = index.get(folded);
    if (list) list.push(place);
    else index.set(folded, [place]);
  }
  PLACE_INDEX.set(places, index);
  return index;
}

/**
 * "ở Phú Quốc" and "tại Yên Sơn" name a place without xã or huyện.
 * Only a known multi-word place immediately after the preposition counts,
 * so "ở rốn ngập Hòa Châu" does not become Hòa Châu.
 */
function placesAfter(foldedText: string, places: readonly GazetteerPlace[]): string[] {
  const index = placesByName(places);
  const names = [...index.keys()].filter((name) => name.includes(" ")).sort((a, b) => b.length - a.length);
  const found: string[] = [];
  for (const match of foldedText.matchAll(/(?:^|\s)(?:o|tai)\s+([a-z0-9 ]{3,48})/g)) {
    const tail = match[1] ?? "";
    const hit = names.find((name) => tail === name || tail.startsWith(`${name} `));
    if (hit && !found.includes(hit)) found.push(hit);
  }
  return found;
}

function locateTowns(tokens: readonly string[], places: readonly GazetteerPlace[]): { name: string; lat: number; lon: number; folded: string }[] {
  const index = placesByName(places);
  const hits: { name: string; lat: number; lon: number; folded: string }[] = [];
  for (const token of tokens) {
    const exact = index.get(token) ?? [];
    for (const place of exact) hits.push({ name: place.name, lat: place.lat, lon: place.lon, folded: token });
    if (exact.length > 0) continue;
    for (const [folded, list] of index) {
      if (!token.startsWith(`${folded} `)) continue;
      for (const place of list) hits.push({ name: place.name, lat: place.lat, lon: place.lon, folded });
    }
  }
  const longest = hits.reduce((max, hit) => Math.max(max, hit.folded.length), 0);
  return hits.filter((hit) => hit.folded.length === longest);
}

function nearestTownKm(
  towns: readonly { name: string; lat: number; lon: number }[],
  cluster: MatchCluster,
): { name: string; km: number } | null {
  let best: { name: string; km: number } | null = null;
  for (const town of towns) {
    const km = haversineKm(cluster.lat, cluster.lon, town.lat, town.lon);
    if (!best || km < best.km) best = { name: town.name, km };
  }
  return best;
}

function reject(reason: string, provinceCode: string | null = null, placeName: string | null = null): MatchDecision {
  return {
    accepted: false,
    score: 0,
    eventId: null,
    detectionId: null,
    provinceCode,
    placeName,
    reasons: [reason],
  };
}

export interface ArticleAdmin {
  provinceCode: string | null;
  provinceName: string | null;
  commune: string | null;
  district: string | null;
}

/** xã/phường/đặc khu and huyện/thị xã/thị trấn/thành phố, plus the July 2025 province. */
export function articleAdmin(text: string): ArticleAdmin {
  const province = findProvince(text);
  return {
    provinceCode: province?.code ?? null,
    provinceName: province?.raw ?? null,
    commune: adminPhrase(text, /đặc khu|xã|phường/iu),
    district: adminPhrase(text, /thị xã|thị trấn|thành phố|huyện/iu),
  };
}

function adminPhrase(text: string, prefix: RegExp): string | null {
  const match = new RegExp(`(${prefix.source})\\s+([\\p{L}][\\p{L}'’\\.\\-\\s]{1,48})`, "iu").exec(text);
  if (!match) return null;
  const words = (match[2] ?? "").split(/\s+/).filter(Boolean);
  const kept: string[] = [];
  for (const word of words) {
    const folded = fold(word);
    if (folded === "va") break;
    if (STOP.has(folded) && !(folded === "o" && kept.length === 0)) break;
    if (kept.length === 4) break;
    kept.push(word);
  }
  if (kept.length === 0) return null;
  return `${match[1]} ${kept.join(" ")}`;
}

function findProvince(text: string): { code: string; raw: string } | null {
  let best: NameHit | null = null;
  for (const name of NAMES) {
    if (best && name.folded.length < best.folded.length) break;
    if (!mentionsName(text, name.raw, name.folded)) continue;
    if (!best || name.folded.length > best.folded.length) best = name;
  }
  return best ? { code: best.code, raw: best.raw } : null;
}

/** A xã, phường, or huyện of this name is not the province. */
const UNIT_BEFORE = /(?:đặc\s+khu|thị\s+xã|thị\s+trấn|phường|huyện|xã)\s*$/iu;
const UNIT_BEFORE_ASCII = /(?:dac\s+khu|thi\s+xa|thi\s+tran|phuong|huyen|xa)\s*$/i;

function mentionsName(text: string, label: string, folded: string): boolean {
  return mentionsPattern(text, escapeReg(label), "giu", UNIT_BEFORE) || mentionsAscii(text, folded);
}

function mentionsAscii(text: string, folded: string): boolean {
  const parts = folded.split(" ").filter(Boolean).map(escapeReg);
  if (parts.length === 0) return false;
  return mentionsPattern(text, parts.join("[^A-Za-z0-9]+"), "gi", UNIT_BEFORE_ASCII);
}

function mentionsPattern(text: string, body: string, flags: string, unitBefore: RegExp): boolean {
  const re = new RegExp(`(^|[^\\p{L}\\p{N}])(?:${body})(?=[^\\p{L}\\p{N}]|$)`, flags.includes("u") ? flags : `${flags}u`);
  for (const match of text.matchAll(re)) {
    const boundary = match[1] ?? "";
    const start = (match.index ?? 0) + boundary.length;
    const before = text.slice(Math.max(0, start - 24), start);
    if (unitBefore.test(before)) continue;
    return true;
  }
  return false;
}

function escapeReg(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const PLACE_RE = /(?:huyện|thị xã|thành phố|thị trấn|đặc khu|xã|phường)\s+([\p{L}][\p{L}'’.\s]{0,48})/giu;
const STOP = new Set([
  "da", "bi", "khi", "vao", "luc", "hom", "ngay", "trong", "va", "o", "tai", "gay", "lam", "khien", "sau", "tren",
  "at", "in", "of", "the", "near", "from", "and", "commune",
]);

function placeTokens(text: string, provinceCode: string): string[] {
  const provinceNames = new Set(NAMES.filter((item) => item.code === provinceCode).map((item) => item.folded));
  const tokens: string[] = [];
  const push = (raw: string) => {
    const words = fold(raw).split(" ").filter(Boolean);
    let kept: string[] = [];
    const flush = () => {
      const token = kept.join(" ");
      kept = [];
      if (token.length < 3 || provinceNames.has(token) || tokens.includes(token)) return;
      tokens.push(token);
    };
    for (const word of words) {
      // "huyện Thanh Chương và Nam Đàn" names two places.
      if (word === "va") {
        flush();
        continue;
      }
      if (kept.length === 4) break;
      // "ở" folds to "o", which is also the first letter of Ô Loan. Keep a leading Ô.
      if (STOP.has(word) && !(word === "o" && kept.length === 0)) break;
      kept.push(word);
    }
    flush();
  };
  for (const match of text.matchAll(PLACE_RE)) push(match[1] ?? "");
  const words = fold(text).split(" ").filter(Boolean);
  for (let index = 0; index < words.length; index += 1) {
    const word = words[index] ?? "";
    let skip = 0;
    if (word === "xa" || word === "phuong") skip = 1;
    else if (word === "thi" && words[index + 1] === "tran") skip = 2;
    if (skip > 0) push(words.slice(index + skip, index + skip + 4).join(" "));
    if (word !== "commune" || index === 0) continue;
    const kept: string[] = [];
    for (let back = index - 1; back >= 0 && kept.length < 4; back -= 1) {
      const previous = words[back] ?? "";
      if (STOP.has(previous)) break;
      kept.unshift(previous);
    }
    if (kept.length) push(kept.join(" "));
  }
  return tokens;
}

function placesMatch(tokens: readonly string[], district: string | null): boolean {
  if (!district) return false;
  const folded = fold(district).replace(/^(huyen|thi xa|thanh pho|thi tran|xa|phuong) /, "");
  if (!folded) return false;
  return tokens.some((token) => token.length >= 3 && (folded.includes(token) || token.includes(folded)));
}

function daysApart(published: number, start: string, end: string): number | null {
  const a = Date.parse(start);
  const b = Date.parse(end);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  const begin = Math.min(a, b);
  const finish = Math.max(a, b);
  if (published >= begin && published <= finish) return 0;
  const delta = published < begin ? begin - published : published - finish;
  return delta / DAY_MS;
}

function closestMember(cluster: MatchCluster, published: number): string | null {
  let best: { id: string; delta: number } | null = null;
  for (const member of cluster.members) {
    const time = Date.parse(member.time);
    if (!Number.isFinite(time) || !member.id) continue;
    const delta = Math.abs(time - published);
    if (!best || delta < best.delta) best = { id: member.id, delta };
  }
  return best?.id ?? null;
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}
