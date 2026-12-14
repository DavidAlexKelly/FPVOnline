/** Blob storage for baked worlds: R2 in production, a Map in tests. */
import type { R2Bucket } from "@cloudflare/workers-types";

export interface Blobs {
  get(key: string): Promise<Uint8Array | null>;
  put(key: string, data: Uint8Array): Promise<void>;
}

export function r2(bucket: R2Bucket): Blobs {
  return {
    async get(key) {
      const o = await bucket.get(key);
      return o ? new Uint8Array(await o.arrayBuffer()) : null;
    },
    async put(key, data) {
      await bucket.put(key, data, {
        httpMetadata: { contentType: "application/octet-stream", cacheControl: "public, max-age=31536000, immutable" },
      });
    },
  };
}

export function memoryBlobs(): Blobs & { readonly size: number } {
  const m = new Map<string, Uint8Array>();
  return {
    get: async (k) => m.get(k) ?? null,
    put: async (k, d) => void m.set(k, d),
    get size() {
      return m.size;
    },
  };
}
