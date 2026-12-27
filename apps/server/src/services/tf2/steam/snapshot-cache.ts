// A small in-memory cache of what Steam answered per key. An entry is dropped
// keepMs after it was stored, at the latest when the next one comes in; the caller decides from `storedAt` whether it
// is still fresh. Two caps bound memory: a number of entries and a total
// weight (a backpack weighs its item count), least recently used first.

export interface SnapshotCacheOptions {
	/** How long an entry is kept at all. */
	keepMs: number;
	maxEntries: number;
	/** Cap on the summed weight of all entries; no cap when left out. */
	maxWeight?: number;
	/** Milliseconds since the epoch; Date.now by default. */
	now?: () => number;
}

export interface Snapshot<Value> {
	/** When the value was stored, in milliseconds since the epoch. */
	storedAt: number;
	value: Value;
}

export interface SnapshotCache<Value> {
	clear: () => void;
	get: (key: string) => Snapshot<Value> | undefined;
	/** Stores the value; one heavier than maxWeight is not kept. */
	set: (key: string, value: Value, weight?: number) => void;
	readonly size: number;
	readonly weight: number;
}

interface Entry<Value> extends Snapshot<Value> {
	weight: number;
}

export function createSnapshotCache<Value>({
	keepMs,
	maxEntries,
	maxWeight = Number.POSITIVE_INFINITY,
	now = Date.now,
}: SnapshotCacheOptions): SnapshotCache<Value> {
	const entries = new Map<string, Entry<Value>>();
	let total = 0;

	function remove(key: string): void {
		const entry = entries.get(key);
		if (entry) {
			entries.delete(key);
			total -= entry.weight;
		}
	}

	function get(key: string): Snapshot<Value> | undefined {
		const entry = entries.get(key);
		if (!entry) {
			return;
		}
		if (entry.storedAt + keepMs <= now()) {
			remove(key);
			return;
		}
		// Map keeps insertion order: re-adding makes it the most recently used.
		entries.delete(key);
		entries.set(key, entry);
		return { storedAt: entry.storedAt, value: entry.value };
	}

	/** What nobody asks for again would stay until a cap is reached (#2657). */
	function dropExpired(): void {
		const oldest = now() - keepMs;
		for (const [key, entry] of entries) {
			if (entry.storedAt <= oldest) {
				remove(key);
			}
		}
	}

	function set(key: string, value: Value, weight = 1): void {
		remove(key);
		dropExpired();
		if (weight > maxWeight) {
			return;
		}
		entries.set(key, { storedAt: now(), value, weight });
		total += weight;
		for (const oldest of entries.keys()) {
			if (entries.size <= maxEntries && total <= maxWeight) {
				break;
			}
			remove(oldest);
		}
	}

	return {
		clear() {
			entries.clear();
			total = 0;
		},
		get,
		set,
		get size() {
			return entries.size;
		},
		get weight() {
			return total;
		},
	};
}
