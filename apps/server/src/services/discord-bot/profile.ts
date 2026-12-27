// What /profile shows: the player of /rank, and what they did on the site and
// in the game besides: playtime, guild, Titan+ or staff badge and the badges
// they own. Who may see whom is decided in data.ts only, so /rank and /profile
// can never disagree about a hidden player.
import { FEATURED_ITEM_TYPES } from "@hype/contracts/featured-items";
import {
	cleanItemName,
	InventoryItemModel,
	ProfileModel,
	StoreItemModel,
	UserModel,
} from "@hype/db";

import { USER_BADGE_LABELS, userBadge } from "../core/badges";
import { levelXp } from "../core/level";
import { type ShownLevelSource, shownXp } from "../core/shown-level";
import { hours } from "../guilds/dto";
import { guildTagOfUser } from "../guilds/tags";
import { itemImageUrl } from "../inventory/catalog";
import { isUndercover } from "../social/badge-choices";
import { playtimeOf } from "../social/profile-analysis";
import { findPlayer, linkedPlayer } from "./data";
import type { ProfileLookup } from "./game-schemas";

/** Badges the card has room for. */
const BADGES_SHOWN = 4;

async function badgesOf(userId: string) {
	// A small, indexed set: only the player's rows of these items are read.
	const badges = await StoreItemModel.find({
		type: { $in: [...FEATURED_ITEM_TYPES] },
	})
		.select("name image")
		.sort({ _id: -1 })
		.lean();
	const owned = new Set(
		(
			await InventoryItemModel.distinct("itemId", {
				itemId: { $in: badges.map((b) => b._id) },
				quantity: { $gt: 0 },
				userId,
			})
		).map(String)
	);
	const mine = badges.filter((b) => owned.has(String(b._id)));
	return {
		shown: mine.slice(0, BADGES_SHOWN).map((b) => ({
			image: itemImageUrl(b.image) || null,
			name: cleanItemName(b.name),
		})),
		total: mine.length,
	};
}

/** The player of one lookup: by name, or behind a Discord account. */
export type ProfileOf =
	| { query: string }
	| { discordId: string; self: boolean };

export async function profileLookup(of: ProfileOf): Promise<ProfileLookup> {
	const found =
		"query" in of
			? await findPlayer(of.query)
			: await linkedPlayer(of.discordId, of.self);
	if (found.status !== "ok") {
		return found;
	}
	const { player } = found;
	const { steamId } = player;
	const [user, owner] = await Promise.all([
		UserModel.findOne({ steamId })
			.select("role")
			.lean<{ _id: unknown; role?: string | null } | null>(),
		ProfileModel.findOne({ steamId })
			.select("plusUntil rebirth score settings.undercover")
			.lean<
				| (ShownLevelSource & {
						plusUntil?: Date | null;
						settings?: { undercover?: boolean | null } | null;
				  })
				| null
			>(),
	]);
	const userId = user ? String(user._id) : null;
	const [badges, guild, playtime] = await Promise.all([
		userId ? badgesOf(userId) : { shown: [], total: 0 },
		userId ? guildTagOfUser(userId) : null,
		playtimeOf(steamId),
	]);
	// The bar belongs to the level shown, which starts over at a rebirth.
	const { into, span } = levelXp(shownXp(owner));
	// Undercover staff (#1242) have no staff title, whoever asks: the answer may
	// be posted where others read it.
	const label = userBadge(
		isUndercover(owner) ? null : user?.role,
		owner?.plusUntil
	);
	return {
		player,
		profile: {
			badges: badges.shown,
			badgesOwned: badges.total,
			guild: guild ? { name: guild.name, tag: guild.tag } : null,
			hoursPlayed: playtime ? hours(playtime.total) : null,
			title: label ? USER_BADGE_LABELS[label] : null,
			xpForNextLevel: span,
			xpIntoLevel: into,
		},
		status: "ok",
	};
}
