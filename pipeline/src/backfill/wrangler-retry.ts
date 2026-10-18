/** Retries for `wrangler d1 execute --remote`. Upload and 5xx failures are transient. SQL errors are not. */
export const WRANGLER_REMOTE_ATTEMPTS = 5;
export const WRANGLER_RETRY_BASE_MS = 5_000;
export const WRANGLER_RETRY_MAX_MS = 60_000;

export function isRemoteD1Execute(args: readonly string[]): boolean {
  return args[0] === "d1" && args[1] === "execute" && args.includes("--remote");
}

/** A competing D1 file import. Retried on its own schedule, then the run fails. */
export const LONG_IMPORT_RETRY_DELAYS_MS = [30_000, 60_000, 120_000, 240_000] as const;

export function isLongRunningImport(output: string): boolean {
  return /Currently processing a long-running import/i.test(output);
}

/**
 * 1-based index of a failed attempt. The first failure is 1 and uses slot 0
 * of every schedule. There is no delay after the last attempt.
 */
export function retryDelayIndex(failedAttempt: number): number {
  if (!Number.isInteger(failedAttempt) || failedAttempt < 1) {
    throw new Error(`retry attempt must be a 1-based integer, got ${failedAttempt}`);
  }
  return failedAttempt - 1;
}

/**
 * Delay after a failed attempt, or null when that schedule has no further wait.
 * A long-running import waits 30s, 60s, 120s, then 240s. Attempt 5 has no slot.
 * Other transient failures wait 5s, 10s, 20s, 40s, capped at 60s.
 */
export function wranglerRetryDelayMs(failedAttempt: number, output = ""): number | null {
  const index = retryDelayIndex(failedAttempt);
  if (isLongRunningImport(output)) return LONG_IMPORT_RETRY_DELAYS_MS[index] ?? null;
  const doubled = WRANGLER_RETRY_BASE_MS * 2 ** Math.min(index, 8);
  return Math.min(WRANGLER_RETRY_MAX_MS, doubled);
}

export function wranglerFailureText(error: unknown): string {
  if (typeof error === "string") return error;
  if (!error || typeof error !== "object") return String(error);
  const record = error as { message?: unknown; stdout?: unknown; stderr?: unknown };
  return [record.stderr, record.stdout, record.message].map(asText).filter((part) => part.length > 0).join("\n");
}

/** SQL that must fail immediately. D1 overload is also a D1_ERROR, and is handled first. */
const SQL_FAILURE = /syntax error|no such table|no such column|SQLITE_CONSTRAINT|SQLITE_ERROR|UNIQUE constraint|NOT NULL constraint|CHECK constraint/i;

/**
 * Transient D1 failures from https://developers.cloudflare.com/d1/observability/debug-d1/
 * Overload and lock, plus DB reset on a code update, an unresolved remote node,
 * a client that disconnected while the SQL file was uploading,
 * and a second import started while D1 is still processing one.
 */
const D1_BUSY =
  /D1 DB is overloaded|Requests queued for too long|SQLITE_BUSY|database is locked|Network connection lost|D1 DB reset because its code was updated|Cannot resolve D1 DB due to transient issue on remote node|Can't read from request stream because client disconnected/i;

/**
 * True for the D1 file-upload InternalError, gateway failures, and D1 busy/overload.
 * A SQL error from D1 is not transient, even when the wrangler command line
 * contains the word "error" and the message happens to include a status number.
 */
export function isTransientWranglerFailure(output: string): boolean {
  if (isLongRunningImport(output)) return true;
  if (D1_BUSY.test(output)) return true;
  if (/file could not be uploaded/i.test(output)) return true;
  if (/<Code>InternalError<\/Code>/i.test(output) || /\bInternalError\b/.test(output)) return true;
  if (/\binternal error\b/i.test(output)) return true;
  if (SQL_FAILURE.test(output)) return false;
  if (isRetryableHttpStatus(output)) return true;
  if (/ECONNRESET|ETIMEDOUT|EAI_AGAIN|socket hang up|fetch failed|network timeout/i.test(output)) return true;
  if (/\b429\b/.test(output) && /too many requests|rate limit|retry-after/i.test(output)) return true;
  return false;
}

/**
 * An HTTP status counts only when it sits next to gateway language.
 * A bare 500 inside a SQL error is not a retry.
 */
function isRetryableHttpStatus(output: string): boolean {
  if (/\b(?:500|502|503|504|520|522|524)\s+(?:internal server error|bad gateway|service unavailable|gateway time-?out)\b/i.test(output)) {
    return true;
  }
  return /\b(?:HTTP\/1\.[01]\s+|status(?:\s+code)?[:\s]+)(?:500|502|503|504|520|522|524)\b/i.test(output);
}

export async function withWranglerRetry<T>(
  run: () => Promise<T>,
  options: {
    retry: boolean;
    attempts?: number;
    sleep?: (ms: number) => Promise<void>;
    onRetry?: (info: { attempt: number; delayMs: number }) => void;
  },
): Promise<T> {
  const attempts = options.retry ? (options.attempts ?? WRANGLER_REMOTE_ATTEMPTS) : 1;
  const sleep = options.sleep ?? defaultSleep;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      return await run();
    } catch (error) {
      const text = wranglerFailureText(error);
      const again = options.retry && attempt < attempts && isTransientWranglerFailure(text);
      if (!again) throw error;
      const delayMs = wranglerRetryDelayMs(attempt, text);
      if (delayMs == null) throw error;
      options.onRetry?.({ attempt, delayMs });
      await sleep(delayMs);
    }
  }
  throw new Error("wrangler retry exhausted");
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function asText(value: unknown): string {
  if (typeof value === "string") return value;
  if (value instanceof Uint8Array) return new TextDecoder().decode(value);
  return "";
}
