// Many sells of one player at once (#3590): they all change one balance, and
// each must go through, once.
import { describe, expect, test } from "bun:test";
import { InventoryItemModel, ProfileModel } from "@hype/db";

import { SELL_RATE } from "./catalog";
import {
	giveCopy,
	makePlayer,
	makeStoreItem,
	setupHistoryDb,
} from "./history-test-helpers";
import { deleteItem, sellItem } from "./items";

setupHistoryDb();

const PRICE = 1000;
const COPIES = 20;

describe("one player's sells at the same time", () => {
	test("all go through and the balance has every payout", async () => {
		const player = await makePlayer("Scout");
		const hat = await makeStoreItem({ price: PRICE });
		const ids: string[] = [];
		for (let i = 0; i < COPIES; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: serials are handed out one at a time
			ids.push((await giveCopy(player, hat._id)).id);
		}
		const [trash = "", ...sold] = ids;
		await Promise.all([
			...sold.map((id) => sellItem(player, id)),
			deleteItem(player, trash),
		]);
		const { userId } = player;
		expect(await InventoryItemModel.countDocuments({ userId })).toBe(0);
		const profile = await ProfileModel.findOne({ userId }).lean();
		expect(profile?.credits).toBe(sold.length * PRICE * SELL_RATE);
	}, 30_000);

	test("the same copy sold twice pays once", async () => {
		const player = await makePlayer("Spy");
		const hat = await makeStoreItem({ price: PRICE });
		const { id } = await giveCopy(player, hat._id);
		const results = await Promise.allSettled([
			sellItem(player, id),
			sellItem(player, id),
		]);
		expect(results.map((r) => r.status)).toEqual(["fulfilled", "rejected"]);
		const profile = await ProfileModel.findOne({
			userId: player.userId,
		}).lean();
		expect(profile?.credits).toBe(PRICE * SELL_RATE);
	});
});
