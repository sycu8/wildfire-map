import { log } from "../log.ts";
import type { ObjectStore } from "./types.ts";

interface BucketObject {
  text(): Promise<string>;
}

interface Bucket {
  put(
    key: string,
    value: string,
    options?: { httpMetadata?: { contentType?: string } },
  ): Promise<unknown>;
  get(key: string): Promise<BucketObject | null>;
}

export class R2ObjectStore implements ObjectStore {
  constructor(private readonly bucket: Bucket) {}

  async putJson(key: string, value: unknown): Promise<void> {
    await this.bucket.put(key, JSON.stringify(value), {
      httpMetadata: { contentType: "application/json; charset=utf-8" },
    });
  }

  async readForUpdate(key: string): Promise<unknown> {
    const object = await this.bucket.get(key);
    return object ? JSON.parse(await object.text()) as unknown : null;
  }

  async getJson(key: string): Promise<unknown> {
    try {
      return await this.readForUpdate(key);
    } catch (error) {
      log("warn", "r2_read_failed", {
        key,
        message: error instanceof Error ? error.message : "read failed",
      });
      return null;
    }
  }
}
