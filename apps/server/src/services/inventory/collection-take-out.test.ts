// The collection book holds the slotted copy and gives it back (#1821): the
// same copy with all that was on it, never two, out of reach in between, and
// XP only once per item and per copy.
import { describe, expect, test } from "bun:test";
import {
	BankItemModel,
	CollectionSlotModel,
	InventoryItemModel,
	mongoose,
	ProfileModel,
	StoreItemModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { createListing } from "../market/listings";
import { acceptOffer } from "../market/trades";
import { invalidateStoreCatalog } from "./catalog-cache";
import { slotIntoCollection, takeOutOfCollection } from "./collection";
import { collectionBook } from "./collection-book";
import { wrapItem } from "./gift-wrap";
import { ensureGiftWrapItem, GIFT_WRAP_ID } from "./gift-wrap-item";
import {
	actor,
	entriesOf,
	eventsOf,
	giveCopy,
	makePlayer,
	makeStoreItem,
	type Oid,
	type Player,
	rowIdOf,
	sendTrade,
	setupHistoryDb,
} from "./history-test-helpers";
import { holdItems } from "./holds";
import { deleteItem, sellItem, setFavourite } from "./items";
import { equipItem } from "./loadout";
import { itemOwnership } from "./ownership-counts";
import { applyItem } from "./use";

setupHistoryDb();

const makeTradable = async () => {
	const item = await makeStoreItem({ name: "Party Hat", type: "Trail" });
	await StoreItemModel.updateOne(
		{ _id: item._id },
		{ $set: { isTradable: true } }
	);
	return item;
};

const slotOf = async ({ userId }: Player, itemId: Oid): Promise<string> => {
	const slot = await CollectionSlotModel.findOne({ itemId, userId }).lean();
	if (!slot) {
		throw new Error("not in the book");
	}
	return String(slot._id);
};

/** Take the player's copy of `itemId` out of the book. */
const takeOut = async (player: Player, itemId: Oid) =>
	takeOutOfCollection(player, await slotOf(player, itemId));

const scoreOf = async ({ userId }: Player) =>
	(await ProfileModel.findOne({ userId }).lean())?.score ?? 0;

/** Copies of `serial` a player or a hold has: more than one is a duplicate. */
const copiesOf = async (serial: number) =>
	(await InventoryItemModel.countDocuments({ serial })) +
	(await BankItemModel.countDocuments({ deleted: false, serial }));

/** No such copy in the backpack, in the words of each service. */
const MISSING = /NOT_FOUND|UNAVAILABLE/;

/** The error code of a refused call. */
const codeOf = (call: Promise<unknown>): Promise<string> =>
	call.then(
		() => "done",
		(error: { code?: string }) => error.code ?? String(error)
	);

describe("in and out", () => {
	test("the same copy comes back with all that was on it", async () => {
		const player = await makePlayer("Scout");
		const hat = await makeStoreItem();
		const { id, serial } = await giveCopy(player, hat._id);
		const heldUntil = new Date(Date.now() + 86_400_000);
		await InventoryItemModel.updateOne(
			{ _id: id },
			{
				$set: {
					favourite: true,
					heldUntil,
					level: 77,
					paint: { at: new Date(), key: "pink-as-hell", spec: "#ff69b4" },
					unusual: 13,
				},
			}
		);
		const before = await InventoryItemModel.findById(id).lean();
		await slotIntoCollection(player, id);
		expect(await InventoryItemModel.findById(id).lean()).toBeNull();
		const slot = await CollectionSlotModel.findOne({ serial }).lean();
		const held = await BankItemModel.findOne({ serial }).lean();
		expect(String(slot?.heldItemId)).toBe(String(held?._id));
		expect(await eventsOf(serial)).toEqual(["created", "banked"]);

		const out = await takeOut(player, hat._id);
		expect(out.id).toBe(id);
		expect(out.item.itemId).toBe(String(hat._id));
		const after = await InventoryItemModel.findById(id).lean();
		expect(after).toMatchObject({
			favourite: true,
			heldUntil,
			level: 77,
			serial,
			unusual: 13,
		});
		expect(after?.paint).toEqual(before?.paint);
		expect(await copiesOf(serial)).toBe(1);
		expect(await CollectionSlotModel.countDocuments({})).toBe(0);
		expect((await entriesOf(serial)).at(-1)).toMatchObject({
			event: "unbanked",
			location: "inventory",
			refType: "CollectionSlot",
			via: "collection",
		});
	});

	test("one copy of an old stack, the rest stays", async () => {
		const player = await makePlayer("Soldier");
		const hat = await makeStoreItem();
		const { id } = await giveCopy(player, hat._id);
		await InventoryItemModel.updateOne({ _id: id }, { $set: { quantity: 3 } });
		await slotIntoCollection(player, id);
		expect((await InventoryItemModel.findById(id).lean())?.quantity).toBe(2);
		const out = await takeOut(player, hat._id);
		expect(out.id).not.toBe(id);
		const rows = await InventoryItemModel.find({ itemId: hat._id }).lean();
		expect(rows.map(({ quantity }) => quantity ?? 1).toSorted()).toEqual([
			1, 2,
		]);
	});

	test("the owner's book shows the copy, others get no entry id", async () => {
		const player = await makePlayer("Pyro");
		const other = await makePlayer("Spy");
		const hat = await makeStoreItem({ type: "Trail" });
		// The book reads the catalogue from memory.
		invalidateStoreCatalog();
		const { id } = await giveCopy(player, hat._id);
		await slotIntoCollection(player, id);
		const find = async (viewer: Player) => {
			const { sections } = await collectionBook(
				player.userId,
				"book",
				viewer === player,
				{ viewerId: viewer.userId }
			);
			return sections
				.flatMap(({ items }) => items)
				.find(({ itemId }) => itemId === String(hat._id));
		};
		expect(await find(player)).toMatchObject({
			owned: true,
			slotId: await slotOf(player, hat._id),
		});
		expect((await find(other))?.slotId).toBeUndefined();
	});

	test("in the book it is no backpack copy, and it still counts once", async () => {
		const player = await makePlayer("Medic");
		const hat = await makeStoreItem();
		const { id } = await giveCopy(player, hat._id);
		const mine = async () => {
			const { now, total } = await itemOwnership(
				player.userId,
				hat._id,
				player.userId
			);
			return [now, total];
		};
		expect(await mine()).toEqual([1, 1]);
		await slotIntoCollection(player, id);
		expect(await mine()).toEqual([0, 1]);
		await takeOut(player, hat._id);
		expect(await mine()).toEqual([1, 1]);
	});

	test("the checklist counts what is in the backpack or in the book", async () => {
		const player = await makePlayer("Checker");
		const [carried, slotted, old, never] = [
			await makeStoreItem({ name: "Carried", type: "Trail" }),
			await makeStoreItem({ name: "Slotted", type: "Trail" }),
			await makeStoreItem({ name: "Old Entry", type: "Trail" }),
			await makeStoreItem({ name: "Never Had", type: "Trail" }),
		];
		// The book reads the catalogue from memory.
		invalidateStoreCatalog();
		await giveCopy(player, carried._id);
		const { id } = await giveCopy(player, slotted._id);
		await slotIntoCollection(player, id);
		// Slotted while that still used the copy up.
		await CollectionSlotModel.create({
			itemId: old._id,
			steamId: player.steamId,
			userId: player.userId,
		});
		const { count, sections } = await collectionBook(
			player.userId,
			"checklist",
			true
		);
		const items = sections.flatMap((section) => section.items);
		const ownedOf = (itemId: Oid) =>
			items.find((item) => item.itemId === String(itemId))?.owned;
		expect(
			[carried, slotted, old, never].map(({ _id }) => ownedOf(_id))
		).toEqual([true, true, true, false]);
		expect(count).toBe(3);
		// Taking out belongs to the book.
		expect(items.some((item) => item.slotId || item.copy)).toBe(false);
	});
});

describe("XP once", () => {
	test("the same copy again pays nothing", async () => {
		const player = await makePlayer("Heavy");
		const hat = await makeStoreItem();
		const { id } = await giveCopy(player, hat._id);
		expect((await slotIntoCollection(player, id)).reward).toBe(100);
		const paid = await scoreOf(player);
		await takeOut(player, hat._id);
		expect(await scoreOf(player)).toBe(paid);
		expect((await slotIntoCollection(player, id)).reward).toBe(0);
		expect(await scoreOf(player)).toBe(paid);
	});

	test("nor does another copy of the same item", async () => {
		const player = await makePlayer("Sniper");
		const hat = await makeStoreItem();
		const first = await giveCopy(player, hat._id);
		const second = await giveCopy(player, hat._id);
		await slotIntoCollection(player, first.id);
		await takeOut(player, hat._id);
		expect((await slotIntoCollection(player, second.id)).reward).toBe(0);
	});

	test("nor the same copy for its next owner, whose own copy does", async () => {
		const [ann, bob] = [await makePlayer("Ann"), await makePlayer("Bob")];
		const hat = await makeTradable();
		const { id, serial } = await giveCopy(ann, hat._id);
		await slotIntoCollection(ann, id);
		await takeOut(ann, hat._id);
		await acceptOffer(actor(bob), await sendTrade(ann, bob, [id]));
		const passed = await rowIdOf(serial);
		expect((await slotIntoCollection(bob, passed)).reward).toBe(0);
		// A copy nobody was paid for, in the hands of somebody new.
		const cat = await makePlayer("Cat");
		const fresh = await giveCopy(cat, hat._id);
		expect((await slotIntoCollection(cat, fresh.id)).reward).toBe(100);
	});
});

describe("never two copies", () => {
	test("two take-outs at once give one", async () => {
		const player = await makePlayer("Engineer");
		const hat = await makeStoreItem();
		const { id, serial } = await giveCopy(player, hat._id);
		await slotIntoCollection(player, id);
		const slotId = await slotOf(player, hat._id);
		const results = await Promise.allSettled([
			takeOutOfCollection(player, slotId),
			takeOutOfCollection(player, slotId),
		]);
		expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
		expect(await copiesOf(serial)).toBe(1);
		expect(await eventsOf(serial)).toEqual(["created", "banked", "unbanked"]);
	});

	test("two slots at once use one copy", async () => {
		const player = await makePlayer("Demo");
		const hat = await makeStoreItem();
		const copies = [
			await giveCopy(player, hat._id),
			await giveCopy(player, hat._id),
		];
		const results = await Promise.allSettled(
			copies.map(({ id }) => slotIntoCollection(player, id))
		);
		expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
		expect(await CollectionSlotModel.countDocuments({})).toBe(1);
		expect(await InventoryItemModel.countDocuments({})).toBe(1);
		expect(await scoreOf(player)).toBe(100);
	});

	test("an old entry has no copy to give and stays in the book", async () => {
		const player = await makePlayer("Old Timer");
		const hat = await makeStoreItem();
		await CollectionSlotModel.create({
			itemId: hat._id,
			steamId: player.steamId,
			userId: player.userId,
		});
		expect(await codeOf(takeOut(player, hat._id))).toBe("NO_COPY_KEPT");
		expect(await CollectionSlotModel.countDocuments({})).toBe(1);
		expect(await InventoryItemModel.countDocuments({})).toBe(0);
	});

	test("nobody takes out of another player's book", async () => {
		const [player, thief] = [await makePlayer("A"), await makePlayer("B")];
		const hat = await makeStoreItem();
		const { id } = await giveCopy(player, hat._id);
		await slotIntoCollection(player, id);
		const slotId = await slotOf(player, hat._id);
		expect(await codeOf(takeOutOfCollection(thief, slotId))).toBe(
			"NOT_IN_BOOK"
		);
		expect(await slotOf(player, hat._id)).toBe(slotId);
	});
});

describe("out of reach while it is in the book", () => {
	const BLOCKED: Record<string, (p: Player, id: string) => Promise<unknown>> = {
		delete: (p, id) => deleteItem(p, id),
		equip: (p, id) => equipItem(p, id, 1, 1),
		favourite: (p, id) => setFavourite(p, id, true),
		"gift wrap": (p, id) => wrapItem(p, id),
		list: (p, id) => createListing(actor(p), id, 500),
		sell: (p, id) => sellItem(p, id),
		"slot again": (p, id) => slotIntoCollection(p, id),
		stake: (p, id) =>
			withTransaction((session) =>
				holdItems(
					p.userId,
					[id],
					{ refId: new mongoose.Types.ObjectId(), refType: "Coinflip" },
					session
				)
			),
		trade: async (p, id) => sendTrade(p, await makePlayer("Partner"), [id]),
		use: (p, id) => applyItem(p, id),
	};

	for (const [action, run] of Object.entries(BLOCKED)) {
		test(action, async () => {
			const player = await makePlayer("Owner", { credits: 10_000 });
			await ensureGiftWrapItem();
			const paper = await StoreItemModel.findOne({
				legacyId: GIFT_WRAP_ID,
			}).lean();
			if (paper) {
				await giveCopy(player, paper._id);
			}
			const hat = await makeTradable();
			const { id, serial } = await giveCopy(player, hat._id);
			await slotIntoCollection(player, id);
			const held = await BankItemModel.findOne({ serial }).lean();
			// Neither by its old id nor by the id of the held row.
			expect(await codeOf(run(player, id))).toMatch(MISSING);
			expect(await codeOf(run(player, String(held?._id)))).toMatch(MISSING);
			expect(await copiesOf(serial)).toBe(1);
			expect(await eventsOf(serial)).toEqual(["created", "banked"]);
			expect((await takeOut(player, hat._id)).id).toBe(id);
		});
	}
});
