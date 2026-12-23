// A free copy given on the server (#1485): once per player and item, worn only
// when the slot is free, and a dry run changes nothing.
import { describe, expect, test } from "bun:test";
import {
	DEATH_RAGDOLL_ITEM_TYPE,
	DEATH_RAGDOLL_SLOT_ID,
	KILL_RAGDOLL_SLOT_ID,
} from "@hype/contracts/death-ragdolls";
import {
	FoundEntryModel,
	InventoryItemModel,
	LoadoutSlotModel,
	ProfileModel,
	ServerLogModel,
} from "@hype/db";

import { giveItemOnServer, planGiveItem } from "./give-item";
import {
	giveCopy,
	makePlayer,
	makeStoreItem,
	type Player,
	setupHistoryDb,
} from "./history-test-helpers";
import { deleteItem } from "./items";
import { equipItem } from "./loadout";

setupHistoryDb();

const ragdoll = (look: string) =>
	makeStoreItem({
		function: look,
		name: `Death Ragdoll: ${look}`,
		type: DEATH_RAGDOLL_ITEM_TYPE,
	});

const inputFor = (steamId: string, look: string) => ({
	itemName: `Death Ragdoll: ${look}`,
	reason: "test",
	slot: KILL_RAGDOLL_SLOT_ID,
	steamId,
});

const copiesOf = (player: Player) =>
	InventoryItemModel.countDocuments({ userId: player.userId });

describe("an item given on the server", () => {
	test("is worn in the preset in use, announced and logged; the own-body slot stays empty", async () => {
		const ann = await makePlayer("ann");
		await ProfileModel.updateOne(
			{ userId: ann.userId },
			{ $set: { "gameSettings.loadoutPreset": 2 } }
		);
		const item = await ragdoll("Gold");
		await giveItemOnServer(inputFor(ann.steamId, "Gold"));

		expect(await copiesOf(ann)).toBe(1);
		const worn = await LoadoutSlotModel.find({ userId: ann.userId }).lean();
		expect(worn).toHaveLength(1);
		expect(worn[0]).toMatchObject({ preset: 2, slot: KILL_RAGDOLL_SLOT_ID });
		expect(String(worn[0]?.itemId)).toBe(String(item._id));
		expect(worn[0]?.slot).not.toBe(DEATH_RAGDOLL_SLOT_ID);
		expect(await FoundEntryModel.countDocuments({ userId: ann.userId })).toBe(
			1
		);
		expect(await ServerLogModel.countDocuments({})).toBe(1);
	});

	test("is given once, also after the player deleted it", async () => {
		const ann = await makePlayer("ann");
		await ragdoll("Gold");
		const input = inputFor(ann.steamId, "Gold");
		expect((await giveItemOnServer(input)).given).toBe(false);
		expect((await giveItemOnServer(input)).given).toBe(true);
		expect(await copiesOf(ann)).toBe(1);
		const row = await InventoryItemModel.findOne({ userId: ann.userId });
		await deleteItem(ann, String(row?._id));
		expect((await giveItemOnServer(input)).given).toBe(true);
		expect(await copiesOf(ann)).toBe(0);
	});

	test("keeps what the player already wears in the slot", async () => {
		const ann = await makePlayer("ann");
		const ice = await ragdoll("Ice");
		await ragdoll("Gold");
		const own = await giveCopy(ann, ice._id);
		await equipItem(ann, own.id, 0, KILL_RAGDOLL_SLOT_ID);
		const plan = await giveItemOnServer(inputFor(ann.steamId, "Gold"));
		expect(plan.wear).toBe("keep");
		expect(await copiesOf(ann)).toBe(2);
		const [worn] = await LoadoutSlotModel.find({ userId: ann.userId }).lean();
		expect(String(worn?.itemId)).toBe(String(ice._id));
	});

	test("a plan changes nothing, and unknown players or items are refused", async () => {
		const ann = await makePlayer("ann");
		await ragdoll("Gold");
		const plan = await planGiveItem(inputFor(ann.steamId, "Gold"));
		expect(plan).toMatchObject({ given: false, owned: 0, wear: "equip" });
		expect(await copiesOf(ann)).toBe(0);
		await expect(
			planGiveItem(inputFor("76561190000000000", "Gold"))
		).rejects.toMatchObject({ code: "NO_PLAYER" });
		await expect(
			giveItemOnServer(inputFor(ann.steamId, "Ash"))
		).rejects.toMatchObject({ code: "ITEM_NOT_FOUND" });
	});
});
