// Wake-ups of the game long-polls (`GET /rcon`, `POST /players:revs`,
// `GET /private-messages`, ARCHITECTURE.md §7.2, §8). A held call listens on keys; the live hint feed
// (services/live/game-wake.ts, one change stream per API process) wakes a key
// when a matching change commits, whoever wrote it. Nothing here reads the
// database: a woken call looks again itself.
//
// Two things end a wait besides its own change. When the feed stops
// delivering, every held call is woken once (`wakeAllGamePolls`), so it goes
// on by looking again on a timer. When the process shuts down
// (lib/drain.ts), every wait ends with `drain` and no new one starts.
import { isDraining, onDrain } from "../../../lib/drain";

/** Why `wait` returned. */
export type WakeReason = "abort" | "drain" | "timeout" | "wake";

export interface WakeListener {
	/** Stop listening (always call it: a listener is held until closed). */
	close: () => void;
	/**
	 * Resolves on the next wake-up, after `ms`, when `signal` aborts or when
	 * the process starts to shut down. A wake-up that arrived since the
	 * listener was made, or since the last `wait`, is not lost: it answers
	 * the next `wait` at once.
	 */
	wait: (ms: number, signal?: AbortSignal) => Promise<WakeReason>;
}

interface Waiter {
	fired: boolean;
	notify: (() => void) | null;
}

const waiters = new Map<string, Set<Waiter>>();

/** Key of the console commands queued for one game server. */
export const rconWakeKey = (serverId: string) => `rcon:${serverId}`;
/** Key of one player's section revs. */
export const revWakeKey = (steamId: string) => `rev:${steamId}`;
/** Key of private messages (#1967): any of them, each call looks for its own. */
export const MESSAGE_WAKE_KEY = "messages";
/** Key of the boosts on servers (#6311): any of them, each call looks at its own server. */
export const BOOST_WAKE_KEY = "boosts";
/** Key of the published plugin build. */
export const VERSION_WAKE_KEY = "version";

/** Wake every call that listens on `key`. Returns how many were woken. */
export function wakeGamePolls(key: string): number {
	const set = waiters.get(key);
	if (!set) {
		return 0;
	}
	for (const waiter of set) {
		waiter.fired = true;
		waiter.notify?.();
	}
	return set.size;
}

/**
 * Wake every held call, whatever it listens on (the feed stopped
 * delivering: each call looks again and from then on by timer). Returns how
 * many calls were woken.
 */
export function wakeAllGamePolls(): number {
	const all = new Set<Waiter>();
	for (const set of waiters.values()) {
		for (const waiter of set) {
			all.add(waiter);
		}
	}
	for (const waiter of all) {
		waiter.fired = true;
		waiter.notify?.();
	}
	return all.size;
}

/** Listen on `keys` from now on. */
export function listenForWake(keys: readonly string[]): WakeListener {
	const waiter: Waiter = { fired: false, notify: null };
	const own = [...new Set(keys)];
	for (const key of own) {
		const set = waiters.get(key) ?? new Set<Waiter>();
		set.add(waiter);
		waiters.set(key, set);
	}
	return {
		close: () => {
			waiter.notify = null;
			for (const key of own) {
				const set = waiters.get(key);
				set?.delete(waiter);
				if (set?.size === 0) {
					waiters.delete(key);
				}
			}
		},
		wait: (ms, signal) =>
			new Promise<WakeReason>((resolve) => {
				if (waiter.fired) {
					waiter.fired = false;
					resolve("wake");
					return;
				}
				if (signal?.aborted) {
					resolve("abort");
					return;
				}
				if (isDraining()) {
					resolve("drain");
					return;
				}
				const done = (reason: WakeReason) => {
					clearTimeout(timer);
					signal?.removeEventListener("abort", onAbort);
					offDrain();
					waiter.notify = null;
					if (reason === "wake") {
						waiter.fired = false;
					}
					resolve(reason);
				};
				const onAbort = () => done("abort");
				const timer = setTimeout(() => done("timeout"), Math.max(0, ms));
				signal?.addEventListener("abort", onAbort, { once: true });
				const offDrain = onDrain(() => done("drain"));
				waiter.notify = () => done("wake");
			}),
	};
}

/** Open listeners over all keys (a listener on three keys counts three times). */
export function wakeListenerCount(): number {
	let count = 0;
	for (const set of waiters.values()) {
		count += set.size;
	}
	return count;
}
