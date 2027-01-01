// Wearing Wardrobe items (#1521): the player's figure stands, moves or glows
// the way the item says, on their profile and on the podiums (the worn look,
// ../worn-look/looks.ts, carries it). Stored on Profile.wardrobe.
import {
	WARDROBE_KINDS,
	type WardrobeKind,
	type WardrobeLoadout,
	wardrobeKindOf,
	wardrobeKindsOff,
} from "@hype/contracts/wardrobe-catalog";
import { type mongoose, ProfileModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { touchUnit } from "../inventory/item-gateway-unit";
import { siteStoreItems } from "../inventory/site-items";
import { itemNotFound, notOwned, wrongKind } from "./errors";
import { equippedWardrobe, type Id, ownedItemIds } from "./wardrobe";

const field = (kind: WardrobeKind) => `wardrobe.${kind}`;

const takeOff = (kinds: readonly WardrobeKind[]) => ({
	$unset: Object.fromEntries(kinds.map((kind) => [field(kind), 1])),
});

/**
 * Wear an owned item, or with null take off what is worn as `kind`. Poses
 * (stance, taunt and avatar) replace each other. Answers all that is worn
 * then. The ownership check and the write share a transaction.
 */
export async function equipWardrobe(
	userId: Id,
	kind: WardrobeKind,
	itemId: string | null
): Promise<{ equipped: WardrobeLoadout }> {
	if (itemId === null) {
		await ProfileModel.updateOne({ userId }, takeOff([kind]));
		return { equipped: await equippedWardrobe(userId) };
	}
	const itemKind = wardrobeKindOf(itemId);
	if (!itemKind) {
		throw itemNotFound(itemId);
	}
	if (itemKind !== kind) {
		throw wrongKind();
	}
	return await withTransaction(async (session) => {
		if (!(await ownedItemIds(userId, session)).includes(itemId)) {
			throw notOwned();
		}
		// Writes the copy too: a sale of it at the same moment conflicts, so one
		// of the two runs again and sees the other.
		const copies = await siteStoreItems("wardrobe", [itemId], session);
		const copy = copies.get(itemId);
		if (copy) {
			await touchUnit({ itemId: copy, userId }, session);
		}
		const off = wardrobeKindsOff(kind);
		await ProfileModel.updateOne(
			{ userId },
			{
				$set: { [field(kind)]: itemId },
				...(off.length > 0 ? takeOff(off) : {}),
			},
			{ session }
		);
		return { equipped: await equippedWardrobe(userId, session) };
	});
}

/**
 * Take off every worn item whose last copy left the inventory (sold, traded,
 * listed, wrapped, staked or refunded); how many. `pruneLoadout`
 * (../inventory/loadout.ts) calls it in the transaction of the removal.
 */
export async function takeOffLostWardrobe(
	userId: Id,
	session?: mongoose.ClientSession
): Promise<number> {
	const worn = await equippedWardrobe(userId, session);
	const kinds = WARDROBE_KINDS.filter((kind) => worn[kind] !== undefined);
	if (kinds.length === 0) {
		return 0;
	}
	const owned = new Set(await ownedItemIds(userId, session));
	const lost = kinds.filter((kind) => !owned.has(worn[kind] ?? ""));
	if (lost.length > 0) {
		await ProfileModel.updateOne({ userId }, takeOff(lost), { session });
	}
	return lost.length;
}
