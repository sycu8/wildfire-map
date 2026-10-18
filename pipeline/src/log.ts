export type LogLevel = "info" | "warn" | "error";

/**
 * FIRMS puts MAP_KEY in the URL path. Strip that segment from any string
 * before it can reach the console or a Workers log.
 */
const FIRMS_KEY_IN_URL =
  /(https?:\/\/firms\.modaps\.eosdis\.nasa\.gov\/api\/(?:area|country|data_availability)\/csv\/)[^/?\s"\\]+/gi;

export function redactFirmsKey(value: string): string {
  return value.replace(FIRMS_KEY_IN_URL, "$1<redacted>");
}

function redactValue(value: unknown): unknown {
  if (typeof value === "string") return redactFirmsKey(value);
  if (Array.isArray(value)) return value.map((item) => redactValue(item));
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) out[key] = redactValue(item);
    return out;
  }
  return value;
}

export function log(
  level: LogLevel,
  event: string,
  fields: Record<string, unknown> = {},
): void {
  const line = redactFirmsKey(JSON.stringify({ level, event, ...redactValue(fields) as Record<string, unknown> }));
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
}
