/// <reference types="bun" />

/** What the website says of a "Random Item" slot. */
import { describe, expect, test } from "bun:test";
import { GameLoadoutRollModel, InventoryItemModel, mongoose } from "@hype/db";
import { loadoutSlotKeyOf } from "@hype/game-contract";

import {
	currentOwner,
	makeItem,
	setupInventoryDatabase,
} from "./inventory.fixtures";
import { randomSlotDetails, rollSlotId } from "./loadout-random";
import { grantItems } from "./testing";

setupInventoryDatabase();

const TRAIL_SLOT = 16;
const VIEW = `0:${TRAIL_SLOT}`;

describe("a random slot", () => {
	test("does not count or show a favourite that is a present (#4677)", async () => {
		const owner = currentOwner();
		const slots = [{ preset: 0, slot: TRAIL_SLOT }];
		const copies: mongoose.Types.ObjectId[] = [];
		for (const name of ["Plain Trail", "Wrapped Trail"]) {
			// biome-ignore lint/performance/noAwaitInLoops: two rows, in order
			const trail = await makeItem({ name, type: "Trail" });
			const [copy] = await grantItems(owner, trail._id);
			copies.push(new mongoose.Types.ObjectId(String(copy)));
		}
		await InventoryItemModel.updateMany({}, { $set: { favourite: true } });
		await GameLoadoutRollModel.create({
			inventoryId: copies[1],
			slot: rollSlotId(0, loadoutSlotKeyOf(TRAIL_SLOT) ?? ""),
			steamId: owner.steamId,
			userId: owner.userId,
		});
		const before = await randomSlotDetails(owner.userId, slots);
		expect(before.get(VIEW)?.poolSize).toBe(2);
		expect(before.get(VIEW)?.rolled?.name).toBe("Wrapped Trail");

		await InventoryItemModel.updateOne(
			{ _id: copies[1] },
			{ $set: { wrap: { at: new Date(), by: new mongoose.Types.ObjectId() } } }
		);
		const after = await randomSlotDetails(owner.userId, slots);
		expect(after.get(VIEW)).toEqual({ poolSize: 1, rolled: null });
	});
});
