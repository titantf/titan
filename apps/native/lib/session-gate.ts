// Which account the persisted query cache belongs to, and when the app may
// treat a session as signed in. Platform-free (bun-tested): storage and the
// cache are injected.
//
// The query cache (AsyncStorage) and the paused offline mutations persisted
// with it are not keyed by user. A session can end without `signOut()`
// (expiry, a revoke from the web, a cold start that resolves to no session),
// so "the user id changed from A to B" is not enough to notice that another
// account signed in: the cache records its owner, and a different account
// signing in — whatever happened in between — clears it before any screen
// reads it.

/** AsyncStorage key holding the user id that owns the persisted cache. */
export const CACHE_OWNER_KEY = "hype.cache.owner";

export interface OwnerStorage {
	getItem: (key: string) => Promise<string | null>;
	removeItem: (key: string) => Promise<void>;
	setItem: (key: string, value: string) => Promise<void>;
}

/**
 * Make the cache safe for `userId` before anything reads it: when another
 * account owns it, `clear()` it (queries and paused mutations) first. Then
 * record `userId` as the owner. Returns true when the cache was cleared.
 */
export async function claimCacheOwner(
	userId: string,
	storage: OwnerStorage,
	clear: () => Promise<void>
): Promise<boolean> {
	const owner = await storage.getItem(CACHE_OWNER_KEY).catch(() => null);
	const foreign = owner !== null && owner !== userId;
	if (foreign) {
		await clear();
	}
	if (owner !== userId) {
		await storage.setItem(CACHE_OWNER_KEY, userId);
	}
	return foreign;
}

/** Forget the owner (explicit sign-out, after the cache was cleared). */
export function releaseCacheOwner(storage: OwnerStorage): Promise<void> {
	return storage.removeItem(CACHE_OWNER_KEY).catch(() => undefined);
}

/* -------------------------------- the gate -------------------------------- */

export interface GateState {
	/** The persisted cache has been restored (or restoring failed). */
	restored: boolean;
	/**
	 * Account whose session is active AND owns the cache (undefined until the
	 * first check; null while signed out).
	 */
	verifiedUserId: string | null | undefined;
}

/** Nothing restored or verified yet (also the server-render snapshot). */
const INITIAL_GATE_STATE: GateState = Object.freeze({
	restored: false,
	verifiedUserId: undefined,
});

/** A tiny external store (for `useSyncExternalStore`). */
export function createSessionGate() {
	let state: GateState = INITIAL_GATE_STATE;
	const listeners = new Set<() => void>();
	const set = (patch: Partial<GateState>) => {
		const next = { ...state, ...patch };
		if (
			next.restored === state.restored &&
			next.verifiedUserId === state.verifiedUserId
		) {
			return;
		}
		state = next;
		for (const listener of listeners) {
			listener();
		}
	};
	return {
		getState: () => state,
		/**
		 * Snapshot for static/server rendering (the web export): always the
		 * initial, pending state — without it React throws "Missing
		 * getServerSnapshot" and the web build fails.
		 */
		getServerState: () => INITIAL_GATE_STATE,
		markRestored: () => set({ restored: true }),
		/**
		 * The verified account once the first session check is done (null:
		 * signed out), or null after `timeoutMs` without one.
		 */
		whenVerified(timeoutMs: number): Promise<string | null> {
			if (state.verifiedUserId !== undefined) {
				return Promise.resolve(state.verifiedUserId);
			}
			return new Promise((resolve) => {
				const done = (value: string | null) => {
					clearTimeout(timer);
					listeners.delete(check);
					resolve(value);
				};
				const check = () => {
					if (state.verifiedUserId !== undefined) {
						done(state.verifiedUserId);
					}
				};
				const timer = setTimeout(() => done(null), timeoutMs);
				listeners.add(check);
			});
		},
		setVerifiedUser: (verifiedUserId: string | null) => set({ verifiedUserId }),
		subscribe: (listener: () => void) => {
			listeners.add(listener);
			return () => {
				listeners.delete(listener);
			};
		},
	};
}

export type SessionGate = ReturnType<typeof createSessionGate>;

export type SessionStatus =
	| { status: "pending"; userId: null }
	| { status: "signedOut"; userId: null }
	| { status: "signedIn"; userId: string };

/**
 * What screens see. A session that is still loading (or whose cache owner is
 * not checked yet) is `pending` — neither signed in (no user queries yet) nor
 * signed out (no "Sign in" prompt flash on cold start / push-tap launches).
 */
export function sessionStatus(
	session: { isPending: boolean; userId: string | null },
	gate: GateState
): SessionStatus {
	if (session.userId !== null) {
		return gate.verifiedUserId === session.userId
			? { status: "signedIn", userId: session.userId }
			: { status: "pending", userId: null };
	}
	return session.isPending
		? { status: "pending", userId: null }
		: { status: "signedOut", userId: null };
}
