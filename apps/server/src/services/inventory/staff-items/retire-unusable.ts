// One-time change (#3539): two consumables were sold and dropped while no live
// server can use them. They are retired, as staff would do it in the Item
// Editor: out of the shop and every drop, and the copies players own stay.
// A marker in `data_migrations` makes it once, so a restore by staff stays.
import { mongoose, StoreItemModel } from "@hype/db";

import { CONSUMABLE_MODE_RULES } from "../item-mode-lines";
import { setStaffItemRetired } from "./lifecycle";
import { automaticActor } from "./workshop-backfill";

/** `data_migrations` marker. */
export const RETIRE_UNUSABLE_ID = "retire-unusable-3539";
export const RETIRE_UNUSABLE_REASON = "No live server can use it, #3539";

/**
 * Retires the items no live server can use, once. Returns how many; null when
 * it was done before, or without a staff account to name (the next run tries
 * again).
 */
export async function retireUnusableItemsOnce(): Promise<number | null> {
	const markers = mongoose.connection.collection<{
		_id: string;
		at: Date;
		retired: number;
	}>("data_migrations");
	if (await markers.findOne({ _id: RETIRE_UNUSABLE_ID })) {
		return null;
	}
	const actor = await automaticActor("Items nobody can use (automatic)");
	if (!actor) {
		return null;
	}
	const items = await StoreItemModel.find(
		{
			function: { $in: [...CONSUMABLE_MODE_RULES.none] },
			retiredAt: null,
			type: "Consumable",
		},
		{ _id: 1 }
	).lean();
	for (const { _id } of items) {
		// biome-ignore lint/performance/noAwaitInLoops: two items, each its own transaction
		await setStaffItemRetired(actor, String(_id), true, RETIRE_UNUSABLE_REASON);
	}
	await markers.insertOne({
		_id: RETIRE_UNUSABLE_ID,
		at: new Date(),
		retired: items.length,
	});
	return items.length;
}
