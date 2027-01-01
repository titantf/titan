// The looks a player wears on the website: Flair, the pieces of their own
// theme, and the Wardrobe. They are no loadout row (./worn-now.ts), but a look
// comes off with its last copy (../flair/lost-look.ts). So what uses up copies
// that nobody picked keeps one of each worn look (#6703).
import { cleanLoadout, FLAIR_KINDS } from "@hype/contracts/flair-catalog";
import { cleanWardrobe } from "@hype/contracts/wardrobe-catalog";
import { InventoryItemModel, type mongoose, ProfileModel } from "@hype/db";

import { itemsOfLook } from "../flair/own-theme/parts";
import type { ClientSession, Id } from "./items";
import { oid } from "./owned-counts";
import { lookStoreItems } from "./site-items";
import { NOT_WRAPPED } from "./wrapped";

/** The store items of the looks `userId` wears, as strings. */
export async function wornLookItems(
	userId: Id,
	session?: ClientSession
): Promise<Set<string>> {
	const profile = await ProfileModel.findOne(
		{ userId },
		{ flair: 1, wardrobe: 1 },
		{ session }
	).lean<{ flair?: unknown; wardrobe?: unknown }>();
	const flair = cleanLoadout(profile?.flair);
	const pieces = [flair.own?.look, flair.siteOwn?.look].flatMap((look) =>
		look ? itemsOfLook(look) : []
	);
	const worn = FLAIR_KINDS.flatMap((kind) => flair[kind] ?? []);
	// One after the other: a transaction runs one query at a time.
	const items = [
		...(await lookStoreItems("flair", [...worn, ...pieces], session)),
		...(await lookStoreItems(
			"wardrobe",
			Object.values(cleanWardrobe(profile?.wardrobe)),
			session
		)),
	];
	return new Set(items.map(([, itemId]) => String(itemId)));
}

/** The copy to keep of each worn look among `itemIds`: the oldest one. */
export async function wornLookCopies(
	userId: Id,
	itemIds: readonly Id[],
	session?: ClientSession
): Promise<Set<string>> {
	const looks = await wornLookItems(userId, session);
	const worn = itemIds.filter((id) => looks.has(String(id)));
	if (worn.length === 0) {
		return new Set();
	}
	const rows = await InventoryItemModel.aggregate<{
		copy: mongoose.Types.ObjectId;
	}>(
		[
			// An aggregate is not cast: match the stored ObjectIds.
			{
				$match: {
					itemId: { $in: worn.map(oid) },
					userId: oid(userId),
					...NOT_WRAPPED,
				},
			},
			{ $group: { _id: "$itemId", copy: { $min: "$_id" } } },
		],
		{ session }
	);
	return new Set(rows.map(({ copy }) => String(copy)));
}
