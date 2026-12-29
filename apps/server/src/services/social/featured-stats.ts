// Featured stats (#963): the stats a player pins in their profile hero. Only
// the choice is stored (Profile.settings.featuredStats); every value is read
// here from the live stats each time, so a tile is never a stale copy.
// Shapes, the list of stats and the default set: @hype/contracts/featured-stats.
import { playedDodgeballS2 } from "@hype/contracts/dodgeball-rating";
import {
	FEATURED_STAT_KEYS,
	FEATURED_STATS,
	type FeaturedStatKey,
	type FeaturedStatsSettings,
	type FeaturedStatsView,
	featuredKeysOf,
	featuredKeysToRead,
	featuredView,
	isPrivateStat,
} from "@hype/contracts/featured-stats";
import { dateDayNumber, playStreak } from "@hype/contracts/play-streak";
import type { PlayerLevelsResponse } from "@hype/contracts/player-levels";
import { seasonLevelShown } from "@hype/contracts/season-level";
import type { ProfileActivity } from "@hype/contracts/social";
import { type mongoose, ProfileModel } from "@hype/db";

import { careerLevel, SHOWN_LEVEL_FIELDS } from "../core/shown-level";
import { cached, clearCache } from "../stats/cache";
import { contractRunsOf, contractsCompleted } from "../stats/contracts-done";
import { standingRanks } from "../stats/player-standing";
import {
	ACTIVITY_WEIGHTS,
	activityCounts,
	activityScore,
} from "./activity-score";
import { socialNotFound } from "./errors";
import { checkFeaturedPick } from "./featured-stats-pick";
import { levelsOfProfile } from "./player-levels";
import { profileActivity } from "./profile-activity";
import { playtimeOf } from "./profile-analysis";
import { casinoStats } from "./profile-extras";
import { canViewProfile } from "./profiles";
import type { Viewer } from "./viewer";

/** How long other viewers may see a hero's values (the owner reads fresh). */
export const FEATURED_STATS_TTL_MS = 60_000;

type Values = Partial<Record<FeaturedStatKey, number | null>>;

interface FeaturedProfile {
	country?: string | null;
	credits?: number | null;
	gems?: number | null;
	rebirth?: { count?: number; spentXp?: number } | null;
	score?: number | null;
	settings?: {
		featuredStats?: string[] | null;
		privateInventory?: boolean | null;
		privateProfile?: boolean;
	} | null;
	stats?: Record<string, number | null | undefined> | null;
	steamId: string;
	userId: mongoose.Types.ObjectId;
}

const PROFILE_FIELDS = {
	...SHOWN_LEVEL_FIELDS,
	country: 1,
	credits: 1,
	gems: 1,
	"settings.featuredStats": 1,
	"settings.privateInventory": 1,
	"settings.privateProfile": 1,
	stats: 1,
	steamId: 1,
	userId: 1,
} as const;

/** Where a stat's value comes from; one read per source, whatever the keys. */
type Source =
	| "activity"
	| "casino"
	| "contracts"
	| "levels"
	| "playtime"
	| "profile"
	| "rank"
	| "streak";

const sourcesOf = (keys: readonly string[], source: Source) =>
	Object.fromEntries(keys.map((key) => [key, source]));

const SOURCE: Partial<Record<FeaturedStatKey, Source>> = {
	// Every count the profile's Activity and Forum cards show, and the score.
	...sourcesOf([...Object.keys(ACTIVITY_WEIGHTS), "activityScore"], "activity"),
	...sourcesOf(
		[
			"coinflipLosses",
			"coinflipWinRate",
			"coinflipWins",
			"jackpotWins",
			"lotteriesWon",
			"safesOpened",
		],
		"casino"
	),
	...sourcesOf(["countryRank", "rank", "regionRank"], "rank"),
	...sourcesOf(["battlepass", "cardCollector", "itemCollector"], "levels"),
	contracts: "contracts",
	playtime: "playtime",
	season: "levels",
	streak: "streak",
};
const sourceOf = (key: FeaturedStatKey): Source => SOURCE[key] ?? "profile";

