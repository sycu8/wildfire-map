/**
 * Plain readings of satellite fields.
 *
 * Heat colours follow the map's existing steps, folded into three words:
 * under 8 is low, 8 up to 20 is medium, 20 and above is high.
 * Zero and a missing measurement stay hidden. They are not "low".
 *
 * Certainty words are only used when the code is a known VIIRS letter
 * (l / n / h) or a MODIS percent. Anything else stays a raw code.
 */

export type HeatLevel = "low" | "medium" | "high";
export type SureLevel = "low" | "fair" | "high";
export type Trend = "up" | "down" | "flat";
export type RelUnit =
  | "just"
  | "minute"
  | "minutes"
  | "hour"
  | "hours"
  | "day"
  | "days"
  | "week"
  | "weeks"
  | "year"
  | "years";

export type Lang = "vi" | "en";

type Pair = { vi: string; en: string };

export const HEAT_LEVELS: Record<HeatLevel, Pair & { color: string }> = {
  low: { vi: "Thấp", en: "Low", color: "#fec44f" },
  medium: { vi: "Vừa", en: "Medium", color: "#fe9929" },
  high: { vi: "Cao", en: "High", color: "#993404" },
};

export const SURE_LEVELS: Record<SureLevel, Pair> = {
  low: { vi: "Chưa chắc", en: "Not sure yet" },
  fair: { vi: "Khá chắc", en: "Fairly sure" },
  high: { vi: "Rất chắc", en: "Very sure" },
};

export const TREND_TEXT: Record<Trend, Pair> = {
  up: { vi: "Đang tăng", en: "Growing" },
  down: { vi: "Đang giảm", en: "Shrinking" },
  flat: { vi: "Ổn định", en: "Steady" },
};

export const RELATIVE: Record<RelUnit, Pair> = {
  just: { vi: "vừa xong", en: "just now" },
  minute: { vi: "{n} phút trước", en: "{n} minute ago" },
  minutes: { vi: "{n} phút trước", en: "{n} minutes ago" },
  hour: { vi: "{n} giờ trước", en: "{n} hour ago" },
  hours: { vi: "{n} giờ trước", en: "{n} hours ago" },
  day: { vi: "{n} ngày trước", en: "{n} day ago" },
  days: { vi: "{n} ngày trước", en: "{n} days ago" },
  week: { vi: "{n} tuần trước", en: "{n} week ago" },
  weeks: { vi: "{n} tuần trước", en: "{n} weeks ago" },
  year: { vi: "{n} năm trước", en: "{n} year ago" },
  years: { vi: "{n} năm trước", en: "{n} years ago" },
};

export const TECH = {
  summary: { vi: "Chi tiết kỹ thuật", en: "Technical details" },
  frp: { vi: "Cường độ (FRP)", en: "Intensity (FRP)" },
  confidence: { vi: "Mã độ tin cậy", en: "Confidence code" },
  sensor: { vi: "Vệ tinh và cảm biến", en: "Satellite and sensor" },
  coords: { vi: "Tọa độ", en: "Coordinates" },
  utc: { vi: "Giờ UTC", en: "UTC time" },
  local: { vi: "Giờ Việt Nam", en: "Vietnam time" },
} as const;

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export function heatLevel(frp: number | null | undefined): HeatLevel | null {
  if (frp == null || !Number.isFinite(frp) || frp <= 0) return null;
  if (frp >= 20) return "high";
  if (frp >= 8) return "medium";
  return "low";
}

/** Public map intensity colours; verification is encoded separately by the outline. */
export function publicHeatColor(frp: number | null | undefined): string {
  const level = heatLevel(frp);
  return level === "high" ? "#c22326" : level ? HEAT_LEVELS[level].color : "#8c8c8c";
}

/** A plain certainty, or null when the code is not a known scale. */
export function sureLevel(raw: string | null | undefined): SureLevel | null {
  if (raw == null) return null;
  const value = raw.trim().toLowerCase();
  if (!value) return null;
  if (value === "h" || value === "high") return "high";
  if (value === "n" || value === "nominal") return "fair";
  if (value === "l" || value === "low") return "low";
  const match = /^(\d+(?:\.\d+)?)\s*%?$/.exec(value);
  if (!match) return null;
  const score = Number(match[1]);
  if (!Number.isFinite(score) || score < 0 || score > 100) return null;
  if (score >= 80) return "high";
  if (score >= 30) return "fair";
  return "low";
}

/**
 * Compare the first half of the window with the second.
 * A later half with more hotspots is growing.
 * One point is not a trend.
 */
export function trendOf(times: Array<string | number>, fromMs: number, toMs: number): Trend | null {
  if (!Number.isFinite(fromMs) || !Number.isFinite(toMs) || !(toMs > fromMs)) return null;
  const mid = fromMs + (toMs - fromMs) / 2;
  let early = 0;
  let late = 0;
  for (const time of times) {
    const ms = typeof time === "number" ? time : Date.parse(time);
    if (!Number.isFinite(ms) || ms < fromMs || ms > toMs) continue;
    if (ms < mid) early += 1;
    else late += 1;
  }
  if (early + late < 2) return null;
  if (late > early) return "up";
  if (late < early) return "down";
  return "flat";
}

/** Trend across this set's own first and last time. Fewer than two points stays hidden. */
export function trendOfTimes(times: Array<string | number>): Trend | null {
  let from = Number.POSITIVE_INFINITY;
  let to = Number.NEGATIVE_INFINITY;
  let count = 0;
  for (const time of times) {
    const ms = typeof time === "number" ? time : Date.parse(time);
    if (!Number.isFinite(ms)) continue;
    count += 1;
    if (ms < from) from = ms;
    if (ms > to) to = ms;
  }
  if (count < 2) return null;
  return trendOf(times, from, to);
}

export function relativeParts(iso: string, now = Date.now()): { unit: RelUnit; n: number } | null {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  const delta = now - ms;
  if (delta < -MINUTE) return null;
  if (delta < MINUTE) return { unit: "just", n: 0 };
  const minutes = Math.max(1, Math.round(delta / MINUTE));
  if (minutes < 60) return { unit: minutes === 1 ? "minute" : "minutes", n: minutes };
  const hours = Math.max(1, Math.round(delta / HOUR));
  if (hours < 24) return { unit: hours === 1 ? "hour" : "hours", n: hours };
  const days = Math.max(1, Math.round(delta / DAY));
  if (days < 7) return { unit: days === 1 ? "day" : "days", n: days };
  if (days < 365) {
    const weeks = Math.max(1, Math.floor(days / 7));
    return { unit: weeks === 1 ? "week" : "weeks", n: weeks };
  }
  const years = Math.max(1, Math.floor(days / 365));
  return { unit: years === 1 ? "year" : "years", n: years };
}

export function relativeText(iso: string, lang: Lang, now = Date.now()): string | null {
  const parts = relativeParts(iso, now);
  if (!parts) return null;
  return RELATIVE[parts.unit][lang].replaceAll("{n}", String(parts.n));
}

export function plainDay(iso: string, lang: Lang): string {
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(iso);
  const date = new Date(dateOnly ? `${iso}T00:00:00Z` : iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat(lang === "vi" ? "vi-VN" : "en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Ho_Chi_Minh",
  }).format(date);
}

/** One decimal, so 12.4 stays 12.4 and 8 stays 8. */
export function rawNumber(value: number | null | undefined): string | null {
  if (value == null || !Number.isFinite(value)) return null;
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}
