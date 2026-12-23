// The one place that answers "does this player own this flair item?". Every
// equip goes through `ownsFlair`; nothing else in the flair service reads
// ownership.
//
// An item sold for credits is an inventory item (#933, ../inventory/
// site-items.ts): it is owned while the player holds a copy. A purchase not
// turned into a copy yet (`itemisedAt` unset on its row) counts as well.
//
// Ownership of any other item is a stored `FlairUnlock` row
// (packages/db/src/models/flair.ts), written by the
// season contract turn-in (./season.ts), the birthday hat (./birthday.ts) or
// an earned goal (./earn.ts).
//
// A medal (kind `badge`) is derived, not granted: it is owned when the
// Titan 2 roster or the Titan 3 number says so (./legacy.ts). A `FlairUnlock`
// row naming a medal is ignored, so nothing else can make a player hold one.
import { findFlairItem } from "@hype/contracts/flair-catalog";
import { siteItemLegacyId } from "@hype/contracts/site-items";
import { FlairUnlockModel, type mongoose, ProfileModel } from "@hype/db";

import { heldSiteItems } from "../inventory/site-items";
import { heldLegacyBadges, type LegacyBadge } from "./legacy";

/** True for an id that a stored unlock may grant (known, and not a medal). */
const unlockable = (itemId: string): boolean => {
	const kind = findFlairItem(itemId)?.kind;
	return kind !== undefined && kind !== "badge";
};

type Session = mongoose.ClientSession;
type UserId = mongoose.Types.ObjectId | string;

const userIdOf = async (steamId: string, session?: Session) =>
	(
		await ProfileModel.findOne({ steamId }, { userId: 1 }, { session }).lean<{
			userId?: mongoose.Types.ObjectId;
		}>()
	)?.userId;

/** Those of `ids`, items sold for credits, that the player owns. */
export async function ownedSoldFlair(
	{ steamId, userId }: { steamId: string; userId: UserId | undefined },
	ids: readonly string[],
	session?: Session
): Promise<Set<string>> {
	const owned = userId
		? await heldSiteItems(userId, "flair", { ids, session })
		: new Set<string>();
	const rows = await FlairUnlockModel.find(
		{ itemId: { $in: ids }, itemisedAt: null, steamId },
		{ itemId: 1 },
		{ session }
	).lean<{ itemId: string }[]>();
	for (const row of rows) {
		owned.add(row.itemId);
	}
	return owned;
}

/** True when the player owns `itemId` (unknown ids are never owned). */
export async function ownsFlair(
	steamId: string,
	itemId: string,
	session?: Session
): Promise<boolean> {
	const item = steamId ? findFlairItem(itemId) : undefined;
	if (!item) {
		return false;
	}
	if (item.kind === "badge") {
		return (await heldLegacyBadges(steamId)).some(
			(badge) => badge.id === item.id
		);
	}
	if (siteItemLegacyId({ id: item.id, source: "flair" }) !== null) {
		const userId = await userIdOf(steamId, session);
		const owned = await ownedSoldFlair({ steamId, userId }, [item.id], session);
		return owned.has(item.id);
	}
	return Boolean(
		await FlairUnlockModel.exists({ itemId, steamId }).session(session ?? null)
	);
}

/**
 * Every flair item id the player owns, and their medal with its year: the
 * stored unlocks, the copies in their inventory and the roster entry, a fixed
 * number of queries whatever the count (unknown ids dropped).
 */
export async function ownedFlairIds(
	steamId: string
): Promise<{ badge: LegacyBadge | null; ids: Set<string> }> {
	if (!steamId) {
		return { badge: null, ids: new Set() };
	}
	const [rows, badges, held] = await Promise.all([
		FlairUnlockModel.find({ itemisedAt: null, steamId }, { itemId: 1 }).lean<
			{ itemId: string }[]
		>(),
		heldLegacyBadges(steamId),
		userIdOf(steamId).then((userId) =>
			userId ? heldSiteItems(userId, "flair") : new Set<string>()
		),
	]);
	const ids = new Set(rows.map((r) => r.itemId).filter(unlockable));
	for (const id of held) {
		ids.add(id);
	}
	for (const badge of badges) {
		ids.add(badge.id);
	}
	// `badge` is the roster entry's own medal, else the Titan 3 one.
	return { badge: badges[0] ?? null, ids };
}
