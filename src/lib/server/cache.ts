import type { Product } from "../types";

/** Swap this for a Postgres-backed version (Supabase `products` table) in
 *  version 2. Nothing outside this file needs to change. */
export interface ProductCache {
  get(key: string): Promise<Product | null>;
  set(key: string, value: Product): Promise<void>;
}

const TTL_MS = 6 * 60 * 60 * 1000; // prices go stale
const MAX_ENTRIES = 1000;

export class MemoryCache implements ProductCache {
  private map = new Map<string, { value: Product; expires: number }>();
  async get(key: string) {
    const hit = this.map.get(key);
    if (!hit) return null;
    if (hit.expires < Date.now()) {
      this.map.delete(key);
      return null;
    }
    return hit.value;
  }
  async set(key: string, value: Product) {
    if (this.map.size >= MAX_ENTRIES) this.map.delete(this.map.keys().next().value!);
    this.map.set(key, { value, expires: Date.now() + TTL_MS });
  }
}

export const productCache: ProductCache = new MemoryCache();
