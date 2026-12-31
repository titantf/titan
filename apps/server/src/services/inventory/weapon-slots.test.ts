// Weapon picks have loadout slot ids of their own (#5878): a weapon, a mini hat,
// round music and a mention sound stay on together, and the picks from before
// move, in the loadout and in what Undo keeps.
import { describe, expect, test } from "bun:test";
import { loadoutLayer } from "@hype/contracts/loadout-presets";
import { MENTION_SOUND_SLOT_ID } from "@hype/contracts/mention-sounds";
import {
	MINI_HAT_ITEM_TYPE,
	PET_HAT_SLOT_IDS,
} from "@hype/contracts/mini-hats";
import { ROUND_MUSIC_SLOT_ID } from "@hype/contracts/round-music";
import {
	weaponClassOf,
	weaponOfSlotId,
	weaponSlotId,
} from "@hype/contracts/weapon-loadout";
import { InventoryItemModel, LoadoutSlotModel, mongoose } from "@hype/db";

import {
	currentOwner,
	makeItem,
	setupInventoryDatabase,
} from "./inventory.fixtures";
import { equipItem } from "./loadout";
import { LOADOUT_SLOTS } from "./loadout-slots";
import { gameWeapons, setWeapon } from "./loadout-weapons";
import { clearLayer } from "./presets/edit";
import { undoPresetChange } from "./presets/undo";
import { grantItems } from "./testing";
import { moveWeaponPicks, moveWeaponPicksOnce } from "./weapon-slots";

setupInventoryDatabase();

const SCOUT = 1;
const SECONDARY = 1;
const PISTOL = weaponSlotId(SCOUT, SECONDARY);
/** What the pistol's slot id was: the first hat's. */
const OLD_PISTOL = 101;
const [HAT] = PET_HAT_SLOT_IDS;

const slotsOf = async (preset = 0) =>
	(
		await LoadoutSlotModel.find({ preset, userId: currentOwner().userId })
			.sort({ slot: 1 })
			.lean()
	).map(({ slot }) => slot);

/** A custom pistol of the owner. */
async function pistol() {
	const owner = currentOwner();
	const { _id: itemId } = await makeItem({ type: "Custom Weapon" });
	const [inventoryId] = (await grantItems(owner, itemId)).map(String);
	if (!inventoryId) {
		throw new Error("a copy expected");
	}
	await InventoryItemModel.updateOne(
		{ _id: inventoryId },
		{
			$set: {
				weapon: {
					attrs: [],
					classType: SCOUT,
					defindex: 23,
					entityClass: "tf_weapon_pistol",
					slot: SECONDARY,
					source: "giant",
					title: "Test Pistol",
				},
			},
		}
	);
	return { inventoryId, itemId };
}

async function hat() {
	const { _id } = await makeItem({
		function: "dueler",
		type: MINI_HAT_ITEM_TYPE,
	});
	const [inventoryId] = await grantItems(currentOwner(), _id);
	return String(inventoryId);
}

/** The pick as the version before saved it. */
const oldPick = (
	{ inventoryId, itemId }: { inventoryId: string; itemId: unknown },
	preset = 0
) =>
	LoadoutSlotModel.create({
		inventoryId,
		itemId: String(itemId),
		preset,
		slot: OLD_PISTOL,
		steamId: currentOwner().steamId,
		userId: currentOwner().userId,
	});

const inGame = async (preset = 0) =>
	(await gameWeapons(currentOwner().userId, preset)).map(
		({ inventoryId }) => inventoryId
	);

test("no slot of the loadout has the id of a weapon slot", () => {
	expect(
		LOADOUT_SLOTS.filter(({ slot }) => weaponOfSlotId(slot) !== null)
	).toEqual([]);
	expect(new Set(LOADOUT_SLOTS.map(({ slot }) => slot)).size).toBe(
		LOADOUT_SLOTS.length
	);
	expect(weaponOfSlotId(PISTOL)).toEqual({ classType: SCOUT, slot: SECONDARY });
	expect(weaponClassOf(SCOUT)?.name).toBe("Scout");
	expect(ROUND_MUSIC_SLOT_ID).toBeLessThan(MENTION_SOUND_SLOT_ID);
});

test("a mini hat and a weapon of Scout stay on together", async () => {
	const owner = currentOwner();
	const gun = await pistol();
	await equipItem(owner, await hat(), 0, HAT);
	await setWeapon(owner, 0, SCOUT, SECONDARY, gun.inventoryId);
	expect(await slotsOf()).toEqual([HAT, PISTOL]);
	await setWeapon(owner, 0, SCOUT, SECONDARY, null);
	expect(await slotsOf()).toEqual([HAT]);
});

describe("a pick from before", () => {
	test("is in game until it moves, and after", async () => {
		const gun = await pistol();
		await oldPick(gun);
		expect(await inGame()).toEqual([gun.inventoryId]);
		expect(await moveWeaponPicks()).toEqual({ dropped: 0, moved: 1 });
		expect(await slotsOf()).toEqual([PISTOL]);
		expect(await inGame()).toEqual([gun.inventoryId]);
	});

	test("moves alone: a hat with the same id stays", async () => {
		await equipItem(currentOwner(), await hat(), 1, HAT);
		await oldPick(await pistol());
		expect(await moveWeaponPicks()).toEqual({ dropped: 0, moved: 1 });
		expect([await slotsOf(0), await slotsOf(1)]).toEqual([[PISTOL], [HAT]]);
	});

	test("goes when the player picks or clears that weapon slot", async () => {
		const owner = currentOwner();
		const [before, next] = [await pistol(), await pistol()];
		await oldPick(before);
		await oldPick(before, 1);
		await setWeapon(owner, 0, SCOUT, SECONDARY, next.inventoryId);
		await setWeapon(owner, 1, SCOUT, SECONDARY, null);
		expect(await inGame()).toEqual([next.inventoryId]);
		expect([await slotsOf(0), await slotsOf(1)]).toEqual([[PISTOL], []]);
	});

	test("makes room for a newer pick of the same place", async () => {
		const [before, next] = [await pistol(), await pistol()];
		await setWeapon(currentOwner(), 0, SCOUT, SECONDARY, next.inventoryId);
		await oldPick(before);
		expect(await moveWeaponPicks()).toEqual({ dropped: 1, moved: 0 });
		expect(await inGame()).toEqual([next.inventoryId]);
	});

	test("comes back from Undo in the weapon's own slot", async () => {
		const owner = currentOwner();
		const gun = await pistol();
		await oldPick(gun);
		const { undoId } = await clearLayer(owner, loadoutLayer(0, 0));
		await undoPresetChange(owner, undoId);
		expect(await slotsOf()).toEqual([PISTOL]);
	});
});

test("the move ends after a run that found nothing", async () => {
	await mongoose.connection.collection("data_migrations").deleteMany({});
	await oldPick(await pistol());
	expect(await moveWeaponPicksOnce()).toEqual({ dropped: 0, moved: 1 });
	expect(await moveWeaponPicksOnce()).toEqual({ dropped: 0, moved: 0 });
	expect(await moveWeaponPicksOnce()).toBeNull();
});
