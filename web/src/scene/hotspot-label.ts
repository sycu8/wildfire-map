/**
 * What the public sees on the map: the place, a rounded hotspot count, and how long ago the
 * newest one was seen, e.g. "Nghệ An · 4 điểm nhiệt · 3 giờ trước". No FRP, satellite or codes.
 */
export function hotspotLabel(input: { name: string; count: number; lang: "vi" | "en"; latest?: number | null; now?: number }): string {
  const count = roundedCount(input.count);
  const unit = input.lang === "vi" ? "điểm nhiệt" : count === 1 ? "hotspot" : "hotspots";
  const parts = [input.name.trim(), `${groupDigits(count, input.lang)} ${unit}`];
  if (input.latest != null && Number.isFinite(input.latest)) parts.push(timeAgo(input.latest, input.now ?? Date.now(), input.lang));
  return parts.filter(Boolean).join(" · ");
}

/** Exact under 100, then to two significant figures, so a large count reads as an estimate. */
export function roundedCount(value: number): number {
  const count = Math.max(1, Math.round(value));
  if (count < 100) return count;
  const step = 10 ** (Math.floor(Math.log10(count)) - 1);
  return Math.round(count / step) * step;
}

function groupDigits(value: number, lang: "vi" | "en"): string {
  return String(value).replace(/\B(?=(\d{3})+(?!\d))/g, lang === "vi" ? "." : ",");
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export function timeAgo(time: number, now: number, lang: "vi" | "en"): string {
  const elapsed = now - time;
  if (elapsed < MINUTE) return lang === "vi" ? "vừa xong" : "just now";
  const [value, vi, en] =
    elapsed < HOUR
      ? [Math.floor(elapsed / MINUTE), "phút", "minute"]
      : elapsed < DAY
        ? [Math.floor(elapsed / HOUR), "giờ", "hour"]
        : elapsed < 30 * DAY
          ? [Math.floor(elapsed / DAY), "ngày", "day"]
          : elapsed < 365 * DAY
            ? [Math.floor(elapsed / (30 * DAY)), "tháng", "month"]
            : [Math.floor(elapsed / (365 * DAY)), "năm", "year"];
  return lang === "vi" ? `${value} ${vi} trước` : `${value} ${en}${value === 1 ? "" : "s"} ago`;
}
