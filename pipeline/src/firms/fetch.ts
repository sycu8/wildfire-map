import { USER_AGENT } from "../config.ts";
import { FirmsHttpError, firmsAreaUrl } from "./catalog.ts";

export async function fetchFirmsAreaCsv(
  fetchImpl: typeof fetch,
  mapKey: string,
  source: string,
  dayRange: number,
  date?: string,
): Promise<string> {
  const url = firmsAreaUrl(mapKey, source, dayRange, date);
  const response = await fetchImpl(url, {
    headers: { "user-agent": USER_AGENT, accept: "text/csv" },
  });
  if (!response.ok) throw new FirmsHttpError(source, response.status);
  return response.text();
}
