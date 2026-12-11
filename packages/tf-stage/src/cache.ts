// Loads shared across a page: each made once per key, so every stage and
// every caller waits on the same request.

export interface PromiseCache<T> {
	/** The load for this key, started on the first ask. */
	get: (key: string) => Promise<T>;
	/** Every load asked for so far, settled or not. */
	pending: () => IterableIterator<Promise<T>>;
}

/** A cache of loads by key. A load that fails is dropped, so the next ask
 * tries again. */
export function promiseCache<T>(
	load: (key: string) => Promise<T>
): PromiseCache<T> {
	const loads = new Map<string, Promise<T>>();
	return {
		get(key) {
			let hit = loads.get(key);
			if (!hit) {
				hit = load(key);
				hit.catch(() => loads.delete(key));
				loads.set(key, hit);
			}
			return hit;
		},
		pending: () => loads.values(),
	};
}
