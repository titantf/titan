// Weddings: couples leaderboard (legacy couples.php). Marriages and proposals
// come from the game (the weddings plugin through titan-chat's game events,
// see `recordMarriage` below); the website only reads them.
import type { Couple, CouplesResponse } from "@hype/contracts/chat";
import type { CoupleSort } from "@hype/contracts/chat-lists";
import type { mongoose } from "@hype/db";
import { MarriageModel, MarriageProposalModel } from "@hype/db";
import type { PageParams } from "@hype/db/lib/pagination";
import { pageResult } from "@hype/db/lib/pagination";

import {
	LIST_SEARCH_MAX_TIME_MS,
	rowWordsFilter,
	searchWords,
	underSearchCap,
} from "../core/list-search";
import { peopleByWord } from "../core/list-search-people";
import type { ChatAuthor } from "./authors";
import { loadAuthors } from "./authors";
import type { ObjectId } from "./db";

export type CoupleDto = Couple<Date>;

interface MarriageRow {
	_id: ObjectId;
	score: number;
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
		since: r.since,
	}));
}

/** Where a couple keeps its partners' SteamIDs. */
const PARTNER_FIELDS = ["sourceSteamId", "targetSteamId"];

/** A couple's place on the whole leaderboard (score desc, then oldest id). */
const rankOnBoard = async (row: MarriageRow): Promise<number> =>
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
const COUPLE_ORDERS: Record<CoupleSort, Record<string, 1 | -1>> = {
	newest: { since: -1, _id: -1 },
	oldest: { since: 1, _id: 1 },
	rank: { score: -1, _id: 1 },
};

/**
 * Couples by score, highest first (legacy ORDER BY W.score DESC, 100 per
 * page), or newest or longest married first. `q` keeps couples with every
 * word in a partner's name or SteamID. Whatever the order or search, a
 * couple's rank stays its place on the whole board.
 */
export async function listCouples(
	{ limit, page, skip }: PageParams,
	q = "",
	sort: CoupleSort = "rank"
): Promise<CouplesResponse<Date>> {
	const words = searchWords(q);
	return await underSearchCap(words, async () => {
		const filter = await couplesSearchFilter(words);
		const [rows, total] = await Promise.all([
			MarriageModel.find(filter)
				.sort(COUPLE_ORDERS[sort])
				.skip(skip)
				.limit(limit)
				.maxTimeMS(LIST_SEARCH_MAX_TIME_MS)
				.lean<MarriageRow[]>(),
			MarriageModel.countDocuments(filter).maxTimeMS(LIST_SEARCH_MAX_TIME_MS),
		]);
		// The plain board numbers its rows; any other view asks each couple's place.
		const onBoard = words.length === 0 && sort === "rank";
		const ranks = onBoard ? [] : await Promise.all(rows.map(rankOnBoard));
		const items = await toDtos(rows, (_, i) => ranks[i] ?? skip + i + 1);
		return pageResult(items, total, { limit, page });
	});
}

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

/* ------------------------------ game plugin sync ----------------------------- */
// The weddings plugin (third-party, game/…/include/weddings.inc) still keeps its
// own MySQL tables; titan-chat relays its forwards as game events
// (`social.wedding`, `social.divorce`, `social.coupleScore`) and these writers
// keep `Marriage` — the only source of /couples and the profile couple card —
// in step with it.

interface PartnerRef {
	steamId: string;
	userId?: ObjectId | null;
}

type ClientSession = mongoose.ClientSession;
type Session = ClientSession | null | undefined;

function opts(session: Session): { session?: ClientSession } {
	return session ? { session } : {};
}

function involving(steamIds: string[]) {
	return {
		$or: [
			{ sourceSteamId: { $in: steamIds } },
			{ targetSteamId: { $in: steamIds } },
		],
	};
}

/**
 * Records a wedding: `proposer` becomes partner 1 (legacy source_id), the
 * accepter partner 2. A repeat for the same couple (either order) keeps the
 * existing row and its score; any other marriage of either player (a divorce
 * the site never heard of) and their open proposals are removed first, since
 * the plugin allows one marriage per player.
 */
export async function recordMarriage(input: {
	accepter: PartnerRef;
	proposer: PartnerRef;
	session?: Session;
	since: Date;
}): Promise<{ created: boolean }> {
	const { accepter, proposer, session, since } = input;
	const pair = [proposer.steamId, accepter.steamId];
	const existing = await MarriageModel.findOne(
		{
			$or: [
				{ sourceSteamId: proposer.steamId, targetSteamId: accepter.steamId },
				{ sourceSteamId: accepter.steamId, targetSteamId: proposer.steamId },
			],
		},
		{ _id: 1 },
		opts(session)
	).lean();
	await MarriageProposalModel.deleteMany(involving(pair), opts(session));
	if (existing) {
		return { created: false };
	}
	await MarriageModel.deleteMany(involving(pair), opts(session));
	await MarriageModel.create(
		[
			{
				score: 0,
				since,
				sourceSteamId: proposer.steamId,
				sourceUserId: proposer.userId ?? undefined,
				targetSteamId: accepter.steamId,
				targetUserId: accepter.userId ?? undefined,
			},
		],
		opts(session)
	);
	return { created: true };
}

/** Removes the marriage `steamId` is part of; false when none is recorded. */
export async function recordDivorce(
	steamId: string,
	session?: Session
): Promise<{ removed: boolean }> {
	const { deletedCount } = await MarriageModel.deleteMany(
		involving([steamId]),
		opts(session)
	);
	return { removed: deletedCount > 0 };
}

/**
 * Raises the couple score of `steamId`'s marriage to `score` (the plugin's
 * score only grows, so a stale or replayed report never lowers it).
 */
export async function recordCoupleScore(
	steamId: string,
	score: number,
	session?: Session
): Promise<{ updated: boolean }> {
	const { matchedCount } = await MarriageModel.updateOne(
		involving([steamId]),
		{ $max: { score } },
		opts(session)
	);
	return { updated: matchedCount > 0 };
}
