// Season reads: the season list, the top 100 of a season (live season XP while
// active, the frozen standings after), a player's own rank (also outside the
// top 100) and the profile card. Viewer-independent reads go through the
// stats `cached()` TTL cache like the other leaderboards; the freeze job
// clears the `seasons:` keys. The profile card of a private profile is only
// for its owner and staff (`playerSeasonsFor`).
import type {
	PlayerSeasonsResponse,
	SeasonBadgeDto,
	SeasonBadgeKind,
	SeasonCountriesResponse,
	SeasonCountry,
	SeasonLeaderboardResponse,
	SeasonLeaderboardRow,
	SeasonStandingDto,
	SeasonsResponse,
} from "@hype/contracts/progression";
import {
	mongoose,
	ProfileModel,
	SeasonBadgeModel,
	SeasonPlayerModel,
	SeasonStandingModel,
} from "@hype/db";
import { progressInLevel } from "@hype/game-contract";

import { canViewProfile } from "../../social/profiles";
import type { Viewer } from "../../social/viewer";
import { cached } from "../../stats/cache";
import { countryName } from "../../stats/countries";
import type { ProfileLean } from "../../stats/player-ref";
import {
	addNameTags,
	PLAYER_PROJECTION,
	playerRef,
} from "../../stats/player-ref";
import type { SeasonLean } from "./seasons";
import {
	latestSeason,
	listSeasons,
	seasonByNumber,
	toSeasonDto,
} from "./seasons";

export const SEASON_TOP = 100;
/** Live boards and ranks: short, XP moves all the time. */
export const LIVE_TTL_MS = 60_000;
/** Frozen standings never change (the freeze job clears the cache anyway). */
export const FROZEN_TTL_MS = 10 * 60_000;

const frozen = (s: SeasonLean) => s.status === "frozen";
const ttl = (s: SeasonLean) => (frozen(s) ? FROZEN_TTL_MS : LIVE_TTL_MS);

const toCountry = (code: string | null | undefined): SeasonCountry | null =>
	code ? { code, name: countryName(code) } : null;

/* --------------------------------- seasons -------------------------------- */

export function seasonsOverview(): Promise<SeasonsResponse> {
	return cached("seasons:list", LIVE_TTL_MS, async () => {
		const items = (await listSeasons()).map(toSeasonDto);
		return { current: items[0] ?? null, items };
	});
}

/* ------------------------------- leaderboard ------------------------------ */

interface RankedRow {
	country?: string;
	rank: number;
	userId: mongoose.Types.ObjectId;
	xp: number;
}

/** Top rows of a live season with competition ranks (ties share the rank). */
async function liveTop(
	season: number,
	country: string | null
): Promise<RankedRow[]> {
	const rows = await SeasonPlayerModel.find(
		country ? { country, season } : { season },
		{ _id: 1, country: 1, userId: 1, xp: 1 }
	)
		.sort([
			["xp", -1],
			["_id", 1],
		])
		.limit(SEASON_TOP)
		.lean<
			{ country?: string; userId: mongoose.Types.ObjectId; xp: number }[]
		>();
	let rank = 0;
	let lastXp = Number.NaN;
	return rows.map((r, i) => {
		if (r.xp !== lastXp) {
			rank = i + 1;
			lastXp = r.xp;
		}
		return { country: r.country, rank, userId: r.userId, xp: r.xp };
	});
}

/** Top rows of a frozen season, from the snapshot. */
async function frozenTop(
	season: number,
	country: string | null
): Promise<RankedRow[]> {
	const rows = await SeasonStandingModel.find(
		country ? { country, season } : { season },
		{ _id: 1, country: 1, countryRank: 1, rank: 1, userId: 1, xp: 1 }
	)
		.sort(
			country
				? [
						["countryRank", 1],
						["_id", 1],
					]
				: [
						["rank", 1],
						["_id", 1],
					]
		)
		.limit(SEASON_TOP)
		.lean<
			{
				country?: string;
				countryRank?: number;
				rank: number;
				userId: mongoose.Types.ObjectId;
				xp: number;
			}[]
		>();
	return rows.map((r) => ({
		country: r.country,
		rank: country ? (r.countryRank ?? r.rank) : r.rank,
		userId: r.userId,
		xp: r.xp,
	}));
}

