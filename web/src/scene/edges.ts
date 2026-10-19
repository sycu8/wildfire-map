/** Patch sides with no neighbouring patch drawn, where the patch must meet the base surface. */
export type OpenEdges = {
  west: boolean;
  east: boolean;
  north: boolean;
  south: boolean;
  northWest: boolean;
  northEast: boolean;
  southWest: boolean;
  southEast: boolean;
};

function smoothstep(edge: number, x: number): number {
  const t = Math.min(1, Math.max(0, x / edge));
  return t * t * (3 - 2 * t);
}

/**
 * How much of the patch's own detail to use at tile UV (u east, v south). 0 on an open side, so
 * the patch matches the base where the base takes over, and 1 inside.
 */
export function edgeWeight(u: number, v: number, open: OpenEdges, band = 0.12): number {
  let w = 1;
  if (open.west) w *= smoothstep(band, u);
  if (open.east) w *= smoothstep(band, 1 - u);
  if (open.north) w *= smoothstep(band, v);
  if (open.south) w *= smoothstep(band, 1 - v);
  if (open.northWest) w *= smoothstep(band, Math.max(u, v));
  if (open.northEast) w *= smoothstep(band, Math.max(1 - u, v));
  if (open.southWest) w *= smoothstep(band, Math.max(u, 1 - v));
  if (open.southEast) w *= smoothstep(band, Math.max(1 - u, 1 - v));
  return w;
}
