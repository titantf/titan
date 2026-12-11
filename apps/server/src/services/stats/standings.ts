// Standings: countries against each other, regions against each other, and
// how many players a board scope has. Everything derives from one cached pass
// over the profiles (`countryLeaderboard`), so a region or country board never
// counts its own players.
import {
	PLAYER_REGIONS,
	regionOfCountry,
} from "@hype/contracts/player-regions";
import type { CountryRow, StandingTopPlayer } from "@hype/contracts/stats";
import type {
	BoardScope,
	RegionStandingRow,
} from "@hype/contracts/stats-regions";
import { ProfileModel } from "@hype/db";

import { cached } from "./cache";
import { countryLeaderboard } from "./leaderboards";
import type { Scope } from "./scope";
import { countryRef, regionRef } from "./scope";

/** Country and region standings are recomputed at most this often. */
export const STANDINGS_TTL_MS = 5 * 60_000;

/** `GET /leaderboards/countries`: one row per country, most total XP first. */
export function countryStandings(): Promise<CountryRow[]> {
	return cached("lb:countries", STANDINGS_TTL_MS, () => countryLeaderboard());
}

/** The better of two best players: more XP, then the lower SteamID. */
function bestOf(
	a: StandingTopPlayer | null,
	b: StandingTopPlayer | null
): StandingTopPlayer | null {
	if (!(a && b)) {
		return a ?? b;
	}
	if (a.score !== b.score) {
		return a.score > b.score ? a : b;
	}
	return a.player.steamId <= b.player.steamId ? a : b;
}

/** Sums of the country rows per region (pure; every region is listed). */
export function regionStandingsOf(
	countries: CountryRow[]
): RegionStandingRow[] {
	const rows = new Map<string, Omit<RegionStandingRow, "rank">>(
		PLAYER_REGIONS.map((region) => [
			region.id,
			{
				averageScore: 0,
				countries: 0,
				id: region.id,
				name: region.name,
				players: 0,
				score: 0,
				topPlayer: null,
			},
		])
	);
	for (const country of countries) {
		const row = country.region ? rows.get(country.region) : undefined;
		if (!row || country.players <= 0) {
			continue;
		}
		row.countries += 1;
		row.players += country.players;
		row.score += country.score;
		row.topPlayer = bestOf(row.topPlayer, country.topPlayer);
	}
	// `sort` is stable: regions level on XP keep their display order.
	return [...rows.values()]
		.sort((a, b) => b.score - a.score)
		.map((row, i) => ({
			...row,
			averageScore: row.players > 0 ? Math.round(row.score / row.players) : 0,
			rank: i + 1,
		}));
}

/** `GET /leaderboards/regions`: regions against each other, most total XP first. */
export async function regionStandings(): Promise<RegionStandingRow[]> {
	return regionStandingsOf(await countryStandings());
}

/** A scope as the API describes it, with its player count. */
export async function describeScope(scope: Scope): Promise<BoardScope> {
	if (scope.kind === "global") {
		return {
			kind: "global",
			players: await ProfileModel.estimatedDocumentCount(),
		};
	}
	const countries = await countryStandings();
	if (scope.kind === "region") {
		let players = 0;
		for (const country of countries) {
			if (country.region === scope.region) {
				players += country.players;
			}
		}
		return { kind: "region", players, region: regionRef(scope.region) };
	}
	const region = regionOfCountry(scope.code);
	return {
		country: countryRef(scope.code),
		kind: "country",
		players: countries.find((c) => c.code === scope.code)?.players ?? 0,
		region: region ? regionRef(region) : null,
	};
}