async function withPlayers(rows: RankedRow[]): Promise<SeasonLeaderboardRow[]> {
	const profiles = await ProfileModel.find({
		userId: { $in: rows.map((r) => r.userId) },
	})
		.select(PLAYER_PROJECTION)
		.lean<ProfileLean[]>();
	const byUser = new Map(profiles.map((p) => [String(p.userId), p]));
	const out: SeasonLeaderboardRow[] = [];
	const cards: {
		player: SeasonLeaderboardRow["player"];
		profile: ProfileLean;
	}[] = [];
	for (const r of rows) {
		const p = byUser.get(String(r.userId));
		if (!p) {
			continue; // deleted account
		}
		const row: SeasonLeaderboardRow = {
			country: toCountry(r.country),
			level: progressInLevel(r.xp).level,
			player: playerRef(p),
			rank: r.rank,
			xp: r.xp,
		};
		out.push(row);
		cards.push({ player: row.player, profile: p });
	}
	await addNameTags(cards);
	return out;
}

/** Top 100 of season `number`, globally or inside one country (ISO2). Null: no such season. */
export async function seasonLeaderboard(
	number: number,
	country: string | null
): Promise<SeasonLeaderboardResponse | null> {
	const season = await seasonByNumber(number);
	if (!season) {
		return null;
	}
	return cached(
		`seasons:lb:${number}:${country ?? ""}`,
		ttl(season),
		async () => {
			const rows = frozen(season)
				? await frozenTop(number, country)
				: await liveTop(number, country);
			return {
				country: toCountry(country),
				frozen: frozen(season),
				items: await withPlayers(rows),
				season: toSeasonDto(season),
			};
		}
	);
}

/** Countries with players in season `number`, most players first. */
export async function seasonCountries(
	number: number
): Promise<SeasonCountriesResponse | null> {
	const season = await seasonByNumber(number);
	if (!season) {
		return null;
	}
	return cached(`seasons:countries:${number}`, ttl(season), async () => {
		const model = frozen(season) ? SeasonStandingModel : SeasonPlayerModel;
		const groups = await (model as typeof SeasonPlayerModel).aggregate<{
			_id: string;
			players: number;
		}>([
			{ $match: { season: number } },
			{ $group: { _id: "$country", players: { $sum: 1 } } },
		]);
		const items = groups
			.filter((g) => typeof g._id === "string" && g._id !== "")
			.map((g) => ({
				code: g._id,
				name: countryName(g._id),
				players: g.players,
			}))
			.sort((a, b) => b.players - a.players || a.name.localeCompare(b.name));
		return { items };
	});
}

/* ------------------------------ one player ------------------------------- */

/** Live rank: players with more XP + 1 (shared by every player with this XP). */
function liveRank(
	season: number,
	xp: number,
	country: string | null
): Promise<{ countryRank: number | null; rank: number }> {
	return cached(
		`seasons:rank:${season}:${xp}:${country ?? ""}`,
		LIVE_TTL_MS,
		async () => {
			const [above, aboveInCountry] = await Promise.all([
				SeasonPlayerModel.countDocuments({ season, xp: { $gt: xp } }),
				country
					? SeasonPlayerModel.countDocuments({
							country,
							season,
							xp: { $gt: xp },
						})
					: Promise.resolve(null),
			]);
			return {
				countryRank: aboveInCountry === null ? null : aboveInCountry + 1,
				rank: above + 1,
			};
		}
	);
}

type PlayerKey = { steamId: string } | { userId: mongoose.Types.ObjectId };

/** A player's standing in `season` (live rank, or the frozen one). Null: no season XP. */
export async function standingOf(
	season: SeasonLean,
	key: PlayerKey
): Promise<SeasonStandingDto | null> {
	if (frozen(season)) {
		const s = await SeasonStandingModel.findOne(
			{ season: season.number, ...key },
			{ country: 1, countryRank: 1, rank: 1, xp: 1 }
		).lean<{
			country?: string;
			countryRank?: number;
			rank: number;
			xp: number;
		}>();
		return s
			? {
					...progressInLevel(s.xp),
					country: toCountry(s.country),
					countryRank: s.countryRank ?? null,
					frozen: true,
					rank: s.rank,
					season: season.number,
					xp: s.xp,
				}
			: null;
	}
	const row = await SeasonPlayerModel.findOne(
		{ season: season.number, ...key },
		{ country: 1, xp: 1 }
	).lean<{ country?: string; xp: number }>();
	if (!row) {
		return null;
	}
	const { countryRank, rank } = await liveRank(
		season.number,
		row.xp,
		row.country ?? null
	);
	return {
		...progressInLevel(row.xp),
		country: toCountry(row.country),
		countryRank,
		frozen: false,
		rank,
		season: season.number,
		xp: row.xp,
	};
}

