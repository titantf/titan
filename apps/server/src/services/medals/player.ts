// Anyone's medals (titantf/titan#769): what the Medals card on every profile
// needs beyond the levels and seasons reads, for any visitor, signed in or
// not. The family medals' progress (./progress.ts) and the legacy medals
// (../flair/legacy.ts), cut to what a medal shows: the
// donor total becomes the start of its tier and the join date its day.
// GitHub work counts only while the profile shows the GitHub link, as the
// Contributor badge does (#489). Nothing else of the account leaves here (no
// ids, emails or amounts). A medal whose item its owner set to "Show level"
// (#1678) brings that level.
//
// Privacy follows the profile: a private one answers only its owner and
// staff (`canViewProfile`), and only a public one may be cached publicly.
import { type ItemStyle, shownStyleLevel } from "@hype/contracts/item-styles";
import {
	MEDAL_ITEM_TYPE,
	medalIdOfFunction,
} from "@hype/contracts/medal-items";
import {
	donorTierCents,
	type PlayerMedals,
} from "@hype/contracts/medal-progress";
import {
	InventoryItemModel,
	type mongoose,
	ProfileModel,
	StoreItemModel,
	UserModel,
} from "@hype/db";

import { heldLegacyBadges, legacyRosterEntry } from "../flair/legacy";
import { copyStyles } from "../inventory/style-view";
import { NOT_WRAPPED } from "../inventory/wrapped";
import { socialForbidden, socialNotFound } from "../social/errors";
import { canViewProfile } from "../social/profiles";
import type { Viewer } from "../social/viewer";
import { cached, clearCache } from "../stats/cache";
import { grantedList, publicGranted } from "./granted";
import { medalProgress } from "./progress";

/** Server copy of a player's medals: they change with a level or a season. */
export const PLAYER_MEDALS_TTL_MS = 5 * 60_000;

const cacheKeyOf = (userId: string): string => `medals:player:${userId}`;

/** The next read of this player's medals is fresh (GitHub shown or hidden). */
export function forgetPlayerMedals(userId: string): void {
	clearCache(cacheKeyOf(userId));
}

interface MedalsProfile {
	settings?: {
		privateInventory?: boolean | null;
		privateProfile?: boolean;
	} | null;
	userId: mongoose.Types.ObjectId;
}

/** "2019-04-02T00:00:00.000Z": the day of a join date, no time. */
const dayOf = (iso: string | null): string | null =>
	iso ? `${iso.slice(0, 10)}T00:00:00.000Z` : null;

const LEVEL_STYLE: ItemStyle = "level";

/** The levels the player's medal items are set to show, by medal id. */
async function shownLevels(
	userId: mongoose.Types.ObjectId
): Promise<Record<string, number>> {
	const copies = await InventoryItemModel.find(
		// "styles.0" is the filter of the small index on styles.
		{
			styles: LEVEL_STYLE,
			"styles.0": { $exists: true },
			userId,
			...NOT_WRAPPED,
		},
		{ itemId: 1 }
	).lean<{ itemId: mongoose.Types.ObjectId }[]>();
	if (copies.length === 0) {
		return {};
	}
	const items = await StoreItemModel.find(
		{ _id: { $in: copies.map((c) => c.itemId) }, type: MEDAL_ITEM_TYPE },
		{ function: 1, type: 1 }
	).lean<{ function?: string | null; type?: string | null }[]>();
	const styles = await copyStyles(
		items.map((item) => ({ copy: { styles: [LEVEL_STYLE] }, item })),
		String(userId),
		false
	);
	return Object.fromEntries(
		items.flatMap((item, i) => {
			const id = medalIdOfFunction(item.function);
			const level = shownStyleLevel(styles[i]);
			return id && level ? [[id, level]] : [];
		})
	);
}

/** When the account was made, or null when that is not known. */
async function createdAtOf(
	userId: mongoose.Types.ObjectId
): Promise<Date | null> {
	const user = await UserModel.findById(userId, { createdAt: 1 }).lean<{
		createdAt?: Date | null;
	}>();
	return user?.createdAt ? new Date(user.createdAt) : null;
}

async function readMedals(
	steamId: string,
	userId: mongoose.Types.ObjectId
): Promise<PlayerMedals> {
	// One read for the join date and the legacy medals (#4616).
	const rosterEntry = legacyRosterEntry(steamId);
	const [progress, legacy, styleLevels, granted] = await Promise.all([
		medalProgress({
			createdAt: createdAtOf(userId),
			onlyShownCommits: true,
			rosterEntry,
			steamId,
			userId: String(userId),
		}),
		heldLegacyBadges(steamId, rosterEntry),
		shownLevels(userId),
		grantedList(userId),
	]);
	return {
		flair: {
			badgeYear: legacy[0]?.year ?? null,
			owned: legacy.map((badge) => badge.id),
		},
		progress: {
			...progress,
			donatedCents: donorTierCents(progress.donatedCents),
			granted,
			memberSince: dayOf(progress.memberSince),
		},
		...(Object.keys(styleLevels).length > 0 ? { styleLevels } : {}),
	};
}

/**
 * The medals `viewer` (null: signed out) may see of `steamId`. `shared` is
 * false for a private profile: its answer must never be cached publicly.
 * Throws 404 for an unknown player, 403 for a private profile.
 */
export async function playerMedalsFor(
	steamId: string,
	viewer: Viewer | null
): Promise<{ body: PlayerMedals; shared: boolean }> {
	const profile = await ProfileModel.findOne(
		{ steamId },
		{
			"settings.privateInventory": 1,
			"settings.privateProfile": 1,
			userId: 1,
		}
	).lean<MedalsProfile>();
	if (!profile?.userId) {
		throw socialNotFound("This profile does not exist.");
	}
	if (!canViewProfile(profile, viewer)) {
		throw socialForbidden("This profile is private.");
	}
	const userId = String(profile.userId);
	// The owner reads fresh (a new medal shows at once) and refreshes the
	// copy everyone else gets.
	if (viewer?.id === userId) {
		forgetPlayerMedals(userId);
	}
	const body = await cached(cacheKeyOf(userId), PLAYER_MEDALS_TTL_MS, () =>
		readMedals(steamId, profile.userId)
	);
	// Not in the server copy: a setting changed a moment ago counts at once.
	const granted = publicGranted(
		body.progress.granted ?? [],
		Boolean(profile.settings?.privateInventory)
	);
	return {
		body: { ...body, progress: { ...body.progress, granted } },
		shared: canViewProfile(profile, null),
	};
}
