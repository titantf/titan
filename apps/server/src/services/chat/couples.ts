// Weddings: couples leaderboard (legacy couples.php). Marriages and proposals
// come from the game (titan-chat's built-in weddings, #764, writers in
// weddings.ts); the website and the in-game `!couples` menu only read them.
import type { Couple, CouplesResponse } from "@hype/contracts/chat";
import type { CoupleSort } from "@hype/contracts/chat-lists";
import { MarriageModel } from "@hype/db";
import { type PageParams, pageResult } from "@hype/db/lib/pagination";

import {
	LIST_SEARCH_MAX_TIME_MS,
	rowWordsFilter,
	searchWords,
	underSearchCap,
} from "../core/list-search";
import { peopleByWord } from "../core/list-search-people";
import { cached, clearCache } from "../stats/cache";
import { type ChatAuthor, loadAuthors } from "./authors";
import type { ObjectId } from "./db";

export type CoupleDto = Couple<Date>;

export interface MarriageRow {
	_id: ObjectId;
	score: number;
	seconds?: number;
	since: Date;
	sourceSteamId: string;
	targetSteamId: string;
}

async function toDtos(
	rows: MarriageRow[],
	rankOf: (row: MarriageRow, index: number) => number
): Promise<CoupleDto[]> {
	const authors = await loadAuthors(
		rows.flatMap((r) => [r.sourceSteamId, r.targetSteamId])
	);
	return rows.map((r, i) => ({
		id: String(r._id),
		partners: [
			authors.get(r.sourceSteamId) as ChatAuthor,
			authors.get(r.targetSteamId) as ChatAuthor,
		],
		rank: rankOf(r, i),
		score: r.score,
		seconds: Math.floor(r.seconds ?? 0),
		since: r.since,
	}));
}

/** Where a couple keeps its partners' SteamIDs. */
const PARTNER_FIELDS = ["sourceSteamId", "targetSteamId"];

/** A couple's place on the whole leaderboard (score desc, then oldest id). */
export const rankOnBoard = async (row: MarriageRow): Promise<number> =>
	(await MarriageModel.countDocuments({
		$or: [
			{ score: { $gt: row.score } },
			{ _id: { $lt: row._id }, score: row.score },
		],
	}).maxTimeMS(LIST_SEARCH_MAX_TIME_MS)) + 1;

/**
 * Filter of couples where every word is in a partner's name or SteamID.
 * Names live on the profiles: the partners of every couple are matched by
 * id (index lookups), never with a regex over all profiles.
 */
async function couplesSearchFilter(
	words: readonly string[]
): Promise<Record<string, unknown>> {
	if (words.length === 0) {
		return {};
	}
	const [sources, targets] = await Promise.all([
		MarriageModel.distinct("sourceSteamId").maxTimeMS(LIST_SEARCH_MAX_TIME_MS),
		MarriageModel.distinct("targetSteamId").maxTimeMS(LIST_SEARCH_MAX_TIME_MS),
	]);
	const people = await peopleByWord(words, [...sources, ...targets], "steamId");
	return rowWordsFilter(words, {
		fields: PARTNER_FIELDS,
		people,
		peopleFields: PARTNER_FIELDS,
	});
}

/** Order of each sort: rank is the board order (index score -1, _id 1). */
export const COUPLE_ORDERS: Record<CoupleSort, Record<string, 1 | -1>> = {
	newest: { since: -1, _id: -1 },
	oldest: { since: 1, _id: 1 },
	rank: { score: -1, _id: 1 },
};

/**
 * Couples by score, highest first (legacy ORDER BY W.score DESC, 100 per
 * page), or newest or longest married first. `q` keeps couples with every
 * word in a partner's name or SteamID. Whatever the order or search, a
 * couple's rank stays its place on the whole board. A page past the end is
 * the last page, never an empty board.
 */
export async function listCouples(
	{ limit, page }: PageParams,
	q = "",
	sort: CoupleSort = "rank"
): Promise<CouplesResponse<Date>> {
	const words = searchWords(q);
	return await underSearchCap(words, async () => {
		const filter = await couplesSearchFilter(words);
		const total = await MarriageModel.countDocuments(filter).maxTimeMS(
			LIST_SEARCH_MAX_TIME_MS
		);
		const at = Math.min(page, Math.max(1, Math.ceil(total / limit)));
		const skip = (at - 1) * limit;
		const rows = await MarriageModel.find(filter)
			.sort(COUPLE_ORDERS[sort])
			.skip(skip)
			.limit(limit)
			.maxTimeMS(LIST_SEARCH_MAX_TIME_MS)
			.lean<MarriageRow[]>();
		// The plain board numbers its rows; any other view asks each couple's place.
		const onBoard = words.length === 0 && sort === "rank";
		const ranks = onBoard ? [] : await Promise.all(rows.map(rankOnBoard));
		const items = await toDtos(rows, (_, i) => ranks[i] ?? skip + i + 1);
		return pageResult(items, total, { limit, page: at });
	});
}

/**
 * How long a new couple can miss on its partners' profile pages: only on
 * another API process than the one the wedding came in on.
 */
const PARTNERS_TTL_MS = 30_000;
const PARTNERS_CACHE = "chat:couple-partners";

/** The SteamID of everybody who is married, from the two partner indexes. */
const marriedPlayers = (): Promise<Set<string>> =>
	cached(
		PARTNERS_CACHE,
		PARTNERS_TTL_MS,
		async () =>
			new Set(
				(
					await Promise.all([
						MarriageModel.distinct("sourceSteamId"),
						MarriageModel.distinct("targetSteamId"),
					])
				).flat()
			)
	);

/** After a wedding: both profiles show the couple at once. */
export const forgetMarriedPlayers = (): void => clearCache(PARTNERS_CACHE);

/**
 * `coupleOf` for a profile page. Every opened profile asks, and nearly nobody
 * is married, so a player who is not costs no read of the database.
 */
export const profileCouple = async (
	steamId: string
): Promise<CoupleDto | null> =>
	(await marriedPlayers()).has(steamId) ? await coupleOf(steamId) : null;

/** The marriage a player is part of, or null. */
export async function coupleOf(steamId: string): Promise<CoupleDto | null> {
	const row = await MarriageModel.findOne({
		$or: [{ sourceSteamId: steamId }, { targetSteamId: steamId }],
	}).lean<MarriageRow>();
	if (!row) {
		return null;
	}
	const rank = await rankOnBoard(row);
	const [dto] = await toDtos([row], () => rank);
	return dto ?? null;
}
