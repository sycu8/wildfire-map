/** Retries for `wrangler d1 execute --remote`. Upload and 5xx failures are transient. SQL errors are not. */
export const WRANGLER_REMOTE_ATTEMPTS = 5;
export const WRANGLER_RETRY_BASE_MS = 5_000;
export const WRANGLER_RETRY_MAX_MS = 60_000;

export function isRemoteD1Execute(args: readonly string[]): boolean {
  return args[0] === "d1" && args[1] === "execute" && args.includes("--remote");
}

/** Delay after a failed attempt. Attempt 1 waits 5s, then 10s, 20s, 40s, capped at 60s. */
export function wranglerRetryDelayMs(failedAttempt: number): number {
  const shift = Math.max(0, failedAttempt - 1);
  const doubled = WRANGLER_RETRY_BASE_MS * 2 ** Math.min(shift, 8);
  return Math.min(WRANGLER_RETRY_MAX_MS, doubled);
}

export function wranglerFailureText(error: unknown): string {
  if (typeof error === "string") return error;
  if (!error || typeof error !== "object") return String(error);
  const record = error as { message?: unknown; stdout?: unknown; stderr?: unknown };
  return [record.stderr, record.stdout, record.message].map(asText).filter((part) => part.length > 0).join("\n");
}

/**
 * True for the D1 file-upload InternalError and other transient gateway failures.
 * A SQL error from D1 is not transient.
 */
export function isTransientWranglerFailure(output: string): boolean {
  if (/file could not be uploaded/i.test(output)) return true;
  if (/<Code>InternalError<\/Code>/i.test(output) || /\bInternalError\b/.test(output)) return true;
  if (/we encountered an internal error/i.test(output)) return true;
  if (/\b(500|502|503|504|520|522|524)\b/.test(output) && /error|gateway|unavailable|timeout|wrangler|cloudflare/i.test(output)) return true;
  if (/ECONNRESET|ETIMEDOUT|EAI_AGAIN|socket hang up|fetch failed|network timeout/i.test(output)) return true;
  return false;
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
      const again = options.retry && attempt < attempts && isTransientWranglerFailure(wranglerFailureText(error));
      if (!again) throw error;
      const delayMs = wranglerRetryDelayMs(attempt);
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
