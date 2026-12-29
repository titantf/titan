/// <reference types="bun" />

/**
 * A large backpack is not read whole for the few copies with a mark (#1459):
 * each read of them has a small index (@hype/db models/inventory-indexes.ts).
 */
import { expect, test } from "bun:test";
import { PET_SPECIES } from "@hype/contracts/pets/species";
import {
	InventoryItemModel,
	mongoose,
	ProfileModel,
	StoreItemModel,
} from "@hype/db";
import { InventoryQuery } from "@hype/game-contract";

import { explainFind, profiledReads, readsOn } from "../../testing/plan-checks";
import type { GameProfile, GameServerCtx } from "../game/core/types";
import { inventoryPage } from "../game/items/reads";
import { loadInventorySection } from "../game/items/sections";
import {
	currentOwner,
	makeItem,
	setupInventoryDatabase,
} from "./inventory.fixtures";
import type { Id } from "./items";
import { ownedWearables } from "./loadout-owned";
import { repairedWeapons } from "./loadout-weapons";
import { myOwnedItems } from "./owned-items";
import { livePets } from "./pets/worn";

setupInventoryDatabase();

const PLAIN = 400;
/** Copies with a mark, one of each kind. */
const MARKED = 8;
const [SPECIES] = PET_SPECIES.keys();

/** One owner with many plain copies of a trail, and one copy of every mark. */
async function fillBackpack() {
	const { steamId, userId } = currentOwner();
	const trail = await makeItem({ type: "Trail" });
	const at = new Date();
	const row = (more: Record<string, unknown> = {}) => ({
		_id: new mongoose.Types.ObjectId(),
		createdAt: at,
		favourite: false,
		itemId: trail._id,
		quantity: 1,
		steamId,
		updatedAt: at,
		userId,
		...more,
	});
	const oldest = row({ wrap: { at, by: userId } });
	const plain = Array.from({ length: PLAIN }, () => row());
	const unusual = row({ unusual: 13 });
	// Straight in: the marks are what the reads look for, not whole items.
	await InventoryItemModel.collection.insertMany([
		oldest,
		...plain,
		row({ paint: { at, key: "custom", spec: "FF0000" } }),
		row({ titleSize: { at, percent: 120 } }),
		row({ styles: ["level"] }),
		unusual,
		row({ pet: { species: SPECIES, xp: 0 } }),
		row({ weapon: { classType: 1 } }),
		row({ weapon: { classType: 1, repairs: 1 } }),
	]);
	return { trail, unusual, userId };
}

const docsRead = async (fn: () => Promise<unknown>): Promise<number[]> =>
	readsOn(await profiledReads(fn), "store_inventory").map(
		(op) => op.docsExamined ?? 0
	);

test("the Equip buttons read the marked copies only, and pick the Unusual one", async () => {
	const { trail, unusual, userId } = await fillBackpack();
	const docs = await docsRead(() => ownedWearables(userId));
	expect(docs.length).toBeGreaterThanOrEqual(3);
	expect(Math.max(...docs)).toBeLessThanOrEqual(MARKED);

	const owned = await ownedWearables(userId);
	expect(owned.map((one) => [one.itemId, one.id])).toEqual([
		[String(trail._id), String(unusual._id)],
	]);
});

test("so do the pets, the weapons, the repaired ones and the medals' styles", async () => {
	const { userId } = await fillBackpack();
	const filters = [
		livePets({ userId }),
		{ userId, "weapon.classType": { $exists: true }, wrap: null },
		{ styles: "level", "styles.0": { $exists: true }, userId, wrap: null },
	];
	for (const filter of filters) {
		// biome-ignore lint/performance/noAwaitInLoops: one plan after the other.
		const { docs, plan } = await explainFind(InventoryItemModel.find(filter));
		expect(plan).not.toContain("COLLSCAN");
		expect(docs).toBeGreaterThan(0);
		expect(docs).toBeLessThanOrEqual(MARKED);
	}
	const docs = await docsRead(() => repairedWeapons(userId));
	expect(docs).toEqual([1]);
});