const whole = (value: unknown): number =>
	typeof value === "number" && Number.isFinite(value)
		? Math.max(0, Math.floor(value))
		: 0;

/** A record the player never set (0) is no value. */
const record = (value: number): number | null => (value > 0 ? value : null);

/** Values kept on the profile itself: no extra read. */
export function profileValues(profile: FeaturedProfile): Values {
	const stats = profile.stats ?? {};
	const values: Values = {};
	// Every Profile.stats counter in the list (its `field`), read as it is.
	for (const def of FEATURED_STATS) {
		if ("field" in def) {
			const value = whole(stats[def.field]);
			values[def.key] = "record" in def ? record(value) : value;
		}
	}
	if (
		!playedDodgeballS2(whole(stats.srDodgeballS2), whole(stats.shDodgeballS2))
	) {
		values.dodgeballRating = null;
	}
	const kills = whole(stats.kills);
	// As the profile's KDR: kills / max(deaths, 1), here 2 dp.
	values.kdr =
		Math.round((kills / Math.max(whole(stats.deaths), 1)) * 100) / 100;
	const career = careerLevel(profile);
	values.level = career.level;
	// As on the profile: only once the player has reborn.
	values.lifetimeLevel = career.rebirths ? career.lifetimeLevel : null;
	values.xp = whole(profile.score);
	values.credits = whole(profile.credits);
	values.gems = whole(profile.gems);
	values.dodgeballSpeed = record(
		Math.max(whole(stats.speedDodgeball), whole(stats.speedDodgeballS2))
	);
	return values;
}

/**
 * The stats read from a player's levels. The season level follows the level
 * chips (#1323): no value until the player has a past season, because before
 * that it only repeats the career level.
 */
export const levelValues = (levels: PlayerLevelsResponse): Values => ({
	battlepass: levels.battlepass,
	cardCollector: levels.cards?.level ?? null,
	itemCollector: levels.items?.level ?? null,
	season: seasonLevelShown(levels) ? levels.season : null,
});

/**
 * The streak today, from the same days as the activity graph on the profile
 * (graph-model.ts of the website): the two always say the same (#4355).
 */
export const streakToday = ({ days, from, to }: ProfileActivity): number =>
	playStreak(
		days
			.filter(({ date, seconds }) => seconds > 0 && date >= from)
			.map(({ date }) => dateDayNumber(date)),
		dateDayNumber(to)
	).current;

async function sourceValues(
	source: Source,
	profile: FeaturedProfile,
	viewer: Viewer | null
): Promise<Values> {
	switch (source) {
		case "playtime": {
			const playtime = await playtimeOf(profile.steamId);
			// Hours, 1 dp, as the profile's Hours played; null: never tracked.
			return {
				playtime: playtime
					? Math.round((playtime.total / 3600) * 10) / 10
					: null,
			};
		}
		case "rank": {
			const { country, overall, region } = await standingRanks(profile);
			const place = (at: { rank: number } | null) =>
				at && at.rank > 0 ? at.rank : null;
			return {
				countryRank: place(country),
				rank: place(overall),
				regionRank: place(region),
			};
		}
		case "streak":
			return { streak: streakToday(await profileActivity(profile.steamId)) };
		case "levels": {
			const { body } = await levelsOfProfile(profile.steamId, profile, viewer);
			return levelValues(body);
		}
		case "contracts":
			// Contract runs plus the legacy quests: quests are retired (#1331).
			return {
				contracts: contractsCompleted(
					await contractRunsOf(profile.userId),
					profile.stats?.questsCompleted
				),
			};
		case "casino": {
			const casino = await casinoStats(profile.userId);
			return {
				coinflipLosses: casino.coinflipLosses,
				// No rate before a first coinflip: never a made-up 0%.
				coinflipWinRate:
					casino.coinflipTotal > 0 ? casino.coinflipWinRate : null,
				coinflipWins: casino.coinflipWins,
				jackpotWins: casino.jackpotWins,
				lotteriesWon: casino.lotteriesWon,
				safesOpened: casino.safesOpened,
			};
		}
		case "activity": {
			const counts = await activityCounts(profile.userId);
			return { ...counts, activityScore: activityScore(counts) };
		}
		default:
			return profileValues(profile);
	}
}

