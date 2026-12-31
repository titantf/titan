// The site search's rules without React: when a query is long enough to send,
// and what of the answer is shown. `useSiteSearch` and its tests use these.
import type { SearchSection } from "./types";

/** Two letters are a word here: "hp", "2f" (#819). The API asks as many. */
export const SEARCH_MIN = 2;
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

/** The titles of the sections that could not be searched (#5825). */
export const missedSections = (
	query: string,
	sections: readonly SearchSection[] | undefined
): string[] =>
	searchReady(query)
		? (sections ?? []).filter((s) => s.failed).map((s) => s.title)
		: [];
