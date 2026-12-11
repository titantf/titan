// Text search inside one list page (blog, patch notes, LFG, couples, …), the
// rules in @hype/contracts/search-words: every word must appear, in any order,
// in one of the given fields; case does not matter and part of a word counts.
// A word may also be a number staff and players quote ("#1042") or name a
// player on the row (see list-search-people.ts for how the players of a word
// are found). A case-insensitive regex cannot use an index range, so use it
// only where the rest of the filter already bounds the scan (a small
// collection, one player's rows, one page of a status) and always under the
// search cap: `.maxTimeMS(LIST_SEARCH_MAX_TIME_MS)` and `underSearchCap`.
import { hasAllWords } from "@hype/contracts/search-words";
import { escapeRegex } from "@hype/db/lib/text";

import { numberHolds, numberWord } from "./list-search-number";
import { SEARCH_MAX_TIME_MS, withSearchSlot } from "./text-search";

export { hasAllWords, searchWords } from "@hype/contracts/search-words";

/** Per query time cap of a list search. */
export const LIST_SEARCH_MAX_TIME_MS = SEARCH_MAX_TIME_MS * 4;

/** Where the words of a list search may appear on a row. */
export interface RowSearch {
	/** Text fields, matched case-insensitively, part of a word counts. */
	fields: readonly string[];
	/** Number field: a word of digits ("12" or "#12") inside the number. */
	numberField?: string | undefined;
	/** For each word, the players naming it (`peopleByWord`, same order). */
	people?: readonly (readonly unknown[])[];
	/** Fields of the row holding a player (`userId`, `sellerId`, …). */
	peopleFields?: readonly string[];
}

/**
 * Mongo filter: every word in a text field, in the number written out, or
 * naming one of the row's players ({} for no words).
 */
export function rowWordsFilter(
	words: readonly string[],
	search: RowSearch
): Record<string, unknown> {
	if (words.length === 0) {
		return {};
	}
	return {
		$and: words.map((word, i) => {
			const re = { $options: "i", $regex: escapeRegex(word) };
			const digits = search.numberField ? numberWord(word) : null;
			const ids = search.people?.[i] ?? [];
			const or = [
				...search.fields.map((field) => ({ [field]: re })),
				...(search.numberField && digits
					? [numberHolds(search.numberField, digits)]
					: []),
				...(ids.length > 0
					? (search.peopleFields ?? []).map((field) => ({
							[field]: { $in: ids },
						}))
					: []),
			];
			// Mongo refuses an empty $or: a word nothing can hold matches no row.
			return or.length > 0 ? { $or: or } : { _id: { $exists: false } };
		}),
	};
}

/** Mongo filter: each word in at least one of `fields` ({} for no words). */
export const wordsFilter = (
	words: readonly string[],
	fields: readonly string[]
): Record<string, unknown> => rowWordsFilter(words, { fields });

/** Runs a list read; a search also takes one of the capped search slots. */
export const underSearchCap = <T>(
	words: readonly string[],
	load: () => Promise<T>
): Promise<T> => (words.length > 0 ? withSearchSlot(load) : load());

/** Rows whose title holds every word first; each group keeps its order. */
export function titleHitsFirst<R>(
	rows: readonly R[],
	titleOf: (row: R) => string,
	words: readonly string[]
): R[] {
	const inTitle = rows.filter((r) => hasAllWords(titleOf(r), words));
	const rest = rows.filter((r) => !hasAllWords(titleOf(r), words));
	return [...inTitle, ...rest];
}

/** The non-empty filters joined with `$and` ({} when there are none). */
export function allOf(
	...filters: Record<string, unknown>[]
): Record<string, unknown> {
	const parts = filters.filter((f) => Object.keys(f).length > 0);
	if (parts.length === 0) {
		return {};
	}
	return parts.length === 1 ? (parts[0] ?? {}) : { $and: parts };
}