/** The season `number` (default: latest) and the signed-in player's standing in it. */
export async function mySeason(
	userId: string,
	number?: number
): Promise<{ season: SeasonLean | null; standing: SeasonStandingDto | null }> {
	const season =
		number === undefined ? await latestSeason() : await seasonByNumber(number);
	if (!season) {
		return { season: null, standing: null };
	}
	return {
		season,
		standing: await standingOf(season, {
			userId: new mongoose.Types.ObjectId(userId),
		}),
	};
}

const toBadgeDto = (b: {
	createdAt?: Date;
	kind: SeasonBadgeKind;
	label: string;
	season: number;
}): SeasonBadgeDto => ({
	awardedAt: (b.createdAt ?? new Date(0)).toISOString(),
	kind: b.kind,
	label: b.label,
	season: b.season,
});

/** How many past seasons the profile card lists. */
export const PROFILE_HISTORY = 12;

/** Profile card: current season level and rank, past standings and badges. */
export function playerSeasons(steamId: string): Promise<PlayerSeasonsResponse> {
	return cached(`seasons:player:${steamId}`, LIVE_TTL_MS, async () => {
		const [season, badges, history] = await Promise.all([
			latestSeason(),
			SeasonBadgeModel.find(
				{ steamId },
				{ createdAt: 1, kind: 1, label: 1, season: 1 }
			)
				.sort({ season: -1 })
				.limit(PROFILE_HISTORY * 2)
				.lean<
					{
						createdAt?: Date;
						kind: SeasonBadgeKind;
						label: string;
						season: number;
					}[]
				>(),
			SeasonStandingModel.find(
				{ steamId },
				{ country: 1, countryRank: 1, rank: 1, season: 1, xp: 1 }
			)
				.sort({ season: -1 })
				.limit(PROFILE_HISTORY)
				.lean<
					{
						country?: string;
						countryRank?: number;
						rank: number;
						season: number;
						xp: number;
					}[]
				>(),
		]);
		return {
			badges: badges.map(toBadgeDto),
			current: season
				? {
						season: toSeasonDto(season),
						standing: frozen(season)
							? null
							: await standingOf(season, { steamId }),
					}
				: null,
			history: history.map((s) => ({
				...progressInLevel(s.xp),
				country: toCountry(s.country),
				countryRank: s.countryRank ?? null,
				frozen: true,
				rank: s.rank,
				season: s.season,
				xp: s.xp,
			})),
		};
	});
}

/**
 * The profile card as `viewer` (null: signed out) may see it. A private
 * profile hides its season level, history and badges under the rule of the
 * profile read (`canViewProfile`: the owner and staff still see them). Anyone
 * else gets what a player without season data gets: the current season with
 * no standing, no history, no badges.
 * `shared` is false when the answer depends on the viewer: it must never be
 * cached publicly.
 */
export async function playerSeasonsFor(
	steamId: string,
	viewer: Viewer | null
): Promise<{ body: PlayerSeasonsResponse; shared: boolean }> {
	const profile = await ProfileModel.findOne({ steamId })
		.select({ "settings.privateProfile": 1, userId: 1 })
		.lean<{
			settings?: { privateProfile?: boolean } | null;
			userId: mongoose.Types.ObjectId;
		}>();
	// No profile, or one everybody may view: the same answer for every viewer.
	if (!profile || canViewProfile(profile, null)) {
		return { body: await playerSeasons(steamId), shared: true };
	}
	if (canViewProfile(profile, viewer)) {
		return { body: await playerSeasons(steamId), shared: false };
	}
	const season = await latestSeason();
	return {
		body: {
			badges: [],
			current: season ? { season: toSeasonDto(season), standing: null } : null,
			history: [],
		},
		shared: false,
	};
}
