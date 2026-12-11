// Tiny in-process TTL cache with in-flight de-duplication for expensive,
// public, read-only aggregates (leaderboards, world map).
interface Entry {
	expires: number;
	value: Promise<unknown>;
}

const entries = new Map<string, Entry>();

/**
 * Upper bound on cached keys. Detail endpoints key by a user-supplied name, so
 * without a cap random names would grow the map without limit.
 */
export const MAX_CACHE_ENTRIES = 2000;

function makeRoom(now: number): void {
	if (entries.size < MAX_CACHE_ENTRIES) {
		return;
	}
	for (const [key, entry] of entries) {
		if (entry.expires <= now) {
			entries.delete(key);
		}
	}
	// Still full: drop the oldest insertions (Map keeps insertion order).
	for (const key of entries.keys()) {
		if (entries.size < MAX_CACHE_ENTRIES) {
			break;
		}
		entries.delete(key);
	}
}

/** Number of cached keys (tests). */
export const cacheSize = (): number => entries.size;

export function cached<T>(
	key: string,
	ttlMs: number,
	compute: () => Promise<T>
): Promise<T> {
	const now = Date.now();
	const hit = entries.get(key);
	if (hit && hit.expires > now) {
		return hit.value as Promise<T>;
	}
	const value = compute();
	entries.delete(key);
	makeRoom(now);
	entries.set(key, { expires: now + ttlMs, value });
	// Do not cache failures.
	value.catch(() => {
		if (entries.get(key)?.value === value) {
			entries.delete(key);
		}
	});
	return value;
}

export function clearCache(prefix = ""): void {
	for (const key of entries.keys()) {
		if (key.startsWith(prefix)) {
			entries.delete(key);
		}
	}
}
