// Offline states of reads and writes. Platform-free (bun-tested).
//
// Queries run with `networkMode: "offlineFirst"`: without cached data the
// first fetch fails offline and TanStack pauses the retry (`status:
// "pending"`, `fetchStatus: "paused"`) — neither loading nor an error. The
// hooks turn that into an `OfflineError`, so every `StateView` shows "you're
// offline" instead of an empty list (native-offline-no-feedback).

export const OFFLINE_TITLE = "You're offline";
export const OFFLINE_DESCRIPTION = "This will load when you reconnect.";
/** Toast when a mutation is queued (paused) until the connection is back. */
export const PAUSED_MUTATION_LABEL = "Saved, will send when you're back online";

/** Stand-in error for a read that waits for the network with nothing cached. */
export class OfflineError extends Error {
	constructor() {
		super(OFFLINE_DESCRIPTION);
		this.name = "OfflineError";
	}
}

/** One instance, so the value is stable across renders. */
export const OFFLINE_ERROR = new OfflineError();

export const isOfflineError = (error: unknown): boolean =>
	error instanceof OfflineError;

/** A read waits for the network and has nothing (cached) to show. */
export const isOfflineWithoutData = (state: {
	data: unknown;
	fetchStatus: "fetching" | "paused" | "idle";
}): boolean => state.fetchStatus === "paused" && state.data === undefined;

/**
 * The `error` a read hook exposes: the query's error while nothing is
 * cached, an `OfflineError` while it waits for the network, else null.
 */
export function readError(state: {
	data: unknown;
	error: Error | null;
	fetchStatus: "fetching" | "paused" | "idle";
}): Error | null {
	if (state.data !== undefined) {
		return null;
	}
	if (state.fetchStatus === "paused") {
		return OFFLINE_ERROR;
	}
	return state.error;
}

/**
 * Show the "queued" toast once per attempt: true the first time `key` is
 * seen paused without a connection. TanStack also pauses a mutation that
 * waits for an earlier one of its scope: that one is sent in a moment.
 * `seen` is the caller's per-hook memory.
 */
export function shouldAnnouncePaused(
	state: { isPaused: boolean; online: boolean },
	key: string | undefined,
	seen: Set<string>
): boolean {
	if (!(state.isPaused && key) || state.online || seen.has(key)) {
		return false;
	}
	seen.add(key);
	return true;
}
