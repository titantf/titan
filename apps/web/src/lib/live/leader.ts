/**
 * One stream per browser: the tab that holds the Web Lock `hype-live` leads
 * (opens the stream); the other tabs wait in the lock's queue, and when the
 * leader closes the browser grants the lock to the next tab.
 */

/** The lock every tab of this site queues for. */
export const LIVE_LOCK_NAME = "hype-live";

/** The part of `navigator.locks` the election uses. */
export interface LockManagerLike {
	request: (
		name: string,
		options: { signal: AbortSignal },
		callback: () => Promise<void>
	) => Promise<unknown>;
}

/**
 * Queue for the lock and run `lead` while this tab holds it. `lead` returns
 * what ends the leadership (close the stream). The returned function leaves
 * the queue, or ends the leadership and releases the lock.
 */
export function electLeader(
	locks: LockManagerLike,
	lead: () => () => void
): () => void {
	const queue = new AbortController();
	let release: (() => void) | null = null;
	let resign: (() => void) | null = null;
	let done = false;

	locks
		.request(LIVE_LOCK_NAME, { signal: queue.signal }, () => {
			if (done) {
				return Promise.resolve();
			}
			resign = lead();
			// Hold the lock until this tab leaves.
			const held = Promise.withResolvers<void>();
			release = held.resolve;
			return held.promise;
		})
		.catch(() => {
			// Aborted while queued: the tab left first. Any other failure (locks
			// refused in this context): lead alone rather than never get hints.
			if (!(done || release)) {
				resign = lead();
				release = () => undefined;
			}
		});

	return () => {
		if (done) {
			return;
		}
		done = true;
		if (release) {
			resign?.();
			release();
		} else {
			queue.abort();
		}
	};
}
