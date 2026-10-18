import type { SeriesPoint } from "../types";

export interface ChartSpec {
  points: { t: number; y: number }[];
  domainStart: number;
  domainEnd: number;
  timeMs: number;
  yMin: number;
  yMax: number;
  stroke: string;
  fill: string;
  filled: boolean;
}

function xOf(t: number, start: number, end: number, width: number): number {
  const span = end - start || 1;
  return ((t - start) / span) * width;
}

export function drawChart(svg: SVGSVGElement, spec: ChartSpec): void {
  const width = 640;
  const height = 46;
  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  svg.replaceChildren();
  const { points, domainStart, domainEnd, yMin, yMax } = spec;
  if (points.length === 0) return;
  const spanY = yMax - yMin || 1;
  const yAt = (y: number) => 4 + (1 - (y - yMin) / spanY) * (height - 10);

  const ns = "http://www.w3.org/2000/svg";
  const pathOf = (until: number) => {
    const cmds: string[] = [];
    points.forEach((point, index) => {
      if (point.t > until) return;
      const x = xOf(point.t, domainStart, domainEnd, width);
      const y = yAt(point.y);
      cmds.push(`${index === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`);
    });
    const live = valueOn(points, until);
    if (live) {
      cmds.push(`L${xOf(until, domainStart, domainEnd, width).toFixed(1)} ${yAt(live).toFixed(1)}`);
    }
    return cmds.join(" ");
  };

  const axis = document.createElementNS(ns, "line");
  axis.setAttribute("x1", "0");
  axis.setAttribute("x2", String(width));
  axis.setAttribute("y1", String(height - 4));
  axis.setAttribute("y2", String(height - 4));
  axis.setAttribute("stroke", "#e4ddd2");
  svg.append(axis);

  const full = document.createElementNS(ns, "path");
  full.setAttribute("d", pathOf(domainEnd));
  full.setAttribute("fill", "none");
  full.setAttribute("stroke", "#d9d1c5");
  full.setAttribute("stroke-width", "1.5");
  svg.append(full);

  const playedD = pathOf(Math.min(spec.timeMs, domainEnd));
  if (spec.filled && playedD) {
    const x = xOf(Math.min(spec.timeMs, domainEnd), domainStart, domainEnd, width);
    const area = document.createElementNS(ns, "path");
    area.setAttribute("d", `${playedD} L${x.toFixed(1)} ${height - 4} L0 ${height - 4} Z`);
    area.setAttribute("fill", spec.fill);
    svg.append(area);
  }
  const played = document.createElementNS(ns, "path");
  played.setAttribute("d", playedD);
  played.setAttribute("fill", "none");
  played.setAttribute("stroke", spec.stroke);
  played.setAttribute("stroke-width", "2");
  svg.append(played);

  const live = valueOn(points, spec.timeMs);
  if (live != null && spec.timeMs >= domainStart && spec.timeMs <= domainEnd) {
    const dot = document.createElementNS(ns, "circle");
    dot.setAttribute("cx", xOf(spec.timeMs, domainStart, domainEnd, width).toFixed(1));
    dot.setAttribute("cy", yAt(live).toFixed(1));
    dot.setAttribute("r", "3.2");
    dot.setAttribute("fill", spec.stroke);
    svg.append(dot);
  }
}

function valueOn(points: { t: number; y: number }[], t: number): number | null {
  if (points.length === 0) return null;
  if (t <= points[0].t) return points[0].y;
  const last = points[points.length - 1];
  if (t >= last.t) return last.y;
  for (let i = 1; i < points.length; i++) {
    if (t <= points[i].t) {
      const a = points[i - 1];
      const b = points[i];
      const f = (t - a.t) / (b.t - a.t || 1);
      return a.y + (b.y - a.y) * f;
    }
  }
  return last.y;
}

export function yExtent(points: SeriesPoint[], key: keyof Pick<SeriesPoint, "areaHa" | "rosMPerH" | "elevM">, fromZero: boolean): [number, number] {
  let min = Infinity;
  let max = -Infinity;
  for (const point of points) {
    const y = point[key];
    if (y < min) min = y;
    if (y > max) max = y;
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [0, 1];
  if (fromZero) min = 0;
  if (max <= min) max = min + 1;
  const pad = (max - min) * 0.08;
  return [fromZero ? 0 : min - pad, max + pad];
}
