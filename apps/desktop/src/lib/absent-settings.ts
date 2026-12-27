// The new settings this launcher does not show: a portable launcher's, a
// second TF2's, notices while they are off (#2999). They lead nobody to a page
// where nothing new is to be found, but they were not seen: nothing goes to
// the account, the website still marks them, and a row that comes back later
// has its mark again after the next visit of its page.
// Storage is passed in, so it is bun-tested (absent-settings.test.ts).
import { cleanSeen, type SeenStorage } from "@hype/site/lib/new-badges/store";

const ABSENT_KEY = "titan:absent-settings";

export interface AbsentSettings {
	/** The ids of the marks without a row. The same array until it changes. */
	list: () => readonly string[];
	subscribe: (listener: () => void) => () => void;
	/** A page showed its rows: of its `marks`, only `absent` have none. */
	update: (marks: readonly string[], absent: readonly string[]) => void;
}

function readStored(storage: SeenStorage | null): string[] {
	try {
		return cleanSeen(JSON.parse(storage?.getItem(ABSENT_KEY) ?? "[]"));
	} catch {
		// Blocked storage or a broken value: every row counts as here.
		return [];
	}
}

export function createAbsentSettings(
	storage: SeenStorage | null
): AbsentSettings {
	let ids: readonly string[] = readStored(storage);
	const listeners = new Set<() => void>();
	return {
		list: () => ids,
		subscribe: (listener) => {
			listeners.add(listener);
			return () => {
				listeners.delete(listener);
			};
		},
		update: (marks, absent) => {
			const next = [...ids.filter((id) => !marks.includes(id)), ...absent];
			if (next.length === ids.length && next.every((id) => ids.includes(id))) {
				return;
			}
			ids = next;
			try {
				storage?.setItem(ABSENT_KEY, JSON.stringify(next));
			} catch {
				// Kept until the window closes.
			}
			for (const listener of listeners) {
				listener();
			}
		},
	};
}
