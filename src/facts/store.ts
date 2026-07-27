import path from 'node:path';
import { hashFile } from '../engine/cache.js';
import { extractTypescriptFacts } from './extract-typescript.js';
import type { FactStore } from './schema.js';

const MAX_CACHE_ENTRIES = 64;

interface CacheEntry {
  hash: string;
  store: FactStore;
}

const storeCache = new Map<string, CacheEntry>();

function cacheSet(key: string, entry: CacheEntry): void {
  if (!storeCache.has(key) && storeCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = storeCache.keys().next().value;
    if (oldestKey !== undefined) {
      storeCache.delete(oldestKey);
    }
  }
  storeCache.set(key, entry);
}

export function clearFactStoreCache(): void {
  storeCache.clear();
}

/**
 * Facts for a file, keyed by content hash rather than by path.
 *
 * The parse cache is cleared once per run, so a path-keyed store would be
 * rebuilt every run even for files nobody touched. Hashing the content instead
 * means a store outlives the run that built it and is discarded only when the
 * file actually changes — which is the same invalidation the finding cache
 * already uses, one level lower.
 *
 * The file on disk answers whether a cached store still applies, but the entry
 * is filed under the hash the store itself carries. A parse served from cache
 * may be older than the file, and filing those facts under the newer hash would
 * make the stale reading permanent.
 */
export async function getFactStore(filePath: string, cwd: string): Promise<FactStore> {
  const absPath = path.resolve(cwd, filePath);
  const hash = await hashFile(absPath);
  const cached = storeCache.get(absPath);

  if (cached?.hash === hash) return cached.store;

  const store = await extractTypescriptFacts(filePath, cwd);
  cacheSet(absPath, { hash: store.content_hash, store });

  return store;
}
