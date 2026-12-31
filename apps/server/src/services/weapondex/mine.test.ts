// What a player has and had of the Weapondex (#4586).
import { afterEach, beforeEach, expect, test } from "bun:test";
import {
	InventoryItemModel,
	RANDOM_WEAPON_SETTINGS_KEY,
	RandomWeaponSettingsModel,
	StoreItemModel,
} from "@hype/db";

import { openChest } from "../inventory/chests";
import { unwrapItem, wrapItem } from "../inventory/gift-wrap";
import { ensureGiftWrapItem, GIFT_WRAP_ID } from "../inventory/gift-wrap-item";
import {
	actor,
	giveCopy,
	makePlayer,
	makeStoreItem,
	type Player,
	rowIdOf,
	sendTrade,
	serialOfRow,
	setupHistoryDb,
} from "../inventory/history-test-helpers";
import { setRandomWeaponsForTests } from "../inventory/random-weapons/settings";
import { acceptOffer } from "../market/trades";
import { foundCards } from "./found";
import { myWeapons } from "./mine";
import { cardWeapon } from "./weapons";

setupHistoryDb();

beforeEach(async () => {
	setRandomWeaponsForTests(true);
	await RandomWeaponSettingsModel.create({
		key: RANDOM_WEAPON_SETTINGS_KEY,
		settings: { chests: { chancePct: 100 } },
	});
});

afterEach(() => {
	setRandomWeaponsForTests(false);
});

/** A weapon with random stats from a chest: its copy and its card. */
async function unbox(player: Player): Promise<{ card: number; id: string }> {
	await makeStoreItem({ quality: "Rare" });
	await makeStoreItem({ quality: "Epic" });
	const chest = await makeStoreItem({
		function: "Chest",
		price: 0,
		quality: "Rare",
	});
	const { id: chestId } = await giveCopy(player, chest._id);
	await openChest(player, chestId);
	const copy = await InventoryItemModel.findOne({
		userId: player.userId,
		"weapon.source": "chest",
	})
		.orFail()
		.lean();
	const card = cardWeapon(copy.weapon?.defindex ?? -1)?.id;
	if (card === undefined) {
		throw new Error("the weapon has no card");
	}
	return { card, id: String(copy._id) };
}

test("a player without weapons has found none", async () => {
	const ann = await makePlayer("ann");
	await giveCopy(ann, (await makeStoreItem())._id);
	expect(await foundCards(ann.userId)).toEqual([]);
});

test("a weapon stays found after a trade, and is found by its new owner", async () => {
	const ann = await makePlayer("ann");
	const bob = await makePlayer("bob");
	const { card, id } = await unbox(ann);
	expect(await foundCards(ann.userId)).toEqual([card]);
	expect(await foundCards(bob.userId)).toEqual([]);
	const { total, weapons } = await myWeapons(ann.userId, card);
	expect(total).toBe(1);
	expect(weapons[0]).toMatchObject({ id });

	await acceptOffer(actor(bob), await sendTrade(ann, bob, [id]));
	expect(await foundCards(ann.userId)).toEqual([card]);
	expect(await foundCards(bob.userId)).toEqual([card]);
	expect((await myWeapons(ann.userId, card)).total).toBe(0);
	expect((await myWeapons(bob.userId, card)).total).toBe(1);
});

test("a present tells nothing until it is open", async () => {
	await ensureGiftWrapItem();
	const ann = await makePlayer("ann");
	const bob = await makePlayer("bob");
	const { card, id } = await unbox(ann);
	const serial = await serialOfRow(id);
	const paper = await StoreItemModel.findOne({
		legacyId: GIFT_WRAP_ID,
	}).orFail();
	await giveCopy(ann, paper._id);
	await wrapItem(ann, id);
	await acceptOffer(actor(bob), await sendTrade(ann, bob, [id]));
	expect(await foundCards(bob.userId)).toEqual([]);
	expect((await myWeapons(bob.userId, card)).total).toBe(0);
	await unwrapItem(bob, await rowIdOf(serial));
	expect(await foundCards(bob.userId)).toEqual([card]);
	expect((await myWeapons(bob.userId, card)).total).toBe(1);
});
