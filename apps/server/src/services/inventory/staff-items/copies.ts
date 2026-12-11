// "Copies affected" of a staff change: every copy of the definition players
// hold. Backpack rows (sum of `quantity`), copies a game, a giveaway, the
// lottery or a mystery box holds, and open market listings (a listed or held
// copy has left the backpack).
// `players` counts the owners of the backpack copies.
import type { mongoose } from "@hype/db";
import { BankItemModel, InventoryItemModel } from "@hype/db";

import type { CopiesHeld } from "./audit";
import { listedByItem } from "./facts";

type ObjectId = mongoose.Types.ObjectId;

/** Copies in play per item id; items nobody holds are absent from the map. */
export async function copiesInPlayByItem(
	itemIds: readonly ObjectId[]
): Promise<Map<string, CopiesHeld>> {
	if (itemIds.length === 0) {
		return new Map();
	}
	const ids = [...itemIds];
	const [owned, staked, listed] = await Promise.all([
		InventoryItemModel.aggregate<{
			_id: ObjectId;
			copies: number;
			players: number;
		}>([
			{ $match: { itemId: { $in: ids } } },
			{
				$group: {
					_id: { item: "$itemId", user: "$userId" },
					n: { $sum: { $ifNull: ["$quantity", 1] } },
				},
			},
			{
				$group: {
					_id: "$_id.item",
					copies: { $sum: "$n" },
					players: { $sum: 1 },
				},
			},
		]),
		BankItemModel.aggregate<{ _id: ObjectId; n: number }>([
			{ $match: { deleted: false, itemId: { $in: ids } } },
			{ $group: { _id: "$itemId", n: { $sum: 1 } } },
		]),
		listedByItem(ids),
	]);
	const out = new Map<string, CopiesHeld>();
	const add = (id: string, copies: number, players: number) => {
		const held = out.get(id) ?? { copies: 0, players: 0 };
		out.set(id, {
			copies: held.copies + copies,
			players: held.players + players,
		});
	};
	for (const row of owned) {
		add(String(row._id), row.copies, row.players);
	}
	for (const row of staked) {
		add(String(row._id), row.n, 0);
	}
	for (const [id, listing] of listed) {
		add(id, listing.n, 0);
	}
	return out;
}

/** Copies in play of one item. */
export async function copiesInPlay(itemId: ObjectId): Promise<CopiesHeld> {
	const held = await copiesInPlayByItem([itemId]);
	return held.get(String(itemId)) ?? { copies: 0, players: 0 };
}
