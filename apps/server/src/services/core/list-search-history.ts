// Search, order and position of a numbered game history (Break the Safe,
// lotteries): lists that grow forever, so a search must stay on indexes. A
// word finds a round through its players (by display name or SteamID,
// matched with `peopleByWord`) or, as "123" or "#123", its round number. The
// players to match come from a distinct over the indexed player fields: one
// index key per player who ever won, never a scan of the rounds, and the
// rounds are then fetched by `$in` on those same indexed fields.
import type { HistorySort } from "@hype/contracts/casino-history";
import { mongoose } from "@hype/db";
import { cursorFilter, cursorPage } from "@hype/db/lib/pagination";

import { LIST_SEARCH_MAX_TIME_MS, rowWordsFilter } from "./list-search";
import { peopleByWord } from "./list-search-people";

/** A model whose player fields can be listed (`Model.distinct`). */
export interface DistinctSource {
	distinct: (field: string) => {
		maxTimeMS: (ms: number) => PromiseLike<unknown[]>;
	};
}

const ROUND_NUMBER_RE = /^#?(\d{1,10})$/;

/**
 * Mongo filter: every word names a player of the round (through any of
 * `players`, user id fields with an index starting with them) or is the
 * round's `number`. {} for no words.
 */
export async function historySearchFilter(
	source: DistinctSource,
	words: readonly string[],
	{
		players,
		number,
		findable,
	}: {
		/** Keeps the players a search may find; without it, all of them. */
		findable?: (
			ids: mongoose.Types.ObjectId[]
		) => Promise<mongoose.Types.ObjectId[]>;
		number: string;
		players: readonly string[];
	}
): Promise<Record<string, unknown>> {
	if (words.length === 0) {
		return {};
	}
	const ids = (
		await Promise.all(
			players.map((field) =>
				source.distinct(field).maxTimeMS(LIST_SEARCH_MAX_TIME_MS)
			)
		)
	)
		.flat()
		.filter((id) => id instanceof mongoose.Types.ObjectId);
	const people = await peopleByWord(
		words,
		findable ? await findable(ids) : ids,
		"userId"
	);
	return {
		$and: words.map((word, i) => {
			const byPlayer = rowWordsFilter([word], {
				fields: [],
				people: [people[i] ?? []],
				peopleFields: players,
			});
			const round = ROUND_NUMBER_RE.exec(word)?.[1];
			return round === undefined
				? byPlayer
				: { $or: [byPlayer, { [number]: Number(round) }] };
		}),
	};
}

/** Sort, cursor filter and next cursor of a history in `sort` order. */
export function historyOrder(
	sort: HistorySort,
	cursor: string | undefined,
	field = "number"
) {
	const direction = sort === "oldest" ? 1 : -1;
	return {
		cursor: cursorFilter(cursor, field, direction),
		page: <D extends { _id: mongoose.Types.ObjectId }>(
			docs: D[],
			limit: number,
			value: (doc: D) => number
		) => cursorPage(docs, limit, (d) => ({ id: d._id, v: value(d) })),
		sort: [
			[field, direction],
			["_id", direction],
		] as [string, 1 | -1][],
	};
}
