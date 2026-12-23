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

function ladderOf(counts: Map<number, number>): Ladder {
	const scores = Float64Array.from(counts.keys()).sort().reverse();
	const atLeast = new Uint32Array(scores.length);
	let total = 0;
	for (const [i, score] of scores.entries()) {
		total += counts.get(score) ?? 0;
		atLeast[i] = total;
	}
	return { atLeast, scores, total };
}

/** Players of `ladder` with `score` XP or more (level players share a place). */
export function playersAtLeast(
	ladder: Ladder | undefined,
	score: number
): number {
	if (!ladder) {
		return 0;
	}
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
	return low === 0 ? 0 : (ladder.atLeast[low - 1] ?? 0);
}

/**
 * Place and size of a group for a player with `score` XP. The table is a few
 * minutes old, so a player who just passed everyone is first, not zeroth.
 */
export function placeIn(
	ladder: Ladder | undefined,
	score: number
): { rank: number; total: number } {
	const rank = Math.max(1, playersAtLeast(ladder, score));
	return { rank, total: Math.max(rank, ladder?.total ?? 0) };
}

const add = (counts: Map<number, number>, score: number, n: number) =>
	counts.set(score, (counts.get(score) ?? 0) + n);

/** Reads the table: the {country, score, _id} index only, no documents. */
export async function loadRankTable(): Promise<RankTable> {
	const everyone = new Map<number, number>();
	const countries = new Map<string, Map<number, number>>();
	const keys = new Map<string, string | null>();
	const rows = ProfileModel.aggregate([
		{ $sort: { country: 1, score: -1 } },
		{ $group: { _id: { c: "$country", s: "$score" }, n: { $sum: 1 } } },
	])
		.allowDiskUse(true)
		.cursor<{ _id: { c?: string | null; s?: number | null }; n: number }>({
			batchSize: 5000,
		});
	for await (const { _id, n } of rows) {
		if (typeof _id.s !== "number") {
			continue;
		}
		add(everyone, _id.s, n);
		const stored = _id.c ?? "";
		let key = keys.get(stored);
		if (key === undefined) {
			key = countryKey(stored);
			keys.set(stored, key);
		}
		if (key !== null) {
			const counts = countries.get(key) ?? new Map<number, number>();
			countries.set(key, counts);
			add(counts, _id.s, n);
		}
	}
	return {
		countries: new Map(
			[...countries].map(([key, counts]) => [key, ladderOf(counts)])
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
