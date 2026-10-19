import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  LONG_IMPORT_RETRY_DELAYS_MS,
  WRANGLER_REMOTE_ATTEMPTS,
  isRemoteD1Execute,
  isTransientWranglerFailure,
  withWranglerRetry,
  retryDelayIndex,
  wranglerRetryDelayMs,
} from "../src/backfill/wrangler-retry.ts";
import { fixturePath } from "./helpers.ts";

const UPLOAD_ERROR = `Command failed: npx wrangler d1 execute vn_wildfire --remote --file=out/sql/_progress.sql
✘ [ERROR] File could not be uploaded. Please retry.

  Got response: <?xml version="1.0" encoding="UTF-8"?><Error><Code>InternalError</Code><Message>We encountered an internal error. Please try again.</Message></Error>
`;

describe("wrangler remote retry", () => {
  it("retries an upload InternalError and leaves SQL errors alone", async () => {
    expect(wranglerRetryDelayMs(1)).toBe(30_000);
    expect(wranglerRetryDelayMs(2)).toBe(60_000);
    expect(wranglerRetryDelayMs(3)).toBe(120_000);
    expect(wranglerRetryDelayMs(4)).toBe(240_000);
    expect(wranglerRetryDelayMs(5)).toBeNull();
    expect(() => retryDelayIndex(0)).toThrow(/1-based/);
    expect(isTransientWranglerFailure(UPLOAD_ERROR)).toBe(true);
    expect(isTransientWranglerFailure("Error: 503 Service Unavailable from cloudflare")).toBe(true);
    expect(isTransientWranglerFailure("status code: 520")).toBe(true);
    expect(isTransientWranglerFailure("D1_ERROR: D1 DB is overloaded. Requests queued for too long.")).toBe(true);
    expect(isTransientWranglerFailure("D1_ERROR: SQLITE_BUSY: database is locked")).toBe(true);
    expect(isTransientWranglerFailure("D1_ERROR: Network connection lost.")).toBe(true);
    expect(isTransientWranglerFailure("D1_ERROR: D1 DB reset because its code was updated.")).toBe(true);
    expect(isTransientWranglerFailure("D1_ERROR: Cannot resolve D1 DB due to transient issue on remote node.")).toBe(true);
    expect(isTransientWranglerFailure("D1_ERROR: Can't read from request stream because client disconnected.")).toBe(true);
    expect(
      isTransientWranglerFailure(
        "Currently processing a long-running import. Cannot start another import until that completes or times out.",
      ),
    ).toBe(true);
    expect(wranglerRetryDelayMs(1, "Currently processing a long-running import")).toBe(30_000);
    expect(wranglerRetryDelayMs(2, "Currently processing a long-running import")).toBe(60_000);
    expect(wranglerRetryDelayMs(3, "Currently processing a long-running import")).toBe(120_000);
    expect(wranglerRetryDelayMs(4, "Currently processing a long-running import")).toBe(240_000);
    expect(wranglerRetryDelayMs(5, "Currently processing a long-running import")).toBeNull();
    expect(retryDelayIndex(1)).toBe(0);
    expect(LONG_IMPORT_RETRY_DELAYS_MS[retryDelayIndex(1)]).toBe(30_000);
    expect(LONG_IMPORT_RETRY_DELAYS_MS).toEqual([30_000, 60_000, 120_000, 240_000]);
    expect(isTransientWranglerFailure("Error: 429 Too Many Requests")).toBe(true);
    expect(isTransientWranglerFailure("D1_ERROR: no such table: fire_events")).toBe(false);
    // The command line always contains "wrangler" and "error". A SQL failure that
    // also mentions a status number is still not a gateway retry.
    expect(
      isTransientWranglerFailure(
        "Command failed: npx wrangler d1 execute vn_wildfire --remote --file=out/sql/events_0001.sql\n✘ [ERROR] D1_ERROR: no such table: fire_events: 500",
      ),
    ).toBe(false);
    expect(isRemoteD1Execute(["d1", "execute", "vn_wildfire", "--remote", "--file=out/sql/_progress.sql"])).toBe(true);
    expect(isRemoteD1Execute(["d1", "execute", "vn_wildfire", "--local", "--file=out/sql/_progress.sql"])).toBe(false);

    const delays: number[] = [];
    let calls = 0;
    const value = await withWranglerRetry(
      async () => {
        calls++;
        if (calls < 3) throw Object.assign(new Error("upload failed"), { stderr: UPLOAD_ERROR });
        return "ok";
      },
      {
        retry: true,
        sleep: async (ms) => {
          delays.push(ms);
        },
      },
    );
    expect(value).toBe("ok");
    expect(calls).toBe(3);
    expect(delays).toEqual([30_000, 60_000]);

    const sqlDelays: number[] = [];
    await expect(
      withWranglerRetry(async () => {
        throw new Error("D1_ERROR: near SQLITE: syntax error");
      }, {
        retry: true,
        sleep: async (ms) => {
          sqlDelays.push(ms);
        },
      }),
    ).rejects.toThrow(/syntax error/);
    expect(sqlDelays).toEqual([]);

    let localCalls = 0;
    await expect(
      withWranglerRetry(async () => {
        localCalls++;
        throw Object.assign(new Error("upload failed"), { stderr: UPLOAD_ERROR });
      }, { retry: false, sleep: async () => undefined }),
    ).rejects.toThrow(/upload failed/);
    expect(localCalls).toBe(1);
  });

  it("stops after five transient failures", async () => {
    let calls = 0;
    const delays: number[] = [];
    await expect(
      withWranglerRetry(
        async () => {
          calls++;
          throw Object.assign(new Error("upload failed"), { stderr: UPLOAD_ERROR });
        },
        {
          retry: true,
          attempts: WRANGLER_REMOTE_ATTEMPTS,
          sleep: async (ms) => {
            delays.push(ms);
          },
        },
      ),
    ).rejects.toThrow(/upload failed/);
    expect(calls).toBe(5);
    expect(delays).toEqual([30_000, 60_000, 120_000, 240_000]);
  });

  it("retries a long-running D1 import on the longer backoff, then fails", async () => {
    const message = "Currently processing a long-running import. Cannot start another import until that completes or times out.";
    let calls = 0;
    const delays: number[] = [];
    await expect(
      withWranglerRetry(
        async () => {
          calls++;
          throw new Error(message);
        },
        {
          retry: true,
          attempts: WRANGLER_REMOTE_ATTEMPTS,
          sleep: async (ms) => {
            delays.push(ms);
          },
        },
      ),
    ).rejects.toThrow(/long-running import/);
    expect(calls).toBe(5);
    expect(delays).toEqual([30_000, 60_000, 120_000, 240_000]);

    let extraCalls = 0;
    const extraDelays: number[] = [];
    await expect(
      withWranglerRetry(
        async () => {
          extraCalls++;
          throw new Error(message);
        },
        {
          retry: true,
          attempts: WRANGLER_REMOTE_ATTEMPTS + 1,
          sleep: async (ms) => {
            extraDelays.push(ms);
          },
        },
      ),
    ).rejects.toThrow(/long-running import/);
    expect(extraCalls).toBe(5);
    expect(extraDelays).toEqual([30_000, 60_000, 120_000, 240_000]);
  });

  it("wraps every remote d1 execute in the loader", () => {
    const loader = readFileSync(fixturePath("scripts/load-remote-backfill.ts"), "utf8");
    expect(loader).toContain("withWranglerRetry");
    expect(loader).toContain("isRemoteD1Execute(args)");
    expect(loader).toContain('log("warn", "wrangler_retry"');
  });
});
