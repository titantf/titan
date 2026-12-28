/// <reference types="bun" />

/** An item comes off in every preset and class at once, or in none (#3741). */
import { describe, expect, test } from "bun:test";
import { loadoutLayer } from "@hype/contracts/loadout-presets";
import { weaponSlotId } from "@hype/contracts/weapon-loadout";
import { InventoryItemModel, LoadoutSlotModel, mongoose } from "@hype/db";

import {
	currentOwner,
	makeItem,
	setupInventoryDatabase,
} from "./inventory.fixtures";
import { equipItem, takeOffEverywhere } from "./loadout";
import { setWeapon } from "./loadout-weapons";
import { grantItems } from "./testing";
import { wornCopyIds } from "./worn-now";

setupInventoryDatabase();

const TRAIL = 16;
const EMOTE = 19;
const HEAVY = 6;
const PRIMARY = 0;

/** What the owner still has on: "<preset>:<slot>". */
const wornIn = async () =>
	(
		await LoadoutSlotModel.find({ userId: currentOwner().userId })
			.sort({ preset: 1, slot: 1 })
			.lean()
	).map(({ preset, slot }) => `${preset}:${slot}`);

describe("taking an item off everywhere", () => {
	test("empties its slots in every preset and class, no other item's", async () => {
		const owner = currentOwner();
		const trail = await makeItem({ type: "Trail" });
		const emote = await makeItem({ type: "Emote" });
		const [worn] = await grantItems(owner, trail._id);
		const [other] = await grantItems(owner, emote._id);
		const heavy = loadoutLayer(1, HEAVY);
		for (const layer of [0, 2, heavy]) {
			// biome-ignore lint/performance/noAwaitInLoops: one slot after the other
			await equipItem(owner, String(worn), layer, TRAIL);
		}
		await equipItem(owner, String(other), 0, EMOTE);

		expect(await takeOffEverywhere(owner, String(worn))).toEqual({
			cleared: 3,
		});
		expect(await wornIn()).toEqual([`0:${EMOTE}`]);
		// Asked again after a lost answer: no error, and nothing else comes off.
		expect(await takeOffEverywhere(owner, String(worn))).toEqual({
			cleared: 0,
		});
		expect(await wornIn()).toEqual([`0:${EMOTE}`]);
	});

	test("no other copy of the item is worn in its place", async () => {
		const owner = currentOwner();
		const trail = await makeItem({ type: "Trail" });
		const [worn] = await grantItems(owner, trail._id, 2);
		await equipItem(owner, String(worn), 0, TRAIL);
		await takeOffEverywhere(owner, String(worn));
		expect((await wornCopyIds(owner.userId)).size).toBe(0);
	});

	test("a weapon leaves its own picks only, not those of its twin", async () => {
		const owner = currentOwner();
		const def = await makeItem({ type: "Custom Weapon" });
		const [first, twin] = (await grantItems(owner, def._id, 2)).map(String);
		if (!(first && twin)) {
			throw new Error("two copies expected");
		}
		await InventoryItemModel.updateMany(
			{ itemId: def._id },
			{
				$set: {
					weapon: {
						attrs: [],
						classType: HEAVY,
						defindex: 15,
						entityClass: "tf_weapon_minigun",
						slot: PRIMARY,
						source: "giant",
						title: "Test Minigun",
					},
				},
			}
		);
		await setWeapon(owner, 0, HEAVY, PRIMARY, first);
		await setWeapon(owner, 1, HEAVY, PRIMARY, twin);
		await setWeapon(owner, 3, HEAVY, PRIMARY, first);

		expect(await takeOffEverywhere(owner, first)).toEqual({ cleared: 2 });
		expect(await wornIn()).toEqual([`1:${weaponSlotId(HEAVY, PRIMARY)}`]);
	});

	test("another player's item is not found and stays on", async () => {
		const owner = currentOwner();
		const trail = await makeItem({ type: "Trail" });
		const [worn] = await grantItems(owner, trail._id);
		await equipItem(owner, String(worn), 0, TRAIL);
		const stranger = {
			steamId: "76561197960265730",
			userId: new mongoose.Types.ObjectId(),
		};
		await expect(
			takeOffEverywhere(stranger, String(worn))
		).rejects.toMatchObject({ code: "ITEM_NOT_FOUND" });
		expect(await wornIn()).toEqual([`0:${TRAIL}`]);
	});
});
