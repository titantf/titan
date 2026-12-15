// GET /api/social/profiles/:steamId/levels: every level a player has (career,
// season, item and card collector, battle pass) in one small read, for the
// account menu and the profile header.
//
// Privacy follows the profile card of GET /progression/seasons/players/:steamId:
// a private profile shows its levels only to its owner and staff
// (`canViewProfile`); anyone else gets the career level alone, which every
// author chip shows already. The card collector counts cards in the inventory,
// so a private inventory hides it from everyone but its owner, like the
// inventory read (routes/inventory/shared.ts).
import { collectorLevel } from "@hype/contracts/collector-levels";
import type { PlayerLevelsResponse } from "@hype/contracts/player-levels";
import { type mongoose, ProfileModel } from "@hype/db";

import { calculateLevel } from "../core/level";
import { runningPassLevel } from "../flair/earn";
import { collectionSetCounts } from "../inventory/collection-sections";
import { listCardSeries } from "../inventory/queries";
import { playerSeasons } from "../progression/seasons/leaderboard";
import { cached, clearCache } from "../stats/cache";
import { socialNotFound } from "./errors";
import { canViewProfile } from "./profiles";
import type { Viewer } from "./viewer";

/** Server copy of a player's levels: short, XP and collections move. */
export const PLAYER_LEVELS_TTL_MS = 60_000;

const cacheKey = (userId: mongoose.Types.ObjectId) =>
	`social:levels:${String(userId)}`;

interface LevelsProfile {
	score?: number | null;
	settings?: {
		privateInventory?: boolean;
		privateProfile?: boolean;
	} | null;
	userId: mongoose.Types.ObjectId;
}

/** The levels of a player with every part visible, read fresh. */
async function readLevels(
	steamId: string,
	profile: LevelsProfile,
	now: Date
): Promise<PlayerLevelsResponse> {
	const [seasons, itemSets, cardSeries, battlepass] = await Promise.all([
		playerSeasons(steamId),
		collectionSetCounts(profile.userId),
		listCardSeries(profile.userId),
		runningPassLevel(profile.userId, now),
	]);
	return {
		battlepass: battlepass > 0 ? battlepass : null,
		cards: collectorLevel(
			"cards",
			cardSeries.map((s) => ({ owned: s.owned, total: s.total }))
		),
		career: calculateLevel(profile.score ?? 0),
		items: collectorLevel("items", itemSets),
		season: seasons.current?.standing?.level ?? null,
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
		.select({
			score: 1,
			"settings.privateInventory": 1,
			"settings.privateProfile": 1,
			userId: 1,
		})
		.lean<LevelsProfile>();
	if (!profile) {
		throw socialNotFound("This profile does not exist.");
	}
	const career = calculateLevel(profile.score ?? 0);
	const shared =
		canViewProfile(profile, null) && !profile.settings?.privateInventory;
	if (!canViewProfile(profile, viewer)) {
		return {
			body: {
				battlepass: null,
				cards: null,
				career,
				items: null,
				season: null,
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
	const showCards = isOwner || !profile.settings?.privateInventory;
	return {
		body: { ...levels, career, cards: showCards ? levels.cards : null },
		shared,
	};
}
