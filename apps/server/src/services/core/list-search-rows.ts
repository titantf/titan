// List search over staff lists whose rows hold text, a number staff quote
// ("Ticket #1042", "Invoice #88") and a player (ticket author, sponsor,
// payer), in numbered pages. Each word must appear in one of the text
// fields, in the number written out, or in the name or SteamID of the row's
// player (`rowWordsFilter` of list-search.ts). Same rule as every list
// search: only where the rest of the filter already bounds the scan, under
// the search cap.
import type { mongoose } from "@hype/db";

import {
	allOf,
	LIST_SEARCH_MAX_TIME_MS,
	rowWordsFilter,
	underSearchCap,
} from "./list-search";
import type { PersonKey } from "./list-search-people";
import { peopleByWord } from "./list-search-people";

/**
 * For each word, the players of the rows `base` selects (their `field`, a
 * user id or SteamID) whose name or SteamID holds it. No query for no words.
 */
export async function peopleOfRows(
	words: readonly string[],
	// biome-ignore lint/suspicious/noExplicitAny: any collection with a player field
	model: mongoose.Model<any>,
	field: string,
	base: Record<string, unknown>,
	by: PersonKey
): Promise<unknown[][]> {
	if (words.length === 0) {
		return [];
	}
	const ids: unknown[] = await model
		.distinct(field, base)
		.maxTimeMS(LIST_SEARCH_MAX_TIME_MS);
	return await peopleByWord(
		words,
		ids.filter((id) => id !== null && id !== undefined).map(String),
		by
	);
}

/** A numbered page of a staff list: sort, rows skipped, page size. */
export interface RowsPage {
	limit: number;
	projection?: Record<string, 0 | 1>;
	skip: number;
	sort: Record<string, 1 | -1>;
}

/** Where the words may appear, with the player field resolved by this module. */
export interface RowsSearch {
	fields: readonly string[];
	numberField?: string | undefined;
	/** The row's player: its field and whether it holds a user id or SteamID. */
	person?: { by: PersonKey; field: string };
}

/**
 * One numbered page of the rows `base` selects that hold every word, and how
 * many match in all, under the search cap and time limit. Without words it is
 * the plain page of `base`.
 */
export async function findRowsPage<T>(
	// biome-ignore lint/suspicious/noExplicitAny: any collection
	model: mongoose.Model<any>,
	base: Record<string, unknown>,
	words: readonly string[],
	search: RowsSearch,
	page: RowsPage
): Promise<[T[], number]> {
	return await underSearchCap(words, async () => {
		const people = search.person
			? await peopleOfRows(
					words,
					model,
					search.person.field,
					base,
					search.person.by
				)
			: [];
		const filter = allOf(
			base,
			rowWordsFilter(words, {
				fields: search.fields,
				numberField: search.numberField,
				people,
				peopleFields: search.person ? [search.person.field] : [],
			})
		);
		return await Promise.all([
			model
				.find(filter, page.projection)
				.sort(page.sort)
				.skip(page.skip)
				.limit(page.limit)
				.maxTimeMS(LIST_SEARCH_MAX_TIME_MS)
				.lean<T[]>(),
			model.countDocuments(filter).maxTimeMS(LIST_SEARCH_MAX_TIME_MS),
		]);
	});
}
