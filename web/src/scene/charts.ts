import type { SeriesPoint } from "./events.ts";

export function drawSeries(
  svg: SVGSVGElement,
  points: SeriesPoint[],
  key: "hotspots" | "frp" | "elev",
  playhead: number,
  stroke: string,
  fill: string,
): void {
  const width = 640;
  const height = 52;
  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  svg.replaceChildren();
  if (!points.length) return;
  const values = points.map((point) => point[key]);
  const max = Math.max(1, ...values);
  const min = key === "elev" ? 0 : 0;
  const yAt = (value: number) => 4 + (1 - (value - min) / (max - min || 1)) * (height - 12);
  const xAt = (t: number) => t * width;
  const ns = "http://www.w3.org/2000/svg";
  const line = points
    .map((point, index) => `${index === 0 ? "M" : "L"}${xAt(point.t).toFixed(1)} ${yAt(point[key]).toFixed(1)}`)
    .join(" ");
  const axis = document.createElementNS(ns, "line");
  axis.setAttribute("x1", "0");
  axis.setAttribute("x2", String(width));
  axis.setAttribute("y1", String(height - 6));
  axis.setAttribute("y2", String(height - 6));
  axis.setAttribute("stroke", "#e4ddd2");
  svg.append(axis);
  const cut = Math.min(1, Math.max(0, playhead));
  const played = points.filter((point) => point.t <= cut + 0.0001);
  const live = valueAt(points, key, cut);
  const playedLine = [
    ...played.map(
      (point, index) => `${index === 0 ? "M" : "L"}${xAt(point.t).toFixed(1)} ${yAt(point[key]).toFixed(1)}`,
    ),
    `L${xAt(cut).toFixed(1)} ${yAt(live).toFixed(1)}`,
  ].join(" ");
  if (fill) {
    const area = document.createElementNS(ns, "path");
    area.setAttribute("d", `${playedLine} L${xAt(cut).toFixed(1)} ${height - 6} L0 ${height - 6} Z`);
    area.setAttribute("fill", fill);
    svg.append(area);
  }
  const full = document.createElementNS(ns, "path");
  full.setAttribute("d", line);
  full.setAttribute("fill", "none");
  full.setAttribute("stroke", "#d9d1c5");
  full.setAttribute("stroke-width", "1.5");
  svg.append(full);
  const hot = document.createElementNS(ns, "path");
  hot.setAttribute("d", playedLine);
  hot.setAttribute("fill", "none");
  hot.setAttribute("stroke", stroke);
  hot.setAttribute("stroke-width", "2.5");
  svg.append(hot);
  const head = document.createElementNS(ns, "line");
  head.setAttribute("x1", xAt(cut).toFixed(1));
  head.setAttribute("x2", xAt(cut).toFixed(1));
  head.setAttribute("y1", "0");
  head.setAttribute("y2", String(height));
  head.setAttribute("stroke", "#9a3412");
  head.setAttribute("stroke-width", "1.5");
  svg.append(head);
}

function valueAt(points: SeriesPoint[], key: "hotspots" | "frp" | "elev", t: number): number {
  if (!points.length) return 0;
  if (t <= points[0].t) return points[0][key];
  const last = points[points.length - 1];
  if (t >= last.t) return last[key];
  for (let i = 1; i < points.length; i += 1) {
    const b = points[i];
    const a = points[i - 1];
    if (t <= b.t) {
      const f = (t - a.t) / (b.t - a.t || 1);
      return a[key] + (b[key] - a[key]) * f;
    }
  }
  return last[key];
}
