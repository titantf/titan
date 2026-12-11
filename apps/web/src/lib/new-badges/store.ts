// Which "New" badges this viewer has already opened: one list of badge ids.
// It lives in this browser's localStorage, and on the account when signed in
// (the `seenBadges` list of the viewer, see account.ts), so a badge that was
// opened once stays gone after a reload and on every device.
// React-free and storage is passed in, so it is bun-tested (store.test.ts).

/** localStorage key of the list (a JSON array of badge ids). */
export const SEEN_BADGES_KEY = "titan:seen-badges";

/** Longest list kept: far above the number of badges the site ever shows. */
const MAX_SEEN = 200;

/** A badge id: a short lowercase slug such as `arcade` or `titan-farm`. */
export const BADGE_ID_RE = /^[a-z0-9][a-z0-9-]{0,39}$/u;

export const isBadgeId = (value: unknown): value is string =>
	typeof value === "string" && BADGE_ID_RE.test(value);

/** A stored or received list, cleaned: valid ids only, each once. */
export function cleanSeen(value: unknown): string[] {
	if (!Array.isArray(value)) {
		return [];
	}
	return [...new Set(value.filter(isBadgeId))].slice(0, MAX_SEEN);
}

/** The part of `Storage` the store uses. */
export interface SeenStorage {
	getItem: (key: string) => string | null;
	setItem: (key: string, value: string) => void;
}

export interface SeenStore {
	/** Whether this viewer has opened the section of badge `id`. */
	has: (id: string) => boolean;
	/** The seen ids. The same array until the list changes. */
	list: () => readonly string[];
	/** Marks badges as seen. Answers the ids that were new. */
	mark: (ids: readonly string[]) => string[];
	/**
	 * Signed in: takes in the account's list, so what was opened on another
	 * device is gone here too. Answers the ids this browser has and the
	 * account lacks, for the caller to save on the account.
	 */
	mergeAccount: (accountIds: readonly string[]) => string[];
	/** Reads storage again (another tab wrote it). */
	reload: () => void;
	subscribe: (listener: () => void) => () => void;
}

function readStored(storage: SeenStorage | null): string[] {
	try {
		return cleanSeen(JSON.parse(storage?.getItem(SEEN_BADGES_KEY) ?? "[]"));
	} catch {
		// Blocked storage or a broken value: nothing seen yet.
		return [];
	}
}

/**
 * The store over `storage` (`null` when there is none, as on the server). When
 * storage refuses writes (private mode), the list still holds for this page.
 */
export function createSeenStore(storage: SeenStorage | null): SeenStore {
	let seen: readonly string[] = readStored(storage);
	const listeners = new Set<() => void>();

	const set = (next: readonly string[], persist: boolean) => {
		seen = next;
		if (persist) {
			try {
				storage?.setItem(SEEN_BADGES_KEY, JSON.stringify(next));
			} catch {
				// Kept in memory for this page view.
			}
		}
		for (const listener of listeners) {
			listener();
		}
	};

	const mark = (ids: readonly string[]) => {
		const added = cleanSeen(ids).filter((id) => !seen.includes(id));
		if (added.length > 0) {
			set([...seen, ...added].slice(-MAX_SEEN), true);
		}
		return added;
	};

	return {
		has: (id) => seen.includes(id),
		list: () => seen,
		mark,
		mergeAccount: (accountIds) => {
			const account = cleanSeen(accountIds);
			mark(account);
			return seen.filter((id) => !account.includes(id));
		},
		reload: () => {
			const stored = readStored(storage);
			// Seen is never taken back: ids held only in memory stay.
			const next = [...new Set([...stored, ...seen])];
			if (next.length !== seen.length) {
				set(next, false);
			}
		},
		subscribe: (listener) => {
			listeners.add(listener);
			return () => {
				listeners.delete(listener);
			};
		},
	};
}
