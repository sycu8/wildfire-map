import { USER_AGENT } from "../config.ts";
import { log } from "../log.ts";

/**
 * NOAA-20 and NOAA-21 are not on the public country/year CSV path (HTTP 404
 * on 2026-10-18). FIRMS serves that history from the Archive Download tool,
 * which authenticates with Earthdata.
 *
 * The script GETs the same country/year filename with
 * `Authorization: Bearer <EARTHDATA_TOKEN>`. The token is a header, never a
 * URL path, and it is never logged. A missing token skips this step.
 * A non-CSV response is logged and does not fail the S-NPP and MODIS backfill.
 *
 * NOAA-20's record starts 2018-04-01. NOAA-21's record starts 2024-01-17, and
 * FIRMS has said standard-quality NOAA-20/21 files are not always published;
 * a 404 for a year is a skip, not a crash.
 */
export const FIRMS_ARCHIVE_PAGE = "https://firms.modaps.eosdis.nasa.gov/download/";

export const EARTHDATA_TOKEN_PAGE = "https://urs.earthdata.nasa.gov/profile";

export interface NoaaArchiveTarget {
  source: "VIIRS_NOAA20_SP" | "VIIRS_NOAA21_SP";
  product: "viirs-noaa20" | "viirs-noaa21";
  year: number;
  url: string;
  filename: string;
}

export function noaaArchiveTargets(yearFrom: number, yearTo: number): NoaaArchiveTarget[] {
  const targets: NoaaArchiveTarget[] = [];
  for (let year = yearFrom; year <= yearTo; year++) {
    targets.push(target("VIIRS_NOAA20_SP", "viirs-noaa20", year));
    if (year >= 2024) targets.push(target("VIIRS_NOAA21_SP", "viirs-noaa21", year));
  }
  return targets;
}

function target(
  source: NoaaArchiveTarget["source"],
  product: NoaaArchiveTarget["product"],
  year: number,
): NoaaArchiveTarget {
  const filename = `${product}_${year}_Vietnam.csv`;
  return {
    source,
    product,
    year,
    filename,
    url: `https://firms.modaps.eosdis.nasa.gov/data/country/${product}/${year}/${filename}`,
  };
}

export function earthdataHeaders(token: string): Record<string, string> {
  return {
    Authorization: `Bearer ${token}`,
    "user-agent": USER_AGENT,
    accept: "text/csv,text/plain,*/*",
  };
}

export interface ArchiveDownload {
  source: string;
  year: number;
  filename: string;
  body: string;
}

export interface ArchiveDownloadResult {
  skipped: boolean;
  reason?: string;
  saved: ArchiveDownload[];
  failed: { source: string; year: number; status: number }[];
}

/**
 * Download NOAA-20/21 country CSVs. Does not throw when the token is missing
 * or when FIRMS does not return a CSV.
 */
export async function downloadNoaaArchive(args: {
  token: string | undefined;
  yearFrom: number;
  yearTo: number;
  fetch: typeof fetch;
}): Promise<ArchiveDownloadResult> {
  const token = args.token?.trim() ?? "";
  if (!token) {
    log("warn", "earthdata_archive_skipped", {
      reason: "missing_EARTHDATA_TOKEN",
      hint: "Earthdata Login, then Generate Token, then request the FIRMS archive download. NOAA-20/21 history was not fetched.",
    });
    return { skipped: true, reason: "missing_EARTHDATA_TOKEN", saved: [], failed: [] };
  }

  const saved: ArchiveDownload[] = [];
  const failed: ArchiveDownloadResult["failed"] = [];
  for (const item of noaaArchiveTargets(args.yearFrom, args.yearTo)) {
    let response: Response;
    try {
      response = await args.fetch(item.url, { headers: earthdataHeaders(token) });
    } catch (error) {
      const message = error instanceof Error ? error.message : "unknown error";
      log("warn", "earthdata_archive_failed", { source: item.source, year: item.year, message });
      failed.push({ source: item.source, year: item.year, status: 0 });
      continue;
    }
    const body = await response.text();
    if (!response.ok || !looksLikeFirmsCsv(body)) {
      log("warn", "earthdata_archive_not_csv", {
        source: item.source,
        year: item.year,
        status: response.status,
        hint: "Request the file from the FIRMS Archive Download page, then place the CSV in the input directory.",
      });
      failed.push({ source: item.source, year: item.year, status: response.status });
      continue;
    }
    saved.push({ source: item.source, year: item.year, filename: item.filename, body });
    log("info", "earthdata_archive_saved", { source: item.source, year: item.year, filename: item.filename });
  }
  return { skipped: false, saved, failed };
}

export function looksLikeFirmsCsv(body: string): boolean {
  const first = body.slice(0, 200).toLowerCase();
  return first.includes("latitude") && first.includes("longitude");
}
