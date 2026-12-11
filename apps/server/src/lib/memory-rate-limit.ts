/**
 * Per-process fixed-window counters for `rateLimit({ store: "memory" })`.
 *
 * Buckets live in one Map per window length. A bucket is (re)inserted when its
 * window starts, so within one Map insertion order is `resetAt` order: expired
 * buckets are always at the front. Each hit evicts from the front until it
 * meets a live bucket (amortised O(1) — every bucket is evicted at most once),
 * and a hard cap evicts the oldest live buckets too, so a flood of distinct
 * keys can neither stall the event loop nor grow memory without bound.
 */

export interface MemoryBucket {
	count: number;
	resetAt: number;
}

/** Hard cap on live buckets across all windows (oldest evicted first). */
export const MEMORY_RATE_LIMIT_MAX_BUCKETS = 100_000;

export class MemoryRateLimitStore {
	readonly #byWindow = new Map<number, Map<string, MemoryBucket>>();
	readonly #maxBuckets: number;
	#size = 0;

	constructor(maxBuckets = MEMORY_RATE_LIMIT_MAX_BUCKETS) {
		this.#maxBuckets = Math.max(1, maxBuckets);
	}

	/** Live + not yet swept buckets. */
	get size(): number {
		return this.#size;
	}

	hit(key: string, windowMs: number, now = Date.now()): MemoryBucket {
		let buckets = this.#byWindow.get(windowMs);
		if (!buckets) {
			buckets = new Map();
			this.#byWindow.set(windowMs, buckets);
		}
		this.#sweep(buckets, now);
		let bucket = buckets.get(key);
		if (!bucket || bucket.resetAt <= now) {
			if (bucket) {
				// Re-insert at the back so the Map stays in resetAt order.
				buckets.delete(key);
				this.#size -= 1;
			}
			bucket = { count: 0, resetAt: now + windowMs };
			buckets.set(key, bucket);
			this.#size += 1;
			this.#enforceCap(buckets);
		}
		bucket.count += 1;
		return bucket;
	}

	clear(): void {
		this.#byWindow.clear();
		this.#size = 0;
	}

	/** Drop the expired buckets at the front of one window's Map. */
	#sweep(buckets: Map<string, MemoryBucket>, now: number) {
		for (const [key, bucket] of buckets) {
			if (bucket.resetAt > now) {
				return;
			}
			buckets.delete(key);
			this.#size -= 1;
		}
	}

	/** Over the cap: evict the oldest buckets, preferring the window just written. */
	#enforceCap(current: Map<string, MemoryBucket>) {
		while (this.#size > this.#maxBuckets) {
			const target =
				current.size > 1
					? current
					: ([...this.#byWindow.values()].find(
							(m) => m !== current && m.size > 0
						) ?? current);
			const oldest = target?.keys().next();
			if (!(target && oldest) || oldest.done) {
				return;
			}
			target.delete(oldest.value);
			this.#size -= 1;
		}
	}
}
