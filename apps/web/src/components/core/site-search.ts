// The site search's rules without React: when a query is long enough to send,
// and what of the answer is shown. `useSiteSearch` and its tests use these.
import type { SearchSection } from "./types";

/** Legacy navbar search: minimum 3 characters. */
export const SEARCH_MIN = 3;
/** The longest query the API takes. */
export const SEARCH_MAX = 64;

/** True once a (trimmed) query is long enough to send. */
export const searchReady = (query: string): boolean =>
	query.length >= SEARCH_MIN;

/**
 * The sections that have results, and how many results there are in all.
 * Nothing for a query too short to send, even while an older answer is held.
 */
export function searchResults(
	query: string,
	sections: readonly SearchSection[] | undefined
): { sections: SearchSection[]; total: number } {
	if (!searchReady(query)) {
		return { sections: [], total: 0 };
	}
	const filled = (sections ?? []).filter((s) => s.items.length > 0);
	return {
		sections: filled,
		total: filled.reduce((n, s) => n + s.items.length, 0),
	};
}
