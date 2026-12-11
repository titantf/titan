// The one place that answers "does this player own this flair item?". Every
// equip goes through `ownsFlair`; nothing else in the flair service reads
// ownership.
//
// Ownership of any other item is a stored `FlairUnlock` row
// (packages/db/src/models/flair.ts), written by a purchase (./buy.ts), the
// season contract turn-in (./season.ts), the birthday hat (./birthday.ts) or
// an earned goal (./earn.ts).
//
// A medal (kind `badge`) is derived, not granted: it is owned when the
// Titan 2 roster says so (./legacy.ts). A `FlairUnlock` row naming a medal is
// ignored, so nothing but the roster can make a player hold one.
import { findFlairItem } from "@hype/contracts/flair-catalog";
import { FlairUnlockModel } from "@hype/db";
import type { LegacyBadge } from "./legacy";
import { heldLegacyBadge } from "./legacy";

/** True for an id that a stored unlock may grant (known, and not a medal). */
const unlockable = (itemId: string): boolean => {
	const kind = findFlairItem(itemId)?.kind;
	return kind !== undefined && kind !== "badge";
};

/** True when the player owns `itemId` (unknown ids are never owned). */
export async function ownsFlair(
	steamId: string,
	itemId: string
): Promise<boolean> {
	const item = steamId ? findFlairItem(itemId) : undefined;
	if (!item) {
		return false;
	}
	if (item.kind === "badge") {
		return (await heldLegacyBadge(steamId))?.id === item.id;
	}
	return Boolean(await FlairUnlockModel.exists({ itemId, steamId }));
}

/**
 * Every flair item id the player owns, and their medal with its year: the
 * stored unlocks and the roster entry, two queries in parallel whatever the
 * count (unknown ids dropped).
 */
export async function ownedFlairIds(
	steamId: string
): Promise<{ badge: LegacyBadge | null; ids: Set<string> }> {
	if (!steamId) {
		return { badge: null, ids: new Set() };
	}
	const [rows, badge] = await Promise.all([
		FlairUnlockModel.find({ steamId }, { itemId: 1 }).lean<
			{ itemId: string }[]
		>(),
		heldLegacyBadge(steamId),
	]);
	const ids = new Set(rows.map((r) => r.itemId).filter(unlockable));
	if (badge) {
		ids.add(badge.id);
	}
	return { badge, ids };
}
