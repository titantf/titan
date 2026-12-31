// A long item history is read in full once, and each look adds the weapons of
// the entries since then (#5178). What comes out is what the history says.
import { expect, test } from "bun:test";
import { ItemHistoryModel, StoreItemModel } from "@hype/db";
import { KEPT_WEAPON_ITEM_TYPE } from "@hype/game-contract";

import {
	makePlayer,
	makeStoreItem,
	type Oid,
	setupHistoryDb,
} from "../inventory/history-test-helpers";
import { keepFoundCards, readFoundCards } from "./found";
import { cardWeapon } from "./weapons";

setupHistoryDb();

const HOUR = 60 * 60 * 1000;
/** TF2's numbers of the stock Scattergun and Rocket Launcher. */
const SCATTERGUN = 13;
const ROCKET_LAUNCHER = 18;

/** An item with a weapon in it, and the weapon's card. */
async function weapon(defindex: number) {
	const card = cardWeapon(defindex)?.id;
	if (card === undefined) {
		throw new Error(`weapon ${defindex} has no card`);
	}
	const { _id } = await makeStoreItem({ name: `Weapon ${defindex}` });
	await StoreItemModel.collection.updateOne(
		{ _id },
		{
			$set: { type: KEPT_WEAPON_ITEM_TYPE, weaponKey: `chest:${defindex}:1` },
		}
	);
	return { card, itemId: _id };
}

/** The player got a copy some hours ago. */
const got = (userId: Oid, itemId: Oid, serial: number, hoursAgo: number) =>
	ItemHistoryModel.create({
		at: new Date(Date.now() - hoursAgo * HOUR),
		event: "created",
		holderId: userId,
		itemId,
		location: "inventory",
		seq: 0,
		serial,
		toUserId: userId,
		userIds: [userId],
	});

/** The reader, and how often it went through a whole history. */
function counted(longFrom: number) {
	let whole = 0;
	const found = keepFoundCards((userId, since) => {
		whole += since ? 0 : 1;
		return readFoundCards(userId, since);
	}, longFrom);
	return { found, whole: () => whole };
}

test("a long history is read in full once, and a new weapon goes on top", async () => {
	const { userId } = await makePlayer("Collector");
	const gun = await weapon(SCATTERGUN);
	const launcher = await weapon(ROCKET_LAUNCHER);
	await got(userId, gun.itemId, 1, 24);
	const { found, whole } = counted(1);
	expect(await found(userId)).toEqual([gun.card]);
	expect(await found(userId)).toEqual([gun.card]);
	await got(userId, launcher.itemId, 2, 0);
	const both = [gun.card, launcher.card].sort((a, b) => a - b);
	expect(await found(userId)).toEqual(both);
	expect(whole()).toBe(1);
});

test("an entry that comes in late is found too", async () => {
	const { userId } = await makePlayer("Collector");
	const gun = await weapon(SCATTERGUN);
	const launcher = await weapon(ROCKET_LAUNCHER);
	await got(userId, gun.itemId, 1, 24);
	const { found, whole } = counted(1);
	expect(await found(userId)).toEqual([gun.card]);
	await got(userId, launcher.itemId, 2, 5);
	const both = [gun.card, launcher.card].sort((a, b) => a - b);
	expect(await found(userId)).toEqual(both);
	expect(whole()).toBe(2);
});

test("a short history is read each time, and one player's weapons are not another's", async () => {
	const ann = await makePlayer("Ann");
	const bob = await makePlayer("Bob");
	const gun = await weapon(SCATTERGUN);
	await got(ann.userId, gun.itemId, 1, 24);
	const { found, whole } = counted(2);
	expect(await found(ann.userId)).toEqual([gun.card]);
	expect(await found(ann.userId)).toEqual([gun.card]);
	expect(whole()).toBe(2);
	expect(await found(bob.userId)).toEqual([]);
});
