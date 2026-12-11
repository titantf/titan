/**
 * Per-process limits for the launcher feed: how often it is read and how
 * often a failure is logged. The feed is read on renders of two pages, and a
 * missing feed (before the first release) is the normal state.
 */

/**
 * Calls `write` for the first item of each kind only (`keyOf` names the
 * kind), so a failure that lasts is logged once per process, not per read.
 */
export function onceReporter<T>(
	keyOf: (item: T) => string,
	write: (item: T) => void
): (item: T) => void {
	const reported = new Set<string>();
	return (item) => {
		const key = keyOf(item);
		if (reported.has(key)) {
			return;
		}
		reported.add(key);
		write(item);
	};
}

/**
 * Keeps one load (in flight or done) for `ttlMs`, failures included. The
 * downloads reads skip Next's data cache, so this is their only cache:
 * without it the feed and its sidecars would be asked on every render of
 * /servers and /downloads, and with it a feed that turns 404 is seen at the
 * next window.
 */
export function memoizeFor<T>(
	load: () => Promise<T>,
	ttlMs: number,
	now: () => number = Date.now
): () => Promise<T> {
	let entry: { at: number; value: Promise<T> } | null = null;
	return () => {
		const at = now();
		if (!entry || at - entry.at >= ttlMs) {
			entry = { at, value: load() };
		}
		return entry.value;
	};
}
