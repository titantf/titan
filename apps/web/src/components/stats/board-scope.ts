// The scope of a player leaderboard in the URL: `?region=sea`, `?country=SG`
// or neither (Global). Plain functions (no "use client"): the server pages
// read the scope with them and the links are built from them.
import {
	isPlayerRegion,
	regionOfCountry,
} from "@hype/contracts/player-regions";
import type {
	BoardScope,
	BoardScopeQuery,
	PlayerStanding,
	RankOf,
} from "@hype/contracts/stats-regions";

type Param = string | string[] | undefined;

const first = (value: Param): string =>
	(Array.isArray(value) ? value[0] : value) ?? "";

/** Search params the leaderboard tabs carry from one board to the next. */
export const SCOPE_PARAMS = ["region", "country"];

/**
 * The scope a page's search params ask for. A value the site does not know
 * (a typo, an old link) falls back to the Global board instead of an error
 * page; a valid country wins over a region.
 */
export function readBoardScope(params: {
	country?: Param;
	region?: Param;
}): BoardScopeQuery {
	const country = first(params.country).trim().toUpperCase();
	if (regionOfCountry(country)) {
		return { country };
	}
	const region = first(params.region).trim().toLowerCase();
	return isPlayerRegion(region) ? { region } : {};
}

/** Link to a board in a scope ("/leaderboards?region=sea"). */
export function boardHref(basePath: string, scope: BoardScopeQuery): string {
	if (scope.country) {
		return `${basePath}?country=${encodeURIComponent(scope.country)}`;
	}
	if (scope.region) {
		return `${basePath}?region=${encodeURIComponent(scope.region)}`;
	}
	return basePath;
}

/** One entry of the country picker. */
export interface CountryOption {
	/** Upper-case ISO2 code. */
	code: string;
	name: string;
	/** Players of the country (all of them are ranked on its board). */
	players: number;
}

/** Countries whose name contains the query, or whose code is the query. */
export function filterCountries(
	countries: CountryOption[],
	query: string
): CountryOption[] {
	const q = query.trim().toLowerCase();
	if (!q) {
		return countries;
	}
	return countries.filter(
		(c) => c.name.toLowerCase().includes(q) || c.code.toLowerCase() === q
	);
}

/** What the countries page can rank the countries by. */
export const COUNTRY_RANKINGS = [
	{ id: "score", label: "Total XP" },
	{ id: "players", label: "Players" },
	{ id: "averageScore", label: "Average XP" },
] as const;
export type CountryRankBy = (typeof COUNTRY_RANKINGS)[number]["id"];

interface RankableCountry {
	averageScore: number;
	name: string;
	players: number;
	score: number;
}

/** Rows with their place (1 = most) in the chosen ranking; level rows go by name. */
export function placeCountries<Row extends RankableCountry>(
	rows: Row[],
	by: CountryRankBy
): (Row & { place: number })[] {
	const value = (row: RankableCountry): number => row[by];
	return rows
		.toSorted((a, b) => value(b) - value(a) || a.name.localeCompare(b.name))
		.map((row, i) => ({ ...row, place: i + 1 }));
}

/** "Southeast Asia", "Singapore" or "Global". */
export function scopeName(scope: BoardScope): string {
	if (scope.kind === "region") {
		return scope.region.name;
	}
	return scope.kind === "country" ? scope.country.name : "Global";
}

/** "in Southeast Asia" / "in Singapore" / "" (Global): for titles and descriptions. */
export function scopeSuffix(scope: BoardScope): string {
	return scope.kind === "global" ? "" : ` in ${scopeName(scope)}`;
}

/** Where the signed-in player stands relative to the board they are looking at. */
export interface StandingOnBoard {
	/** Set when they are not ranked on this board: why, and their own board. */
	elsewhere: { label: string; scope: BoardScopeQuery; text: string } | null;
	/** Their rank on this board; null when they are not on it. */
	rank: RankOf | null;
}

const NO_COUNTRY: StandingOnBoard = {
	elsewhere: {
		label: "Global",
		scope: {},
		text: "Your profile has no country, so you are ranked on the Global board only.",
	},
	rank: null,
};

/**
 * The viewer's place on a board of `scope` from their standing: their rank
 * when they belong to the scope, otherwise where they are ranked instead.
 */
export function standingOnBoard(
	scope: BoardScope,
	standing: PlayerStanding
): StandingOnBoard {
	const { country, ranking, region } = standing;
	if (scope.kind === "global") {
		return { elsewhere: null, rank: ranking.overall };
	}
	if (scope.kind === "region") {
		if (!(region && ranking.region)) {
			return NO_COUNTRY;
		}
		if (region.id === scope.region.id) {
			return { elsewhere: null, rank: ranking.region };
		}
		return {
			elsewhere: {
				label: region.name,
				scope: { region: region.id },
				text: `You are ranked in ${region.name}, not on this board.`,
			},
			rank: null,
		};
	}
	if (!(country && ranking.country)) {
		return NO_COUNTRY;
	}
	if (country.code === scope.country.code) {
		return { elsewhere: null, rank: ranking.country };
	}
	return {
		elsewhere: {
			label: country.name,
			scope: { country: country.code },
			text: `You are ranked in ${country.name}, not on this board.`,
		},
		rank: null,
	};
}

/**
 * The one-line rule shown under the scope switch. The rule itself lives in
 * @hype/contracts/player-regions (`regionOfCountry`).
 */
export const REGION_RULE =
	"Your region is the region of the country on your profile, not where you play. No country on your profile means the Global board only.";
