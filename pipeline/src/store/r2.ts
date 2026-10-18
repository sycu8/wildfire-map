import type { ObjectStore } from "./types.ts";

interface Bucket {
  put(
    key: string,
    value: string,
    options?: { httpMetadata?: { contentType?: string } },
  ): Promise<unknown>;
}

export class R2ObjectStore implements ObjectStore {
  constructor(private readonly bucket: Bucket) {}

  async putJson(key: string, value: unknown): Promise<void> {
    await this.bucket.put(key, JSON.stringify(value), {
      httpMetadata: { contentType: "application/json; charset=utf-8" },
    });
  }
}
