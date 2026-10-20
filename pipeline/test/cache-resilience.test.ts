import { describe, expect, it, vi } from "vitest";
import { safeCacheMatch, safeCachePut, type ResponseCache } from "../src/api/http.ts";

const key = new Request("https://example.com/api/meta");

describe("Workers Cache API resilience", () => {
  it("treats failed cache reads as misses", async () => {
    const cache = { match: vi.fn().mockRejectedValue(new Error("cache unavailable")), put: vi.fn() } as ResponseCache;
    await expect(safeCacheMatch(cache, key)).resolves.toBeUndefined();
  });

  it("returns a valid cached response when available", async () => {
    const hit = new Response('{"ok":true}');
    const cache = { match: vi.fn().mockResolvedValue(hit), put: vi.fn() } as ResponseCache;
    await expect(safeCacheMatch(cache, key)).resolves.toBe(hit);
  });

  it("does not fail the request when cache writes reject", async () => {
    const cache = { match: vi.fn(), put: vi.fn().mockRejectedValue(new Error("cache write failed")) } as ResponseCache;
    await expect(safeCachePut(cache, key, new Response("ok"))).resolves.toBeUndefined();
    expect(cache.put).toHaveBeenCalledOnce();
  });

  it("writes to a healthy cache", async () => {
    const cache = { match: vi.fn(), put: vi.fn().mockResolvedValue(undefined) } as ResponseCache;
    await safeCachePut(cache, key, new Response("ok"));
    expect(cache.put).toHaveBeenCalledOnce();
  });
});
