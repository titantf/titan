// Where one player stands: overall, in their region and in their country.
// Used by the profile view (social) and by GET /stats/leaderboards/me.
import {
	countriesOfRegion,
	type PlayerRegion,
	regionOfCountry,
} from "@hype/contracts/player-regions";
import type {
	PlayerStanding,
	RankOf,
	RegionRef,
} from "@hype/contracts/stats-regions";
import { ProfileModel } from "@hype/db";

import { cached } from "./cache";
import {
	countryCode,
	countryName,
	countryStoredValues,
	isUnknownCountry,
} from "./countries";
import {
	countryKey,
	notCountedYet,
	placeIn,
	playersAtLeast,
	type RankTable,
	rankTable,
} from "./rank-table";
import { countryRef, regionRef, scopeCountryValues } from "./scope";

/** Rank counts depend only on (score, country): shared across viewers for a while. */
export const RANK_CACHE_MS = 2 * 60_000;
/** A region's player count changes slowly: counted once per region for this long. */
export const REGION_TOTAL_CACHE_MS = 5 * 60_000;

export interface StandingRanks {
	/** `code` is null for a legacy country name the site's list does not have. */
	country: (RankOf & { code: string | null; name: string }) | null;
	overall: RankOf;
	region: (RankOf & RegionRef) | null;
}

const regionValues = (region: PlayerRegion): string[] =>
	scopeCountryValues({ kind: "region", region }) ?? [];

function regionTotal(region: PlayerRegion): Promise<number> {
	return cached(`stats:region-total:${region}`, REGION_TOTAL_CACHE_MS, () =>
		// A real promise: a mongoose query handed to the cache would run twice.
		ProfileModel.countDocuments({
			country: { $in: regionValues(region) },
		}).exec()
	);
}

interface RankedProfile {
	country?: string | null;
	score?: number | null;
}

/** The ranks of `standingRanks`, read from the shared table: no queries. */
export function ranksFromTable(
	table: RankTable,
	profile: RankedProfile
): StandingRanks {
	const score = profile.score ?? 0;
	const key = countryKey(profile.country);
	const code = countryCode(profile.country);
	const region = regionOfCountry(code);
	const own = key ? table.countries.get(key) : undefined;
	let regionRank = notCountedYet(own, score);
	let regionPlayers = 0;
	for (const member of region ? countriesOfRegion(region) : []) {
		const ladder = table.countries.get(member);
		regionRank += playersAtLeast(ladder, score);
		regionPlayers += ladder?.total ?? 0;
	}
	return {
		country: key
			? {
					code,
					name: countryName(profile.country),
					...placeIn(own, score),
				}
			: null,
		overall: placeIn(table.everyone, score),
		region: region
			? {
					...regionRef(region),
					rank: regionRank,
					total: Math.max(regionPlayers, regionRank),
				}
			: null,
	};
}

/**
 * Legacy ranking: rank = COUNT(score >= mine) of total, overall, within the
 * player's region and within their country (so players tied on XP share a
 * rank). The country counts every stored spelling of it (ISO code and legacy
 * name), like the country board. A large site answers from the shared table
 * (./rank-table); a small one counts.
 */
export async function standingRanks(
	profile: RankedProfile
): Promise<StandingRanks> {
	const table = await rankTable();
	return table ? ranksFromTable(table, profile) : await countRanks(profile);
}

/**
 * The same ranks counted in the database. The counts walk the {score} and
 * {country, score} indexes, so they are cached per (score, country) instead
 * of recounted on every view.
 */
function countRanks(profile: RankedProfile): Promise<StandingRanks> {
	const score = profile.score ?? 0;
	const stored = profile.country ?? "";
	const code = countryCode(stored);
	const region = regionOfCountry(code);
	let countryValues: string[] = [];
	if (code) {
		countryValues = countryStoredValues(code);
	} else if (!isUnknownCountry(stored)) {
		// A legacy name outside the site's list still ranks among its own.
		countryValues = [stored];
	}
	return cached(
		`social:profile-rank:${score}:${code ?? stored}`,
		RANK_CACHE_MS,
		async () => {
			const inCountry = { country: { $in: countryValues } };
			const hasCountry = countryValues.length > 0;
			const [rank, total, countryRank, countryTotal, regionRank, regionCount] =
				await Promise.all([
					ProfileModel.countDocuments({ score: { $gte: score } }),
					ProfileModel.estimatedDocumentCount(),
					hasCountry
						? ProfileModel.countDocuments({
								...inCountry,
								score: { $gte: score },
							})
						: 0,
					hasCountry ? ProfileModel.countDocuments(inCountry) : 0,
					region
						? ProfileModel.countDocuments({
								country: { $in: regionValues(region) },
								score: { $gte: score },
							})
						: 0,
					region ? regionTotal(region) : 0,
				]);
			return {
				country: hasCountry
					? {
							code,
							name: countryName(stored),
							rank: countryRank,
							total: countryTotal,
						}
					: null,
				overall: { rank, total },
				region: region
					? {
							...regionRef(region),
							rank: regionRank,
							// The total is a few minutes older than the rank: never below it.
							total: Math.max(regionCount, regionRank),
						}
					: null,
			};
		}
	);
}

/** `GET /leaderboards/me`: the signed-in player's standing. */
export async function playerStanding(profile: {
	country?: string | null;
	score?: number | null;
	steamId: string;
}): Promise<PlayerStanding> {
	const ranks = await standingRanks(profile);
	const code = countryCode(profile.country);
	const pick = (r: RankOf | null): RankOf | null =>
		r ? { rank: r.rank, total: r.total } : null;
	return {
		country: code ? countryRef(code) : null,
		ranking: {
			country: code ? pick(ranks.country) : null,
			overall: ranks.overall,
			region: pick(ranks.region),
		},
		region: ranks.region
			? { id: ranks.region.id, name: ranks.region.name }
			: null,
		score: profile.score ?? 0,
		steamId: profile.steamId,
	};
}
