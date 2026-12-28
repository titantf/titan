/**
 * One stream per browser: the tab that holds the Web Lock `hype-live` leads
 * (opens the stream); the other tabs wait in the lock's queue, and when the
 * leader closes the browser grants the lock to the next tab. A leading tab
 * that the browser put to sleep keeps its lock, so a tab on screen can also
 * take the lock from it.
 */

/** The lock every tab of this site queues for. */
export const LIVE_LOCK_NAME = "hype-live";

/** The part of `navigator.locks` the election uses. */
export interface LockManagerLike {
	request: (
		name: string,
		/** The browser refuses `signal` and `steal` together. */
		options: { signal?: AbortSignal; steal?: boolean },
		callback: () => Promise<void>
	) => Promise<unknown>;
}

export interface Election {
	/** Leave the queue, or end the leadership and release the lock. */
	leave: () => void;
	/** Lead now: the tab that holds the lock does not answer. */
	take: () => void;
}

/**
 * Queue for the lock and run `lead` while this tab holds it. `lead` returns
 * what ends the leadership (close the stream). A tab that loses the lock to
 * another one ends its leadership and queues again.
 */
export function electLeader(
	locks: LockManagerLike,
	lead: () => () => void
): Election {
	let queue = new AbortController();
	/** What ends this tab's leadership, while it leads. */
	let resign: (() => void) | null = null;
	let done = false;

	const enter = (steal: boolean) => {
		const own = new AbortController();
		queue = own;
		let leads = false;
		locks
			.request(
				LIVE_LOCK_NAME,
				steal ? { steal } : { signal: own.signal },
				() => {
					if (done || own.signal.aborted) {
						return Promise.resolve();
					}
					const end = lead();
					// Hold the lock until this tab leaves.
					const held = Promise.withResolvers<void>();
					resign = () => {
						end();
						held.resolve();
					};
					leads = true;
					return held.promise;
				}
			)
			.catch(() => {
				// Aborted while queued: the tab left, or took the lock instead.
				if (done || own.signal.aborted) {
					return;
				}
				if (leads) {
					// Another tab took the lock while this one was asleep.
					resign?.();
					resign = null;
					enter(false);
					return;
				}
				// Any other failure (locks refused in this context): lead alone
				// rather than never get hints.
				resign = lead();
			});
	};

	enter(false);
	return {
		leave() {
			if (done) {
				return;
			}
			done = true;
			if (resign) {
				resign();
			} else {
				queue.abort();
			}
		},
		take() {
			if (done || resign) {
				return;
			}
			queue.abort();
			enter(true);
		},
	};
}
