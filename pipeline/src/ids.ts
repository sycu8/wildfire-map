import { COORD_DECIMALS } from "./config.ts";

const FNV_OFFSET = 0xcbf29ce484222325n;
const FNV_PRIME = 0x100000001b3n;
const FNV_MASK = 0xffffffffffffffffn;

/** Sync FNV-1a 64-bit hex. Stable across the Worker and the offline script. */
export function fnv1a64(text: string): string {
  let hash = FNV_OFFSET;
  for (let i = 0; i < text.length; i++) {
    hash ^= BigInt(text.charCodeAt(i));
    hash = (hash * FNV_PRIME) & FNV_MASK;
  }
  return hash.toString(16).padStart(16, "0");
}

export function latE4(lat: number): number {
  return Math.round(lat * 10 ** COORD_DECIMALS);
}

export function lonE4(lon: number): number {
  return Math.round(lon * 10 ** COORD_DECIMALS);
}

export function detectionId(
  satellite: string,
  acqDatetimeUtc: string,
  lat: number,
  lon: number,
): string {
  const sat = satellite.replace(/[^A-Za-z0-9]+/g, "");
  const stamp = acqDatetimeUtc.replace(/[-:]/g, "");
  return `det_${sat}_${stamp}_${latE4(lat)}_${lonE4(lon)}`;
}

/** Deterministic event id from the sorted member detection ids. */
export function eventIdFromMembers(detectionIds: readonly string[]): string {
  const key = detectionIds.slice().sort().join(",");
  return `evt_${fnv1a64(key)}`;
}

export function cellId(lat: number, lon: number): string {
  return `c${lat.toFixed(2)}_${lon.toFixed(2)}`;
}
