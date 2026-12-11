// Replay guard: Discord sends every interaction once. A validly signed request
// stays acceptable for the whole timestamp window (verify.ts), so somebody who
// captured one could send it again, for example an old "/sharing state:On"
// after its owner turned sharing off. The bot remembers the id of every
// interaction it accepted for as long as its signature can still verify and
// refuses a second use.
//
// The memory is per process: run one bot instance (README, "How it works").
import { MAX_SKEW_SECONDS } from "./verify";

/**
 * A signature verifies while its timestamp is at most MAX_SKEW_SECONDS away
 * from now, in either direction. A request accepted with a timestamp that far
 * in the future therefore stays valid for twice that long, plus the second
 * the check rounds away (it compares whole seconds).
 */
export const REPLAY_TTL_MS = (2 * MAX_SKEW_SECONDS + 1) * 1000;
/** Upper bound of remembered ids (about 80 commands a second for 10 minutes). */
export const REPLAY_MAX_IDS = 50_000;

export interface ReplayGuardOptions {
	maxIds?: number;
	now?: () => number;
	ttlMs?: number;
}

export interface ReplayGuard {
	/** True the first time an id is seen within the window, false for a repeat. */
	firstUse: (id: string) => boolean;
	/** Ids currently remembered. */
	size: () => number;
}

export function createReplayGuard(
	options: ReplayGuardOptions = {}
): ReplayGuard {
	const now = options.now ?? Date.now;
	const ttlMs = options.ttlMs ?? REPLAY_TTL_MS;
	const maxIds = options.maxIds ?? REPLAY_MAX_IDS;
	// id -> expiry. One ttl for all, so insertion order is expiry order.
	const seen = new Map<string, number>();

	function dropOldest(): void {
		const oldest = seen.keys().next();
		if (!oldest.done) {
			seen.delete(oldest.value);
		}
	}

	function sweep(at: number): void {
		for (const [id, expiresAt] of seen) {
			if (expiresAt >= at) {
				return;
			}
			seen.delete(id);
		}
	}

	return {
		firstUse(id) {
			const at = now();
			sweep(at);
			if (seen.has(id)) {
				return false;
			}
			// Only requests that Discord signed get here, so the bound is a
			// memory cap for a runaway, not a way for strangers to push ids out.
			while (seen.size >= maxIds) {
				dropOldest();
			}
			seen.set(id, at + ttlMs);
			return true;
		},
		size: () => seen.size,
	};
}
