// Every player's XP as one small table in memory, for "where does this player
// stand" (profile pages, GET /leaderboards/me, `social.rank` in game).
//
// Counting `score >= mine` walks up to every key of the score index. With
// hundreds of thousands of players and a crawler reading thousands of profiles
// in a few minutes, those counts kept every database core busy until the API
// ran out of memory (titan#1481). The table is one covered index read every few
// minutes however many profiles are viewed; a place is then a binary search.
import { ProfileModel } from "@hype/db";

import { cached, STALE_MS } from "./cache";
import { countryCode, isUnknownCountry } from "./countries";

/** How long a table is used before the next one is read in the background. */
export const RANK_TABLE_TTL_MS = 5 * 60_000;
/** A site with fewer players counts in the database: exact, and cheap there. */
export const RANK_TABLE_MIN_PLAYERS = 20_000;
/** Each country's XP totals come in this many parts, of about equal size. */
const RANK_TABLE_PARTS = 8;
/** Parts per reply. The API answers other requests between two replies. */
const RANK_TABLE_BATCH = 50;

/** The players of one group (everyone, a country), by XP. */
interface Ladder {
	/** `atLeast[i]`: players with `scores[i]` XP or more. */
	atLeast: Uint32Array;
	/** The different XP totals, highest first. */
	scores: Float64Array;
	total: number;
}

export interface RankTable {
	/** By `countryKey`. */
	countries: Map<string, Ladder>;
	everyone: Ladder;
}

/**
 * The group of a stored `Profile.country`: its ISO2 code, or the value itself
 * for a legacy name outside the site's list. `null` = no country.
 */
export function countryKey(stored: string | null | undefined): string | null {
	const code = countryCode(stored);
	if (code || !stored || isUnknownCountry(stored)) {
		return code;
	}
	return stored;
}

/** Some XP totals of a country, and how many players have each of them. */
interface Part {
	players: number[];
	scores: number[];
}

/** One ladder of `parts`, which may hold the same total more than once. */
function ladderOf(parts: readonly Part[]): Ladder {
	const all = new Float64Array(
		parts.reduce((sum, part) => sum + part.scores.length, 0)
	);
	let end = 0;
	for (const part of parts) {
		all.set(part.scores, end);
		end += part.scores.length;
	}
	all.sort().reverse();
	// Each total once, moved to the front.
	let size = 0;
	for (const score of all) {
		if (size === 0 || all[size - 1] !== score) {
			all[size] = score;
			size += 1;
		}
	}
	const atLeast = new Uint32Array(size);
	const ladder: Ladder = { atLeast, scores: all.slice(0, size), total: 0 };
	for (const { players, scores } of parts) {
		for (let i = 0; i < scores.length; i += 1) {
			const at = totalsAtLeast(ladder, scores[i] ?? 0) - 1;
			atLeast[at] = (atLeast[at] ?? 0) + (players[i] ?? 0);
		}
	}
	for (let i = 0; i < size; i += 1) {
		ladder.total += atLeast[i] ?? 0;
		atLeast[i] = ladder.total;
	}
	return ladder;
}

/** How many of the different XP totals of `ladder` are `score` or more. */
function totalsAtLeast(ladder: Ladder, score: number): number {
	let low = 0;
	let high = ladder.scores.length;
	while (low < high) {
		const mid = Math.floor((low + high) / 2);
		if ((ladder.scores[mid] ?? 0) >= score) {
			low = mid + 1;
		} else {
			high = mid;
		}
	}
	return low;
}

/** Players of `ladder` with `score` XP or more (level players share a place). */
export function playersAtLeast(
	ladder: Ladder | undefined,
	score: number
): number {
	const totals = ladder ? totalsAtLeast(ladder, score) : 0;
	return totals === 0 ? 0 : (ladder?.atLeast[totals - 1] ?? 0);
}

/**
 * 1 for a player `ladder` does not have at `score`, else 0. The table is a few
 * minutes old: a player who won XP since then is still in it at the old total,
 * so the players at or above them do not include them yet (#2915).
 */
export function notCountedYet(
	ladder: Ladder | undefined,
	score: number
): number {
	const totals = ladder ? totalsAtLeast(ladder, score) : 0;
	return totals > 0 && ladder?.scores[totals - 1] === score ? 0 : 1;
}

/** Place and size of a group for a player of that group with `score` XP. */
export function placeIn(
	ladder: Ladder | undefined,
	score: number
): { rank: number; total: number } {
	const rank = playersAtLeast(ladder, score) + notCountedYet(ladder, score);
	return { rank, total: Math.max(rank, ladder?.total ?? 0) };
}

/**
 * Reads the table: the {country, score, _id} index only, no documents.
 *
 * The batch size must be an option of the aggregate. `.cursor({ batchSize })`
 * reaches the first reply only: the second then held all other 259,000 rows
 * (15 MB), and the API answered nobody while it read them (titan#2032).
 *
 * The totals come as lists of numbers. One row per total made 265,000 objects
 * every five minutes, and the memory rose by about 200 MB each time (#5724).
 */
export async function loadRankTable(
	batchSize = RANK_TABLE_BATCH
): Promise<RankTable> {
	const everyone: Part[] = [];
	const countries = new Map<string, Part[]>();
	const rows = ProfileModel.aggregate([
		{ $sort: { country: 1, score: -1 } },
		{ $group: { _id: { c: "$country", s: "$score" }, n: { $sum: 1 } } },
		{
			$group: {
				_id: {
					c: "$_id.c",
					// XP can be a fraction. Null: no number, a player without XP.
					part: {
						$cond: [
							{ $isNumber: "$_id.s" },
							{ $mod: [{ $floor: "$_id.s" }, RANK_TABLE_PARTS] },
							null,
						],
					},
				},
				players: { $push: "$n" },
				scores: { $push: "$_id.s" },
			},
		},
	])
		.allowDiskUse(true)
		.option({ batchSize })
		.cursor<Part & { _id: { c?: string | null; part: number | null } }>();
	for await (const { _id, players, scores } of rows) {
		if (_id.part === null) {
			continue;
		}
		const part: Part = { players, scores };
		everyone.push(part);
		const key = countryKey(_id.c);
		if (key !== null) {
			const parts = countries.get(key) ?? [];
			countries.set(key, parts);
			parts.push(part);
		}
	}
	return {
		countries: new Map(
			[...countries].map(([key, parts]) => [key, ladderOf(parts)])
		),
		everyone: ladderOf(everyone),
	};
}

/** The shared table; `null` on a site small enough to count in the database. */
export function rankTable(): Promise<RankTable | null> {
	return cached(
		"stats:rank-table",
		RANK_TABLE_TTL_MS,
		async () =>
			(await ProfileModel.estimatedDocumentCount()) < RANK_TABLE_MIN_PLAYERS
				? null
				: await loadRankTable(),
		STALE_MS
	);
}
