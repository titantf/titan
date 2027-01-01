// The one place that answers "does this player own this flair item?". Every
// equip goes through `ownsFlair`; nothing else in the flair service reads
// ownership.
//
// Every item but a medal is an inventory item (#933, #438, ../inventory/
// site-items.ts): it is owned while the player holds a copy. What a purchase
// (./buy.ts), a season's campaign (../game/challenges-contracts/payout.ts), a
// birthday (./birthday.ts), an event or an earned goal (./earn.ts) gives is a
// stored `FlairUnlock` row first (packages/db/src/models/flair.ts), and that
// row counts until it is turned into a copy (`itemisedAt`). A look from the
// Workshop (#1630) is an item from the start and never has a row.
//
// A medal (kind `badge`) is derived, not granted: it is owned when the
// Titan 2 roster or the Titan 3 number says so (./legacy.ts). A `FlairUnlock`
// row naming a medal is ignored, so nothing else can make a player hold one.
import { findFlairItem } from "@hype/contracts/flair-catalog";
import { FlairUnlockModel, type mongoose, ProfileModel } from "@hype/db";

import { touchUnit } from "../inventory/item-gateway-unit";
import { heldSiteItems, lookStoreItems } from "../inventory/site-items";
import { isKeptLookRow } from "./kept-looks";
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

/** Those of `ids`, items and no medals, that the player owns. */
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
	const userId = await userIdOf(steamId, session);
	const owned = await ownedSoldFlair({ steamId, userId }, [item.id], session);
	return owned.has(item.id);
}

/**
 * `ownsFlair` for an item that is put on in `session`. It writes the player's
 * copy too: a sale of it at the same moment conflicts, so one of the two runs
 * again and sees the other.
 */
export async function holdFlair(
	steamId: string,
	itemId: string,
	session: Session
): Promise<boolean> {
	const userId = await userIdOf(steamId, session);
	const looks = await lookStoreItems("flair", [itemId], session);
	if (userId && looks.length > 0) {
		const ids = looks.map(([, id]) => id);
		await touchUnit({ itemId: { $in: ids }, userId }, session);
	}
	return await ownsFlair(steamId, itemId, session);
}

/**
 * Every flair item id the player owns, and their medal with its year: the
 * stored unlocks, the copies in their inventory and the roster entry, a fixed
 * number of queries whatever the count (unknown ids dropped). `kept`: those a
 * player got for hours or Mileage and has no copy of (./kept-looks.ts), so the
 * inventory's grid cannot list them.
 */
export async function ownedFlairIds(
	steamId: string
): Promise<{ badge: LegacyBadge | null; ids: Set<string>; kept: string[] }> {
	if (!steamId) {
		return { badge: null, ids: new Set(), kept: [] };
	}
	const [rows, badges, held] = await Promise.all([
		FlairUnlockModel.find(
			{ itemisedAt: null, steamId },
			{ itemId: 1, priceCents: 1, source: 1 }
		).lean<{ itemId: string; priceCents?: number | null; source?: string }[]>(),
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
	const kept = rows
		.filter((row) => isKeptLookRow(row) && !held.has(row.itemId))
		.map((row) => row.itemId);
	// `badge` is the roster entry's own medal, else the Titan 3 one.
	return { badge: badges[0] ?? null, ids, kept };
}
