// Test setup shared by the coinflip and jackpot test files: a stake starts
// as inventory rows of the player (games take items from the inventory).
import { InventoryItemModel, StoreItemModel } from "@hype/db";

import type { TestUser } from "../casino/test-helpers";
import { grantItems } from "../inventory/testing";

/** Inventory rows (one store item each) owned by `user`; returns the row ids. */
export async function makeStakeItems(
	user: Pick<TestUser, "steamId" | "userId">,
	prices: number[]
): Promise<string[]> {
	const defs = await StoreItemModel.insertMany(
		prices.map((price, i) => ({
			name: `Item ${i} #FF0000`,
			price,
			quality: "Rare",
		}))
	);
	const ids: string[] = [];
	for (const def of defs) {
		// biome-ignore lint/performance/noAwaitInLoops: keeps the rows in price order
		const [row] = await grantItems(user, def._id);
		ids.push(String(row));
	}
	return ids;
}

/** Every inventory row of the user. */
export function inventoryOf(user: Pick<TestUser, "userId">) {
	return InventoryItemModel.find({ userId: user.userId }).lean();
}

/** Empty the inventory rows (`clearCollections` leaves them). */
export async function clearInventory(): Promise<void> {
	await InventoryItemModel.deleteMany({});
}
