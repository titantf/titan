// Map ratings: 1 to 5 stars, one per player and map, changeable, only after
// MAP_RATING_MIN_MINUTES of recorded play on the map (official servers'
// `maps.playtime`, summed across visits). The server decides from its own
// numbers; the website route and the game event share `rateMap`.
import { MapEntryModel, MapRatingModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import type { MapPromptChoice } from "@hype/game-contract";
import { MAP_RATING_MIN_SECONDS } from "@hype/game-contract";
import type { ClientSession } from "mongoose";

import { playerSecondsOn } from "./ingest";
import { mapKey, opts } from "./keys";

export interface RatingTotals {
	average: number;
	count: number;
	distribution: [number, number, number, number, number];
}

export const EMPTY_RATING: RatingTotals = {
	average: 0,
	count: 0,
	distribution: [0, 0, 0, 0, 0],
};

/** Minutes still needed before the player may rate (0 when allowed). */
export const minutesToRate = (seconds: number): number =>
	Math.max(0, Math.ceil((MAP_RATING_MIN_SECONDS - seconds) / 60));

/** Totals as served (average with two decimals). */
export function ratingTotals(
	rating:
		| {
				count?: number | null;
				distribution?: number[] | null;
				sum?: number | null;
		  }
		| null
		| undefined
): RatingTotals {
	const count = rating?.count ?? 0;
	if (count <= 0) {
		return EMPTY_RATING;
	}
	const d = rating?.distribution ?? [];
	return {
		average: Math.round(((rating?.sum ?? 0) / count) * 100) / 100,
		count,
		distribution: [d[0] ?? 0, d[1] ?? 0, d[2] ?? 0, d[3] ?? 0, d[4] ?? 0],
	};
}

async function totalsOf(map: string, session: ClientSession | null) {
	const entry = await MapEntryModel.findOne(
		{ name: mapKey(map) },
		{ rating: 1 },
		opts(session)
	).lean();
	return ratingTotals(entry?.rating);
}

export type RateOutcome = "rated" | "too-early" | "not-counted";

export interface RateResult extends RatingTotals {
	minutesToRate: number;
	outcome: RateOutcome;
	stars: number | null;
}

/**
 * Store a player's stars for a map (one row per player and map) and keep
 * the map's totals in the same transaction. Too little play: nothing is
 * stored. Joins the caller's transaction (game event) or opens one.
 */
export function rateMap(
	input: {
		at: Date;
		map: string;
		source: "web" | "game";
		stars: number;
		steamId: string;
		userId?: unknown;
	},
	session: ClientSession | null = null
): Promise<RateResult> {
	const mapName = mapKey(input.map);
	return withTransaction(
		async (s) => {
			const seconds = await playerSecondsOn(mapName, input.steamId, s);
			const existing = await MapRatingModel.findOne(
				{ mapName, steamId: input.steamId },
				{ stars: 1 },
				{ session: s }
			).lean<{ stars: number | null }>();
			if (seconds < MAP_RATING_MIN_SECONDS) {
				return {
					...(await totalsOf(mapName, s)),
					minutesToRate: minutesToRate(seconds),
					outcome: "too-early" as const,
					stars: existing?.stars ?? null,
				};
			}
			const old = existing?.stars ?? null;
			await MapRatingModel.updateOne(
				{ mapName, steamId: input.steamId },
				{
					$set: {
						ratedAt: input.at,
						source: input.source,
						stars: input.stars,
						...(input.userId ? { userId: input.userId } : {}),
					},
				},
				{ session: s, upsert: true }
			);
			if (old !== input.stars) {
				const inc: Record<string, number> = {
					[`rating.distribution.${input.stars - 1}`]: 1,
					"rating.sum": input.stars - (old ?? 0),
				};
				if (old === null) {
					inc["rating.count"] = 1;
				} else {
					inc[`rating.distribution.${old - 1}`] = -1;
				}
				await MapEntryModel.updateOne(
					{ name: mapName },
					{ $inc: inc },
					{ session: s }
				);
			}
			return {
				...(await totalsOf(mapName, s)),
				minutesToRate: 0,
				outcome: "rated" as const,
				stars: input.stars,
			};
		},
		session ? { session } : {}
	);
}

/** The menu answer (`later`, `never`, `ask`); the newest by `at` wins. */
export async function setRatePrompt(
	input: { at: Date; choice: MapPromptChoice; map: string; steamId: string },
	session: ClientSession | null
): Promise<boolean> {
	const mapName = mapKey(input.map);
	const res = await MapRatingModel.updateOne(
		{
			$or: [{ promptAt: null }, { promptAt: { $lt: input.at } }],
			mapName,
			steamId: input.steamId,
		},
		{ $set: { prompt: input.choice, promptAt: input.at } },
		opts(session)
	);
	if (res.matchedCount > 0) {
		return true;
	}
	// No row yet (or a newer answer exists): insert only when there is none.
	const exists = await MapRatingModel.exists({
		mapName,
		steamId: input.steamId,
	}).session(session ?? null);
	if (exists) {
		return false;
	}
	await MapRatingModel.create(
		[
			{
				mapName,
				prompt: input.choice,
				promptAt: input.at,
				steamId: input.steamId,
			},
		],
		opts(session)
	);
	return true;
}

/** What the in-game menu needs to know about one player on one map. */
export async function ratingStatus(map: string, steamId: string) {
	const mapName = mapKey(map);
	const [seconds, row, totals] = await Promise.all([
		playerSecondsOn(mapName, steamId, null),
		MapRatingModel.findOne({ mapName, steamId }, { prompt: 1, stars: 1 }).lean<{
			prompt?: MapPromptChoice;
			stars?: number | null;
		}>(),
		totalsOf(mapName, null),
	]);
	const toRate = minutesToRate(seconds);
	return {
		average: totals.average,
		canRate: toRate === 0,
		count: totals.count,
		map: mapName,
		minutesToRate: toRate,
		prompt: row?.prompt ?? "ask",
		secondsPlayed: Math.floor(seconds),
		stars: row?.stars ?? null,
		steamId,
	};
}
