// GET /api/social/profiles/:steamId/levels: every level a player has (career,
// season, item and card collector, battle pass) in one small read, for the
// account menu and the profile header.
//
// Privacy follows the profile card of GET /progression/seasons/players/:steamId:
// a private profile shows its levels only to its owner and staff
// (`canViewProfile`); anyone else gets the career level alone, which every
// author chip shows already. The card collector counts cards in the inventory,
// so a private inventory hides it from everyone but its owner and staff, like
// the inventory read (routes/inventory/shared.ts).
import { collectorStanding } from "@hype/contracts/collector-levels";
import type { PlayerLevelsResponse } from "@hype/contracts/player-levels";
import { hasPastSeason } from "@hype/contracts/season-level";
import { type mongoose, ProfileModel } from "@hype/db";

import { calculateLevel } from "../core/level";
import {
	levelTag,
	SHOWN_LEVEL_FIELDS,
	type ShownLevelSource,
} from "../core/shown-level";
import { runningPassLevel } from "../flair/earn";
import { collectionSetCounts } from "../inventory/collection-sections";
import { playerSeasons } from "../progression/seasons/standing";
import { cached, clearCache } from "../stats/cache";
import { cardSeriesCounts } from "./card-counts";
import { socialNotFound } from "./errors";
import { canViewProfile } from "./profiles";
import { canViewInventory, type Viewer } from "./viewer";

/** Server copy of a player's levels: short, XP and collections move. */
export const PLAYER_LEVELS_TTL_MS = 60_000;

const cacheKey = (userId: mongoose.Types.ObjectId) =>
	`social:levels:${String(userId)}`;

/** What the levels need of a profile (`LEVELS_FIELDS`). */
export interface LevelsProfile extends ShownLevelSource {
	settings?: {
		privateInventory?: boolean | null;
		privateProfile?: boolean;
	} | null;
	userId: mongoose.Types.ObjectId;
}

const LEVELS_FIELDS = {
	...SHOWN_LEVEL_FIELDS,
	"settings.privateInventory": 1,
	"settings.privateProfile": 1,
	userId: 1,
} as const;

/** The career level as names show it. With a rebirth: its count and the level of all XP. */
function careerOf(profile: LevelsProfile) {
	const { level, rebirths } = levelTag(profile);
	return rebirths
		? {
				career: level,
				careerLifetime: calculateLevel(profile.score ?? 0),
				rebirths,
			}
		: { career: level };
}

/** The levels of a player with every part visible, read fresh. */
async function readLevels(
	steamId: string,
	profile: LevelsProfile,
	now: Date
): Promise<PlayerLevelsResponse> {
	const [seasons, book, cardSeries, battlepass] = await Promise.all([
		playerSeasons(steamId),
		collectionSetCounts(profile.userId),
		cardSeriesCounts(profile.userId),
		runningPassLevel(profile.userId, now),
	]);
	const standing = seasons.current?.standing;
	// A season before the running one (#1323): only then does the season
	// level say more than the career level (seasonLevelShown).
	const past = hasPastSeason(
		seasons.history,
		seasons.current?.season.number ?? null
	);
	return {
		battlepass: battlepass > 0 ? battlepass : null,
		cards: collectorStanding("cards", cardSeries),
		...careerOf(profile),
		items: collectorStanding("items", book.sets, book.unique),
		...(past ? { pastSeason: true } : {}),
		season: standing?.level ?? null,
		// The season rank beside the level (#808): only with a place on the board.
		seasonRank:
			seasons.current && standing && standing.rank >= 1
				? { place: standing.rank, season: seasons.current.season.number }
				: null,
	};
}

/**
 * The levels `viewer` (null: signed out) may see. `shared` is false when the
 * answer depends on the viewer (a private profile or a private inventory): it
 * must never be cached publicly. Throws 404 for an unknown player.
 */
export async function playerLevelsFor(
	steamId: string,
	viewer: Viewer | null,
	now: Date = new Date()
): Promise<{ body: PlayerLevelsResponse; shared: boolean }> {
	const profile = await ProfileModel.findOne({ steamId })
		.select(LEVELS_FIELDS)
		.lean<LevelsProfile>();
	if (!profile) {
		throw socialNotFound("This profile does not exist.");
	}
	return await levelsOfProfile(steamId, profile, viewer, now);
}

/**
 * `playerLevelsFor` for a caller that has just read the profile, so that one
 * answer does not read it twice (#4616).
 */
export async function levelsOfProfile(
	steamId: string,
	profile: LevelsProfile,
	viewer: Viewer | null,
	now: Date = new Date()
): Promise<{ body: PlayerLevelsResponse; shared: boolean }> {
	const career = careerOf(profile);
	const shared =
		canViewProfile(profile, null) && !profile.settings?.privateInventory;
	if (!canViewProfile(profile, viewer)) {
		return {
			body: {
				battlepass: null,
				cards: null,
				...career,
				items: null,
				season: null,
				seasonRank: null,
			},
			shared,
		};
	}
	const isOwner = Boolean(viewer && viewer.id === String(profile.userId));
	const key = cacheKey(profile.userId);
	// The owner always reads fresh (their own slot or level-up shows at once)
	// and refreshes the copy everyone else gets.
	if (isOwner) {
		clearCache(key);
	}
	const levels = await cached(key, PLAYER_LEVELS_TTL_MS, () =>
		readLevels(steamId, profile, now)
	);
	const showCards = canViewInventory(profile, viewer);
	return {
		body: { ...levels, ...career, cards: showCards ? levels.cards : null },
		shared,
	};
}
