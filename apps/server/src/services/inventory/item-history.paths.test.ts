// Item history: every way a copy is created, used or destroyed in the
// inventory and shop services writes exactly one correct entry, in the same
// transaction as the movement. (Market, trades and games:
// item-history.moves.test.ts.)
import { describe, expect, test } from "bun:test";
import {
	InventoryItemModel,
	ItemHistoryAppendOnlyError,
	ItemHistoryModel,
	ProfileModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { buyGiftCard, buyItem } from "../commerce/shop";
import { consumeVotingTickets } from "../workshop/tickets";
import { craftSet, openChest } from "./chests";
import { slotIntoCollection } from "./collection";
import {
	entriesOf,
	entriesOfItem,
	eventsOf,
	makePlayer,
	makeStoreItem,
	serialOfRow,
	setupHistoryDb,
} from "./history-test-helpers";
import { endCopies } from "./item-gateway";
import { deleteItem, grantItems, grantItemToMany, sellItem } from "./items";
import { grantTitanium } from "./titanium";
import { applyItem } from "./use";

setupHistoryDb();

const owner = (p: { steamId: string; userId: unknown }) =>
	p as { steamId: string; userId: never };

describe("creation", () => {
	test("a grant writes one `created` entry per copy with its cause and a new serial", async () => {
		const player = await makePlayer("finder");
		const item = await makeStoreItem();
		const ids = await grantItems(owner(player), item._id, 3, undefined, {
			cause: { origin: "drop", ref: { id: "evt-1", type: "GameEvent" } },
		});
		expect(ids).toHaveLength(3);
		const rows = await InventoryItemModel.find({
			userId: player.userId,
		}).lean();
		const serials = rows.map((r) => r.serial);
		expect(new Set(serials).size).toBe(3);
		const entries = await entriesOfItem(item._id);
		expect(entries).toHaveLength(3);
		for (const entry of entries) {
			expect(entry).toMatchObject({
				event: "created",
				location: "inventory",
				origin: "drop",
				recorded: true,
				refId: "evt-1",
				refType: "GameEvent",
				seq: 0,
			});
			expect(String(entry.holderId)).toBe(String(player.userId));
			expect(String(entry.toUserId)).toBe(String(player.userId));
			expect(serials).toContain(entry.serial);
		}
	});

	test("a shop purchase is `shop`, a purchase for somebody else is a `gift` from the buyer", async () => {
		const buyer = await makePlayer("buyer", { credits: 10_000 });
		const friend = await makePlayer("friend");
		const hat = await makeStoreItem({ price: 500 });
		const card = await makeStoreItem({
			function: "Item_Gift5",
			name: "$5 Gift Card",
			price: 500,
		});
		const bought = await buyItem(
			buyer.userId,
			String(hat._id),
			crypto.randomUUID()
		);
		const [own] = await entriesOfItem(hat._id);
		expect(own).toMatchObject({
			event: "created",
			origin: "shop",
			refId: bought.purchaseId,
			refType: "ShopPurchase",
		});
		expect(own?.actorId).toBeUndefined();

		await buyGiftCard(
			buyer.userId,
			String(card._id),
			String(friend.userId),
			crypto.randomUUID()
		);
		const [gift] = await entriesOfItem(card._id);
		expect(gift).toMatchObject({ event: "created", origin: "gift" });
		expect(String(gift?.toUserId)).toBe(String(friend.userId));
		expect(String(gift?.actorId)).toBe(String(buyer.userId));
	});

	test("a failed purchase rolls back: no copy, no entry", async () => {
		const poor = await makePlayer("poor", { credits: 10 });
		const hat = await makeStoreItem({ price: 500 });
		await expect(
			buyItem(poor.userId, String(hat._id), crypto.randomUUID())
		).rejects.toMatchObject({ code: "INSUFFICIENT_FUNDS" });
		expect(await InventoryItemModel.countDocuments({})).toBe(0);
		expect(await ItemHistoryModel.countDocuments({})).toBe(0);
	});

	test("a transaction that fails after the grant leaves no entry", async () => {
		const player = await makePlayer("unlucky");
		const item = await makeStoreItem();
		await expect(
			withTransaction(async (session) => {
				await grantItems(owner(player), item._id, 2, session, {
					cause: { origin: "reward" },
				});
				throw new Error("later step failed");
			})
		).rejects.toThrow("later step failed");
		expect(await InventoryItemModel.countDocuments({})).toBe(0);
		expect(await ItemHistoryModel.countDocuments({})).toBe(0);
	});

	test("a staff grant names the staff member", async () => {
		const staff = await makePlayer("admin");
		const player = await makePlayer("lucky");
		const base = await makeStoreItem({ quality: "Legendary" });
		const res = await grantTitanium(
			{ name: staff.name, steamId: staff.steamId, userId: staff.userId },
			owner(player),
			base._id
		);
		const [entry] = await entriesOf(await serialOfRow(res.inventoryId));
		expect(entry).toMatchObject({ event: "created", origin: "staff" });
		expect(String(entry?.actorId)).toBe(String(staff.userId));
	});

	test("one copy for many players in one write (community reward)", async () => {
		const players = await Promise.all(
			["a", "b", "c"].map((name) => makePlayer(name))
		);
		const item = await makeStoreItem();
		await withTransaction((session) =>
			grantItemToMany(players.map(owner), item._id, session, {
				activity: "community-challenge",
				origin: "reward",
			})
		);
		const entries = await entriesOfItem(item._id);
		expect(entries).toHaveLength(3);
		expect(new Set(entries.map((e) => String(e.toUserId))).size).toBe(3);
	});
});

describe("chests and crafts", () => {
	test("opening a chest ends the chest and creates what came out of it", async () => {
		const player = await makePlayer("opener");
		// A Common chest drops a priced Common item (3% of the time the next rarity).
		const chest = await makeStoreItem({
			function: "Chest",
			name: "Chest",
			price: 0,
			quality: "Common",
		});
		const prizes = await Promise.all(
			["Common", "Uncommon"].map((quality) =>
				makeStoreItem({ name: `Prize ${quality}`, price: 300, quality })
			)
		);
		const [chestRow] = await grantItems(
			owner(player),
			chest._id,
			1,
			undefined,
			{
				cause: { origin: "shop" },
			}
		);
		const chestSerial = await serialOfRow(String(chestRow));
		const opened = await openChest(owner(player), String(chestRow));
		expect(await eventsOf(chestSerial)).toEqual(["created", "used"]);
		const [, used] = await entriesOf(chestSerial);
		expect(used).toMatchObject({
			holderId: null,
			location: "gone",
			via: "opened",
		});
		const [found] = await entriesOf(await serialOfRow(opened.inventoryId));
		expect(found).toMatchObject({ event: "created", origin: "chest" });
		expect(String(found?.sourceItemId)).toBe(String(chest._id));
		expect(prizes.map((p) => String(p._id))).toContain(opened.item.itemId);
	});

	test("crafting a card set ends every card and creates the rewards as crafts", async () => {
		const player = await makePlayer("crafter");
		// Series 1 is legacy ids 3201.. in the catalogue the craft reads.
		const { CARD_SERIES } = await import("./catalog");
		const [series] = CARD_SERIES;
		if (!series) {
			throw new Error("no card series");
		}
		const [from, to] = series.set.ranges?.[0] ?? [0, -1];
		const cards = await Promise.all(
			Array.from({ length: to - from + 1 }, (_, i) =>
				makeStoreItem({
					legacyId: from + i,
					name: `Card ${i}`,
					price: 0,
					type: "Trading Card",
				})
			)
		);
		for (const quality of ["Common", "Uncommon", "Rare", "Epic", "Legendary"]) {
			// biome-ignore lint/performance/noAwaitInLoops: test steps run one after another
			await makeStoreItem({ name: `Crate ${quality}`, quality });
		}
		const cardSerials: number[] = [];
		for (const card of cards) {
			// biome-ignore lint/performance/noAwaitInLoops: test steps run one after another
			const [id] = await grantItems(owner(player), card._id, 1, undefined, {
				cause: { origin: "drop" },
			});
			cardSerials.push(await serialOfRow(String(id)));
		}
		const before = await ItemHistoryModel.countDocuments({ event: "created" });
		const rewards = await craftSet(owner(player), series.id);
		for (const serial of cardSerials) {
			// biome-ignore lint/performance/noAwaitInLoops: test steps run one after another
			const [, end] = await entriesOf(serial);
			expect(end).toMatchObject({ event: "used", via: "craft" });
		}
		const crafted = await ItemHistoryModel.find({ origin: "craft" }).lean();
		expect(crafted).toHaveLength(rewards.reduce((n, r) => n + r.quantity, 0));
		expect(await ItemHistoryModel.countDocuments({ event: "created" })).toBe(
			before + crafted.length
		);
	});
});

describe("use and destruction", () => {
	test("using, selling back, deleting and slotting each end the copy once", async () => {
		const player = await makePlayer("user", { credits: 0 });
		const refund = await makeStoreItem({
			function: "Item_Refund",
			name: "Refund",
		});
		const hat = await makeStoreItem({ price: 1000 });
		const give = async (itemId: unknown) => {
			const [id] = await grantItems(
				owner(player),
				itemId as never,
				1,
				undefined,
				{
					cause: { origin: "shop" },
				}
			);
			return { id: String(id), serial: await serialOfRow(String(id)) };
		};
		const used = await give(refund._id);
		await applyItem(owner(player), used.id);
		expect((await entriesOf(used.serial))[1]).toMatchObject({
			event: "used",
			via: "applied",
		});

		const sold = await give(hat._id);
		await sellItem(owner(player), sold.id);
		expect((await entriesOf(sold.serial))[1]).toMatchObject({
			event: "destroyed",
			via: "shop-sell",
		});

		const deleted = await give(hat._id);
		await deleteItem(owner(player), deleted.id);
		expect((await entriesOf(deleted.serial))[1]).toMatchObject({
			event: "destroyed",
			via: "deleted",
		});

		const slotted = await give(hat._id);
		await slotIntoCollection(owner(player), slotted.id);
		expect((await entriesOf(slotted.serial))[1]).toMatchObject({
			event: "used",
			via: "collection",
		});
		for (const copy of [used, sold, deleted, slotted]) {
			// biome-ignore lint/performance/noAwaitInLoops: test steps run one after another
			expect(await eventsOf(copy.serial)).toHaveLength(2);
		}
	});

	test("a double delete ends the copy once", async () => {
		const player = await makePlayer("clicker");
		const hat = await makeStoreItem();
		const [id] = await grantItems(owner(player), hat._id, 1, undefined, {
			cause: { origin: "shop" },
		});
		const serial = await serialOfRow(String(id));
		const results = await Promise.allSettled([
			deleteItem(owner(player), String(id)),
			deleteItem(owner(player), String(id)),
		]);
		expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
		expect(await eventsOf(serial)).toEqual(["created", "destroyed"]);
	});

	test("a refund removes the copies that still exist, each with an entry", async () => {
		const player = await makePlayer("refunded");
		const pack = await makeStoreItem({ name: "EXP Pack" });
		const ids = await grantItems(owner(player), pack._id, 2, undefined, {
			cause: { origin: "shop" },
		});
		const serials = await Promise.all(ids.map((id) => serialOfRow(String(id))));
		const removed = await withTransaction((session) =>
			endCopies(
				player.userId,
				ids,
				{ event: "destroyed", via: "refund" },
				session
			)
		);
		expect(removed).toHaveLength(2);
		for (const serial of serials) {
			// biome-ignore lint/performance/noAwaitInLoops: test steps run one after another
			expect(await eventsOf(serial)).toEqual(["created", "destroyed"]);
		}
	});

	test("an old stack is followed as one row: units are not logged, its end is", async () => {
		const player = await makePlayer("voter");
		const { VOTING_TICKET_LEGACY_ITEM_ID } = await import("@hype/db");
		const ticket = await makeStoreItem({
			legacyId: VOTING_TICKET_LEGACY_ITEM_ID,
			name: "Voting Ticket",
		});
		// A row written before the history: quantity 2, no serial.
		const stack = await InventoryItemModel.create({
			itemId: ticket._id,
			quantity: 2,
			steamId: player.steamId,
			userId: player.userId,
		});
		await withTransaction((session) =>
			consumeVotingTickets(player.userId, 1, session)
		);
		expect(await ItemHistoryModel.countDocuments({})).toBe(0);
		await withTransaction((session) =>
			consumeVotingTickets(player.userId, 1, session)
		);
		expect(await InventoryItemModel.findById(stack._id)).toBeNull();
		const entries = await entriesOfItem(ticket._id);
		expect(entries.map((e) => e.event)).toEqual(["created", "used"]);
		expect(entries[0]).toMatchObject({ origin: "unknown", recorded: false });
		expect(entries[1]).toMatchObject({ via: "tickets" });
	});
});

describe("append only", () => {
	test("the model refuses every update and delete", async () => {
		const player = await makePlayer("keeper");
		const hat = await makeStoreItem();
		await grantItems(owner(player), hat._id, 1, undefined, {
			cause: { origin: "shop" },
		});
		const filter = { itemId: hat._id };
		const attempts = [
			() => ItemHistoryModel.updateOne(filter, { $set: { event: "sold" } }),
			() => ItemHistoryModel.updateMany(filter, { $set: { event: "sold" } }),
			() => ItemHistoryModel.findOneAndUpdate(filter, { $set: { seq: 9 } }),
			() => ItemHistoryModel.deleteOne(filter),
			() => ItemHistoryModel.deleteMany(filter),
			() => ItemHistoryModel.findOneAndDelete(filter),
			() => ItemHistoryModel.replaceOne(filter, { serial: 1 }),
		];
		for (const attempt of attempts) {
			// biome-ignore lint/performance/noAwaitInLoops: test steps run one after another
			await expect(attempt().exec()).rejects.toBeInstanceOf(
				ItemHistoryAppendOnlyError
			);
		}
		const doc = await ItemHistoryModel.findOne(filter);
		if (!doc) {
			throw new Error("entry missing");
		}
		doc.event = "sold";
		await expect(doc.save()).rejects.toBeInstanceOf(ItemHistoryAppendOnlyError);
		expect(await eventsOf(doc.serial)).toEqual(["created"]);
	});

	test("a serial's steps are unique: the same step cannot be written twice", async () => {
		const player = await makePlayer("dupe");
		const hat = await makeStoreItem();
		const [id] = await grantItems(owner(player), hat._id, 1, undefined, {
			cause: { origin: "shop" },
		});
		const serial = await serialOfRow(String(id));
		const [first] = await ItemHistoryModel.find({ serial }).lean();
		await expect(
			ItemHistoryModel.insertMany([{ ...first, _id: undefined }])
		).rejects.toMatchObject({ code: 11_000 });
		expect(await ProfileModel.countDocuments({})).toBe(1);
	});
});
