import { USER_AGENT } from "../config.ts";
import { FirmsHttpError, firmsAreaUrl } from "./catalog.ts";
import { firmsHeader } from "./parse.ts";

const ATTEMPTS = 3;
const TIMEOUT_MS = 15_000;
const MAX_RETRY_DELAY_MS = 5_000;

function retryDelay(response: Response | undefined, attempt: number): number {
  const raw = response?.headers.get("retry-after");
  const seconds = raw == null || raw.trim() === "" ? Number.NaN : Number(raw);
  const specified = Number.isFinite(seconds) ? seconds * 1_000 : raw ? Date.parse(raw) - Date.now() : Number.NaN;
  if (Number.isFinite(specified)) return Math.min(MAX_RETRY_DELAY_MS, Math.max(0, specified));
  return Math.min(MAX_RETRY_DELAY_MS, 250 * 2 ** attempt + Math.random() * 250);
}

export async function fetchFirmsAreaCsv(
  fetchImpl: typeof fetch,
  mapKey: string,
  source: string,
  dayRange: number,
  date?: string,
): Promise<string> {
  const url = firmsAreaUrl(mapKey, source, dayRange, date);
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);
    let response: Response | undefined;
    try {
      response = await fetchImpl(url, {
        headers: { "user-agent": USER_AGENT, accept: "text/csv" },
        signal: controller.signal,
      });
      if (!response.ok) throw new FirmsHttpError(source, response.status);
      const text = await response.text();
      const header = firmsHeader(text.replace(/^\uFEFF/, "").split(/\r?\n/).find((line) => line.trim() !== "") ?? "");
      if (!header || !["satellite", "instrument", "daynight"].every((name) => header.names.includes(name))) {
        // Never include the upstream body or URL: either may contain the MAP_KEY.
        throw new Error("invalid FIRMS CSV response");
      }
      return text;
    } catch (error) {
      const retryable = !response || response.ok || response.status === 429 || response.status >= 500;
      if (!retryable || attempt === ATTEMPTS - 1) {
        if (error instanceof FirmsHttpError) throw error;
        throw new Error(`FIRMS area request failed for ${source}: invalid response or network failure`);
      }
    } finally {
      clearTimeout(timeout);
      if (response?.body && !response.bodyUsed) await response.body.cancel().catch(() => {});
    }
    await new Promise((resolve) => setTimeout(resolve, retryDelay(response, attempt)));
  }
  throw new Error(`FIRMS area request failed for ${source}`);
}
