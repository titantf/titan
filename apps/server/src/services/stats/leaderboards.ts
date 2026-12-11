// Profile-based leaderboards: overall (leaderboards.php), countries
// (countries.php) and dodgeball league (dbl.php). Activity and casino boards
// live in ./activity-leaderboard and ./casino-leaderboard.
import { regionOfCountry } from "@hype/contracts/player-regions";
import type {
	CountryRow,
	DodgeballRow,
	OverallRow,
} from "@hype/contracts/stats";
import type { mongoose } from "@hype/db";
import { ProfileModel } from "@hype/db";

import { countryCode, countryName, isUnknownCountry } from "./countries";
import { calculateLevel, kdr } from "./formulas";
import { globalRankIndex } from "./global-rank";
import type { ProfileLean } from "./player-ref";
import {
	addNameTags,
	PLAYER_PROJECTION,
	playerRef,
	stat,
	topProfilesByScore,
} from "./player-ref";
import type { Scope } from "./scope";
import { GLOBAL_SCOPE, scopeFilter } from "./scope";

/* --------------------------------- overall -------------------------------- */

/**
 * Top players by score (legacy: top 10, ORDER BY score DESC). In a region or
 * country `scope` the ranks run from 1 inside it and each row also carries
 * its place on the Global board (`globalRank`).
 */
export async function overallLeaderboard(
	limit = 10,
	scope: Scope = GLOBAL_SCOPE
): Promise<OverallRow[]> {
	const [profiles, globalRanks] = await Promise.all([
		topProfilesByScore(
			limit,
			{ country: 1, credits: 1, gems: 1, score: 1, stats: 1 },
			scopeFilter(scope)
		),
		scope.kind === "global" ? null : globalRankIndex(),
	]);
	const rows = profiles.map((p, i): OverallRow => {
		const kills = stat(p, "kills");
		const deaths = stat(p, "deaths");
		return {
			assists: stat(p, "assists"),
			battlepassKillingCamp: stat(p, "battlepassKillingCamp"),
			battlepassTourOfDestruction: stat(p, "battlepassTourOfDestruction"),
			country: { code: countryCode(p.country), name: countryName(p.country) },
			credits: p.credits ?? 0,
			deaths,
			gems: p.gems ?? 0,
			...(globalRanks
				? { globalRank: globalRanks.get(String(p._id)) ?? null }
				: {}),
			kdr: kdr(kills, deaths),
			kills,
			level: calculateLevel(p.score ?? 0),
			player: playerRef(p),
			questsCompleted: stat(p, "questsCompleted"),
			rank: i + 1,
			roundsWon: stat(p, "roundsWon"),
			score: p.score ?? 0,
		};
	});
	await addNameTags(
		rows.map((r, i) => ({ player: r.player, profile: profiles[i] }))
	);
	return rows;
}

/* -------------------------------- dodgeball ------------------------------- */

/**
 * Dodgeball League (dbl.php): top 25 by season-1 skill rating. Speeds are MPH.
 * A region or country `scope` reads the {country, stats.srDodgeball, _id}
 * index (packages/db models/stats-boards.ts).
 */
export async function dodgeballLeaderboard(
	limit = 25,
	scope: Scope = GLOBAL_SCOPE
): Promise<DodgeballRow[]> {
	// `$gt: 0` is the partial indexes' filter: without it the planner cannot
	// use {stats.srDodgeball, _id} and sorts every profile.
	const profiles = await ProfileModel.find({
		...scopeFilter(scope),
		"stats.srDodgeball": { $gt: 0 },
	})
		.sort([
			["stats.srDodgeball", -1],
			["_id", 1],
		])
		.limit(limit)
		.select({ ...PLAYER_PROJECTION, stats: 1 })
		.lean<ProfileLean[]>();
	const rows = profiles.map(
		(p, i): DodgeballRow => ({
			player: playerRef(p),
			rank: i + 1,
			s1: {
				skillRating: stat(p, "srDodgeball"),
				topSpeed: stat(p, "speedDodgeball"),
			},
			s2: {
				seasonHigh: stat(p, "shDodgeballS2"),
				skillRating: stat(p, "srDodgeballS2"),
				topSpeed: stat(p, "speedDodgeballS2"),
			},
		})
	);
	await addNameTags(
		rows.map((r, i) => ({ player: r.player, profile: profiles[i] }))
	);
	return rows;
}

