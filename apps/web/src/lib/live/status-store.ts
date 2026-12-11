/**
 * State of this tab's live stream, one per tab: the tab that holds the
 * stream sets it, the others take it from the relay. Read by `livePoll`
 * (`lib/query-policy.ts`) to pick poll intervals and by `useLiveStatus` to
 * show it. React-free (bun-tested).
 */
import type { LiveScope } from "@hype/contracts/live";

/**
 * - `connecting` means opening (or reopening) the stream; queries poll as before.
 * - `open` means hints arrive for `scopes`; their queries keep only a slow safety poll.
 * - `fallback` means the stream failed a few times in a row; queries poll until it
 *   is back (it is tried again every minute).
 */
export type LiveStatus = "connecting" | "open" | "fallback";

export interface LiveState {
	/** Scopes whose hints this tab receives (only meaningful while `open`). */
	scopes: readonly LiveScope[];
	status: LiveStatus;
}

/** Before the stream answers (and on the server render). */
export const INITIAL_LIVE_STATE: LiveState = {
	scopes: [],
	status: "connecting",
};

let current: LiveState = INITIAL_LIVE_STATE;
const listeners = new Set<() => void>();

const sameScopes = (a: readonly LiveScope[], b: readonly LiveScope[]) =>
	a.length === b.length && a.every((scope) => b.includes(scope));

/** True when `a` and `b` describe the same stream state. */
export const sameLiveState = (a: LiveState, b: LiveState): boolean =>
	a.status === b.status && sameScopes(a.scopes, b.scopes);

export const getLiveState = (): LiveState => current;

/** Set the state; listeners run only when it changed. */
export function setLiveState(next: LiveState): void {
	if (sameLiveState(current, next)) {
		return;
	}
	current = next;
	for (const listener of listeners) {
		listener();
	}
}

export function subscribeLiveState(listener: () => void): () => void {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

/** True when hints of `scope` reach this tab in `state`. */
export const liveCovers = (state: LiveState, scope: LiveScope): boolean =>
	state.status === "open" && state.scopes.includes(scope);
