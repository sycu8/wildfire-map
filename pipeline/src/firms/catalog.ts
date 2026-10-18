import { FIRMS_AREA_ENDPOINT, FIRMS_AVAILABILITY_ENDPOINT, FIRMS_DAY_RANGE, VIETNAM_BBOX } from "../config.ts";

/**
 * Archive datasets for the offline backfill.
 *
 * Public country/year CSVs (no login), verified HTTP 200 on 2026-10-18:
 *   viirs-snpp and modis under /data/country/{product}/{year}/
 * VIIRS NOAA-20 and NOAA-21 country files returned HTTP 404 on that check.
 * Those two sensors are read from CSVs saved out of the FIRMS Archive Download
 * tool (https://firms.modaps.eosdis.nasa.gov/download/), which needs an
 * Earthdata login or an email code. Country downloads do not call the area
 * API. The 2026 catch-up does, because the 2026 country CSVs return 404.
 */
export interface ArchiveDataset {
  id: string;
  filename: (year: number) => string;
  /** Null when FIRMS does not publish a country/year CSV for this sensor. */
  countryUrl: ((year: number) => string) | null;
  note: string;
}

const country = (product: string, year: number): string =>
  `https://firms.modaps.eosdis.nasa.gov/data/country/${product}/${year}/${product}_${year}_Vietnam.csv`;

export const ARCHIVE_DATASETS: readonly ArchiveDataset[] = [
  {
    id: "VIIRS_SNPP_SP",
    filename: (year) => `viirs-snpp_${year}_Vietnam.csv`,
    countryUrl: (year) => country("viirs-snpp", year),
    note: "Public country/year CSV. Standard processing, about a 5-month lag.",
  },
  {
    id: "MODIS_SP",
    filename: (year) => `modis_${year}_Vietnam.csv`,
    countryUrl: (year) => country("modis", year),
    note: "Public country/year CSV. Terra and Aqua share one file.",
  },
  {
    id: "VIIRS_NOAA20_SP",
    filename: (year) => `viirs-noaa20_${year}_Vietnam.csv`,
    countryUrl: null,
    note: "No public country CSV (HTTP 404 as of 2026-10-18). Place an Archive Download CSV at the filename above. Record starts 2018-04-01.",
  },
  {
    id: "VIIRS_NOAA21_SP",
    filename: (year) => `viirs-noaa21_${year}_Vietnam.csv`,
    countryUrl: null,
    note: "No public country CSV (HTTP 404 as of 2026-10-18). Archive Download only. Record starts 2024-01-17.",
  },
  {
    id: "VIIRS_SNPP_NRT",
    filename: (year) => `viirs-snpp-nrt_${year}_Vietnam.csv`,
    countryUrl: null,
    note: "Area API only. Used for the 2026 catch-up near the present.",
  },
  {
    id: "MODIS_NRT",
    filename: (year) => `modis-nrt_${year}_Vietnam.csv`,
    countryUrl: null,
    note: "Area API only. Used for the 2026 catch-up near the present.",
  },
  {
    id: "VIIRS_NOAA20_NRT",
    filename: (year) => `viirs-noaa20-nrt_${year}_Vietnam.csv`,
    countryUrl: null,
    note: "Area API only. Used for the 2026 catch-up near the present.",
  },
  {
    id: "VIIRS_NOAA21_NRT",
    filename: (year) => `viirs-noaa21-nrt_${year}_Vietnam.csv`,
    countryUrl: null,
    note: "Area API only. Used for the 2026 catch-up near the present.",
  },
];

export function datasetById(id: string): ArchiveDataset | undefined {
  return ARCHIVE_DATASETS.find((dataset) => dataset.id === id);
}

export function sourceFromFilename(filename: string): string | null {
  const base = filename.split(/[/\\]/).pop() ?? filename;
  for (const dataset of ARCHIVE_DATASETS) {
    const match = dataset.filename(2000).replace("2000", "(\\d{4})");
    if (new RegExp(`^${match}$`, "i").test(base)) return dataset.id;
  }
  return null;
}

export function yearFromFilename(filename: string): number | null {
  const base = filename.split(/[/\\]/).pop() ?? filename;
  const match = base.match(/_(\d{4})_Vietnam\.csv$/i);
  return match ? Number(match[1]) : null;
}

/**
 * Area API URL. DAY_RANGE is clamped to 1..5.
 * The MAP_KEY is a path segment. Callers must not log the returned URL.
 */
/** Availability CSV. The key is a path segment. Do not log the returned URL. */
export function firmsAvailabilityUrl(mapKey: string): string {
  if (!mapKey) throw new Error("FIRMS_MAP_KEY is empty");
  return `${FIRMS_AVAILABILITY_ENDPOINT}/${encodeURIComponent(mapKey)}/ALL`;
}

export function firmsAreaUrl(mapKey: string, source: string, dayRange = FIRMS_DAY_RANGE, date?: string): string {
  if (!mapKey) throw new Error("FIRMS_MAP_KEY is empty");
  const range = Math.min(5, Math.max(1, Math.trunc(dayRange)));
  const area = [
    VIETNAM_BBOX.west,
    VIETNAM_BBOX.south,
    VIETNAM_BBOX.east,
    VIETNAM_BBOX.north,
  ].join(",");
  const base = `${FIRMS_AREA_ENDPOINT}/${encodeURIComponent(mapKey)}/${encodeURIComponent(source)}/${area}/${range}`;
  if (date == null || date === "") return base;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("FIRMS area date must be YYYY-MM-DD");
  return `${base}/${date}`;
}

export class FirmsHttpError extends Error {
  readonly source: string;
  readonly status: number;

  constructor(source: string, status: number) {
    super(`FIRMS area request failed for ${source}: HTTP ${status}`);
    this.name = "FirmsHttpError";
    this.source = source;
    this.status = status;
  }
}