/* -------------------------------- countries ------------------------------- */

const COUNTRY_SUMS = {
	assists: "$stats.assists",
	battlepassKillingCamp: "$stats.battlepassKillingCamp",
	credits: "$credits",
	deaths: "$stats.deaths",
	gems: "$gems",
	kills: "$stats.kills",
	questsCompleted: "$stats.questsCompleted",
	roundsWon: "$stats.roundsWon",
	score: "$score",
} as const;
type CountrySumKey = keyof typeof COUNTRY_SUMS;

/** A group's best player: [score, profile _id] (score desc, _id asc). */
type TopOfGroup = [number | null, mongoose.Types.ObjectId];
type CountryGroup = { _id: string; players: number; top: TopOfGroup } & Record<
	CountrySumKey,
	number
>;
type MergedCountry = {
	code: string | null;
	name: string;
	players: number;
	top: TopOfGroup;
} & Record<CountrySumKey, number>;

/** The board order between two best players: more XP first, then the lower _id. */
const beats = (a: TopOfGroup, b: TopOfGroup): boolean =>
	(a[0] ?? 0) > (b[0] ?? 0) ||
	((a[0] ?? 0) === (b[0] ?? 0) && String(a[1]) < String(b[1]));

/** One stored `country` value per group, merged into one row per country. */
function mergeCountryGroups(groups: CountryGroup[]): MergedCountry[] {
	const merged = new Map<string, MergedCountry>();
	for (const g of groups) {
		if (isUnknownCountry(g._id)) {
			continue;
		}
		const code = countryCode(g._id);
		const key = code ?? `name:${g._id.trim().toLowerCase()}`;
		const row = merged.get(key) ?? {
			assists: 0,
			battlepassKillingCamp: 0,
			code,
			credits: 0,
			deaths: 0,
			gems: 0,
			kills: 0,
			name: countryName(g._id),
			players: 0,
			questsCompleted: 0,
			roundsWon: 0,
			score: 0,
			top: g.top,
		};
		row.players += g.players;
		if (beats(g.top, row.top)) {
			row.top = g.top;
		}
		for (const k of Object.keys(COUNTRY_SUMS) as CountrySumKey[]) {
			row[k] += g[k] ?? 0;
		}
		merged.set(key, row);
	}
	return [...merged.values()];
}

/**
 * Country leaderboard (countries.php): sums of user stats per country, ordered
 * by total score, with the average XP and the best player of each country.
 * Legacy names and new ISO2 codes are merged into one row. One pass over the
 * profiles: callers cache it (./standings `countryStandings`).
 */
export async function countryLeaderboard(): Promise<CountryRow[]> {
	const groups = await ProfileModel.aggregate<CountryGroup>([
		{
			$group: {
				_id: "$country",
				players: { $sum: 1 },
				top: {
					$top: {
						output: ["$score", "$_id"],
						sortBy: { score: -1, _id: 1 },
					},
				},
				...Object.fromEntries(
					Object.entries(COUNTRY_SUMS).map(([k, path]) => [
						k,
						{ $sum: { $ifNull: [path, 0] } },
					])
				),
			},
		},
	]);
	const merged = mergeCountryGroups(groups);
	// One read for the best players' cards (at most one per country).
	const tops = await ProfileModel.find({
		_id: { $in: merged.map((r) => r.top[1]) },
	})
		.select({ ...PLAYER_PROJECTION, score: 1 })
		.lean<ProfileLean[]>();
	const topById = new Map(tops.map((p) => [String(p._id), p]));
	return merged
		.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
		.map(({ top, ...r }, i) => {
			const best = topById.get(String(top[1]));
			return {
				...r,
				averageScore: r.players > 0 ? Math.round(r.score / r.players) : 0,
				kdr: kdr(r.kills, r.deaths),
				level: calculateLevel(r.score),
				rank: i + 1,
				region: regionOfCountry(r.code),
				topPlayer: best
					? { player: playerRef(best), score: best.score ?? 0 }
					: null,
			};
		});
}