test('"You own" reads only the presents of others, which it leaves out', async () => {
	const { trail, userId } = await fillBackpack();
	const all = await InventoryItemModel.countDocuments({ userId });
	const [present] = await InventoryItemModel.find({ userId, wrap: null })
		.limit(1)
		.lean();
	await InventoryItemModel.updateOne(
		{ _id: present?._id },
		{ $set: { wrap: { at: new Date(), by: new mongoose.Types.ObjectId() } } }
	);

	const docs = await docsRead(() => myOwnedItems(String(userId)));
	expect(docs.length).toBeGreaterThanOrEqual(2);
	expect(Math.max(...docs)).toBeLessThanOrEqual(2);
	expect(await myOwnedItems(String(userId))).toEqual({
		counts: { [String(trail._id)]: all - 1 },
	});
});

test("the backpack in game reads the marked copies only (#4615)", async () => {
	const { trail, userId } = await fillBackpack();
	const { steamId } = currentOwner();
	const at = new Date();
	const copy = { itemId: trail._id, steamId, userId };
	await InventoryItemModel.create([
		{ ...copy, customName: { at, text: "Sparky" } },
		{ ...copy, customText: { at, text: "It glitters." } },
		{ ...copy, strange: { at, kills: 3 } },
		{ ...copy, shiny: true },
	]);
	const read = (query: Record<string, unknown> = {}) =>
		inventoryPage(
			new mongoose.Types.ObjectId(String(userId)),
			0,
			InventoryQuery.parse(query)
		);

	const docs = await docsRead(() => read());
	expect(docs.length).toBeGreaterThanOrEqual(3);
	expect(Math.max(...docs)).toBeLessThanOrEqual(MARKED);

	const all = await InventoryItemModel.countDocuments({ userId });
	const page = await read();
	// The present, the plain ones, then one row for each of the five marks.
	const counts = page.items.map((row) => row.count);
	expect(counts).toEqual([1, all - 6, 1, 1, 1, 1, 1]);
	expect(page.total).toBe(7);
	const second = await read({ limit: 3, page: 2 });
	expect(second).toMatchObject({ page: 2, pages: 3, total: 7 });
	expect(second.items).toEqual(page.items.slice(3, 6));
});

/** What a game server gets of the player's items. */
async function gameItems(userId: Id) {
	const profile = (await ProfileModel.findOne({
		userId,
	}).lean()) as unknown as GameProfile;
	return () =>
		loadInventorySection({
			profile,
			server: {} as GameServerCtx,
			steamId: profile.steamId,
			userId: new mongoose.Types.ObjectId(String(userId)),
		});
}

test("a game server's item list reads only the presents, and leaves them out", async () => {
	const { trail, userId } = await fillBackpack();
	await StoreItemModel.updateOne({ _id: trail._id }, { type: "Passive" });
	const load = await gameItems(userId);
	const all = await InventoryItemModel.countDocuments({ userId });

	const docs = await docsRead(load);
	expect(docs.length).toBeGreaterThanOrEqual(2);
	expect(Math.max(...docs)).toBeLessThanOrEqual(1);

	const section = await load();
	expect(section.used).toBe(all);
	expect(section.byType).toEqual({ Passive: all - 1 });
	expect(Object.values(section.passives)).toEqual([all - 1]);
});

test("copies without a valid item id do not cost a game server the good ones (#4232)", async () => {
	const { trail, userId } = await fillBackpack();
	await StoreItemModel.updateOne({ _id: trail._id }, { type: "Passive" });
	const load = await gameItems(userId);
	const before = await load();

	const at = new Date();
	const broken = [null, "", "12"].map((itemId) => ({
		_id: new mongoose.Types.ObjectId(),
		createdAt: at,
		itemId,
		quantity: 1,
		updatedAt: at,
		userId,
	}));
	// Straight in: the model refuses such an id.
	await InventoryItemModel.collection.insertMany(broken);

	expect(await load()).toEqual({
		...before,
		used: before.used + broken.length,
	});
	expect(Object.values(before.passives)).toHaveLength(1);
});