/**
 * The live values of `keys` (and whatever else their sources give), without
 * the stats the player's privacy settings hide.
 */
export async function readFeaturedValues(
	profile: FeaturedProfile,
	keys: readonly FeaturedStatKey[],
	viewer: Viewer | null
): Promise<Values> {
	const sources = [...new Set(keys.map(sourceOf))];
	const parts = await Promise.all(
		sources.map((source) => sourceValues(source, profile, viewer))
	);
	const values: Values = {};
	for (const part of parts) {
		for (const [key, value] of Object.entries(part)) {
			if (!isPrivateStat(key, profile.settings)) {
				values[key as FeaturedStatKey] = value;
			}
		}
	}
	return values;
}

const cacheKey = (userId: mongoose.Types.ObjectId) =>
	`social:featured-stats:${String(userId)}`;

async function loadProfile(filter: object): Promise<FeaturedProfile> {
	const profile = await ProfileModel.findOne(filter)
		.select(PROFILE_FIELDS)
		.lean<FeaturedProfile>();
	if (!profile) {
		throw socialNotFound("This profile does not exist.");
	}
	return profile;
}

/**
 * What `viewer` (null: signed out) sees in `steamId`'s hero. A private
 * profile shows no tiles to anyone but its owner and staff. `shared` is
 * false when the answer depends on the viewer: never cache it publicly.
 */
export async function featuredStatsFor(
	steamId: string,
	viewer: Viewer | null
): Promise<{ body: FeaturedStatsView; shared: boolean }> {
	const profile = await loadProfile({ steamId });
	const shared = canViewProfile(profile, null);
	if (!canViewProfile(profile, viewer)) {
		return { body: { picked: false, tiles: [] }, shared };
	}
	const key = cacheKey(profile.userId);
	// The owner always reads fresh and refreshes the copy everyone else gets.
	if (viewer && viewer.id === String(profile.userId)) {
		clearCache(key);
	}
	const saved = profile.settings?.featuredStats;
	const body = await cached(key, FEATURED_STATS_TTL_MS, async () =>
		featuredView(
			saved,
			profile.settings,
			await readFeaturedValues(
				profile,
				featuredKeysToRead(saved, profile.settings),
				viewer
			)
		)
	);
	return { body, shared };
}

/** The owner's picker: their choice, what privacy locks, every value. */
export async function featuredStatsSettings(
	userId: string,
	viewer: Viewer
): Promise<FeaturedStatsSettings> {
	const profile = await loadProfile({ userId });
	const privacy = profile.settings;
	const values = await readFeaturedValues(profile, FEATURED_STAT_KEYS, viewer);
	const chosen = featuredKeysOf(privacy?.featuredStats, privacy);
	// The next hero read for anyone shows this answer's values.
	clearCache(cacheKey(profile.userId));
	return {
		locked: FEATURED_STAT_KEYS.filter((key) => isPrivateStat(key, privacy)),
		stats: chosen.picked ? chosen.keys : [],
		view: featuredView(privacy?.featuredStats, privacy, values),
		values,
	};
}

/**
 * Saves the owner's choice (checked by checkFeaturedPick; none is the
 * default set) and answers the picker's view after it.
 */
export async function saveFeaturedStats(
	userId: string,
	stats: readonly string[],
	viewer: Viewer
): Promise<FeaturedStatsSettings> {
	const profile = await loadProfile({ userId });
	const keys = checkFeaturedPick(stats, profile.settings);
	await ProfileModel.updateOne(
		{ userId: profile.userId },
		keys.length > 0
			? { $set: { "settings.featuredStats": keys } }
			: { $unset: { "settings.featuredStats": 1 } }
	);
	return featuredStatsSettings(userId, viewer);
}
