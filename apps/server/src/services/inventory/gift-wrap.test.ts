// Gift Wrap (#1351): one Gift Wrap turns a tradable copy into a present, the
// present changes hands in a trade, and its new owner unwraps it to an item
// that says who gave it. Until then only the wrapper sees what is inside, while
// they have it, on the site and in the game's backpack, and the present can
// only be sent (./gift-send.test.ts) or traded.
import { describe, expect, test } from "bun:test";
import { PRESENT_NAME } from "@hype/contracts/gift-wrap";
import { InventoryItemModel, StoreItemModel } from "@hype/db";
import { InventoryPageSchema, InventoryQuery } from "@hype/game-contract";

import { inventoryDetail, inventoryPage } from "../game/items/reads";
import { createListing } from "../market/listings";
import { acceptOffer } from "../market/trades";
import { openChest } from "./chests";
import { giftWrapState, unwrapItem, wrapItem } from "./gift-wrap";
import { ensureGiftWrapItem, GIFT_WRAP_ID } from "./gift-wrap-item";
import { GOLDEN_KEY_FUNCTION } from "./golden-key";
import {
	actor,
	eventsOf,
	giveCopy,
	makePlayer,
	makeStoreItem,
	type Player,
	rowIdOf,
	sendTrade,
	setupHistoryDb,
} from "./history-test-helpers";
import { deleteItem, sellItem } from "./items";
import { equipItem } from "./loadout";
import { inspectItem, listInventory } from "./queries";
import { applyItem } from "./use";

setupHistoryDb();

/** A tradable hat of `player`, and `wraps` Gift Wraps. */
async function hatAndWraps(player: Player, wraps = 1) {
	await ensureGiftWrapItem();
	const paper = await StoreItemModel.findOne({ legacyId: GIFT_WRAP_ID }).lean();
	if (!paper) {
		throw new Error("no Gift Wrap in the catalog");
	}
	for (let i = 0; i < wraps; i += 1) {
		// biome-ignore lint/performance/noAwaitInLoops: one copy after the other
		await giveCopy(player, paper._id);
	}
	const hat = await makeStoreItem({ name: "Party Hat", type: "Trail" });
	await StoreItemModel.updateOne(
		{ _id: hat._id },
		{ $set: { isTradable: true } }
	);
	return { hat, paper, ...(await giveCopy(player, hat._id)) };
}

/** The error code of a refused call. */
const codeOf = (call: Promise<unknown>): Promise<string> =>
	call.then(
		() => "done",
		(error: { code?: string }) => error.code ?? String(error)
	);

const wrapsLeft = (player: Player, itemId: Player["userId"]) =>
	InventoryItemModel.countDocuments({ itemId, userId: player.userId });

const seen = async (id: string, by: Player) =>
	(await inspectItem(id, { id: String(by.userId) }))?.item;

/** The player's inventory page on the site, as `by` gets it. */
const listed = async (
	player: Player,
	by: Player,
	filters: Record<string, unknown> = {}
) => {
	const { items } = await listInventory(
		player.userId,
		{ limit: 20, mode: "inspect", order: 3, page: 1, ...filters } as never,
		{ id: String(by.userId) }
	);
	return items.map((item) => item.name);
};

const inGame = async (player: Player, query: Record<string, unknown> = {}) =>
	InventoryPageSchema.parse(
		await inventoryPage(player.userId, 0, InventoryQuery.parse(query))
	).items;

describe("a present from one player to another", () => {
	test("wrap, trade, unwrap: the item says who gave it", async () => {
		const dana = await makePlayer("Dana");
		const kim = await makePlayer("Kim");
		const { id, paper, serial } = await hatAndWraps(dana);

		await wrapItem(dana, id);
		expect(await wrapsLeft(dana, paper._id)).toBe(0);
		expect((await seen(id, dana))?.wrap?.self).toBe(true);

		await acceptOffer(actor(kim), await sendTrade(dana, kim, [id]));
		const got = await rowIdOf(serial);
		const present = await seen(got, kim);
		expect(present?.wrap).toMatchObject({ by: { name: "Dana" }, self: false });
		expect(present?.name).toBe(PRESENT_NAME);
		// What is inside does not leave the server for anyone but Dana.
		expect(
			JSON.stringify(await inspectItem(got, { id: String(kim.userId) }))
		).not.toContain("Party Hat");
		expect(await listed(kim, kim)).toEqual([PRESENT_NAME]);
		expect(await listed(kim, kim, { search: "party" })).toEqual([]);
		expect(await listed(kim, kim, { mode: "group" })).toEqual([]);
		expect(await listed(kim, kim, { mode: "sell" })).toEqual([]);
		// Sent, it is no longer Dana's to look into (#1778).
		expect(await listed(kim, dana, { search: "party" })).toEqual([]);

		await unwrapItem(kim, got);
		const opened = await seen(got, kim);
		expect(opened?.name).toBe("Party Hat");
		expect(opened?.wrap ?? null).toBeNull();
		expect(opened?.gift).toMatchObject({
			giver: { name: "Dana" },
			kind: "gift",
			via: "gift_wrap",
		});
		expect(opened?.serial).toBe(serial);
		const events = await eventsOf(serial);
		expect(events.filter((e) => e === "wrapped")).toHaveLength(1);
		expect(events.filter((e) => e === "unwrapped")).toHaveLength(1);
		expect(await codeOf(unwrapItem(kim, got))).toBe("NOT_WRAPPED");
	});

	test("the wrapper opens their own present: no mark, the Gift Wrap stays spent", async () => {
		const dana = await makePlayer("Dana");
		const { id, paper } = await hatAndWraps(dana);
		await wrapItem(dana, id);
		await unwrapItem(dana, id);
		const item = await seen(id, dana);
		expect(item?.wrap ?? null).toBeNull();
		expect(item?.gift ?? null).toBeNull();
		expect(await wrapsLeft(dana, paper._id)).toBe(0);
	});
});

describe("which Gift Wrap is spent (#4322)", () => {
	test("a plain one first, a favourited one only when it is the last", async () => {
		const dana = await makePlayer("Dana");
		const { hat, id, paper } = await hatAndWraps(dana, 3);
		const wraps = () =>
			InventoryItemModel.find({ itemId: paper._id }).sort({ _id: 1 }).lean();
		const [first, second] = await wraps();
		// The oldest is the favourite; the next one had a star that was removed.
		await InventoryItemModel.updateOne(
			{ _id: first?._id },
			{ $set: { favourite: true } }
		);
		await InventoryItemModel.updateOne(
			{ _id: second?._id },
			{ $set: { favourite: false } }
		);
		await wrapItem(dana, id);
		await wrapItem(dana, (await giveCopy(dana, hat._id)).id);
		expect((await wraps()).map((w) => String(w._id))).toEqual([
			String(first?._id),
		]);
		await wrapItem(dana, (await giveCopy(dana, hat._id)).id);
		expect(await wraps()).toHaveLength(0);
	});
});

test("a Gift Wrap in an open trade is spent only when no other is left", async () => {
	const dana = await makePlayer("Dana");
	const kim = await makePlayer("Kim");
	const { hat, id, paper } = await hatAndWraps(dana, 2);
	const wraps = () =>
		InventoryItemModel.find({ itemId: paper._id }).sort({ _id: 1 }).lean();
	const offered = String((await wraps())[0]?._id);
	await sendTrade(dana, kim, [offered]);
	await wrapItem(dana, id);
	expect((await wraps()).map((w) => String(w._id))).toEqual([offered]);
	await wrapItem(dana, (await giveCopy(dana, hat._id)).id);
	expect(await wraps()).toHaveLength(0);
});

describe("in the game's backpack", () => {
	test("a present hides what is inside, and shows who gave it once opened", async () => {
		const dana = await makePlayer("Dana");
		const kim = await makePlayer("Kim");
		const { hat, id, serial } = await hatAndWraps(dana);
		// Kim has the same hat: the present must not add to its count.
		const own = await giveCopy(kim, hat._id);
		await wrapItem(dana, id);
		// Dana reads what is inside where the present is opened up, not before.
		expect((await inGame(dana)).map((r) => r.name)).toEqual([PRESENT_NAME]);
		expect(await inGame(dana, { q: "party" })).toEqual([]);
		expect((await inventoryDetail(dana.userId, 0, id))?.description).toContain(
			"Only you can see what is inside: Party Hat."
		);

		await acceptOffer(actor(kim), await sendTrade(dana, kim, [id]));
		const got = await rowIdOf(serial);
		const rows = await inGame(kim);
		expect(rows.map((r) => [r.name, r.count, r.inventoryId])).toEqual([
			[PRESENT_NAME, 1, got],
			["Party Hat", 1, own.id],
		]);
		expect(rows[0]).toMatchObject({ function: "", itemRef: "" });
		expect(await inGame(kim, { q: "party" })).toHaveLength(1);
		expect((await inventoryDetail(kim.userId, 0, own.id))?.count).toBe(1);

		const present = await inventoryDetail(kim.userId, 0, got);
		expect(present).toMatchObject({
			description:
				"From Dana. Unwrap it in your inventory on the website to see what is inside.",
			equipSlots: [],
			name: PRESENT_NAME,
			sellable: false,
		});
		expect(JSON.stringify(present)).not.toContain("Party Hat");

		await unwrapItem(kim, got);
		expect((await inGame(kim)).map((r) => [r.name, r.count])).toEqual([
			["Party Hat", 2],
		]);
		const opened = await inventoryDetail(kim.userId, 0, got);
		expect(opened?.description).toContain("Gifted by Dana · ");
	});
});

describe("a present in a grouped list (#1624)", () => {
	test("on its own on top, without a word on what is inside", async () => {
		const dana = await makePlayer("Dana");
		const kim = await makePlayer("Kim");
		const { hat, id } = await hatAndWraps(dana);
		await giveCopy(kim, hat._id);
		await giveCopy(kim, hat._id);
		await wrapItem(dana, id);
		await acceptOffer(actor(kim), await sendTrade(dana, kim, [id]));
		const ask = (filters: Record<string, unknown> = {}) =>
			listInventory(
				kim.userId,
				{
					limit: 20,
					mode: "group",
					order: 1,
					page: 1,
					presents: true,
					...filters,
				} as never,
				{ id: String(kim.userId) }
			);
		const names = async (filters?: Record<string, unknown>) =>
			(await ask(filters)).items.map(({ count, name }) => [name, count]);

		const all = await ask();
		expect(all.total).toBe(2);
		expect(all.items.map(({ count, name }) => [name, count])).toEqual([
			[PRESENT_NAME, 1],
			["Party Hat", 2],
		]);
		expect(JSON.stringify(all.items[0])).not.toContain("Party Hat");
		// One row a page: the present, then the hats.
		expect(await names({ limit: 1 })).toEqual([[PRESENT_NAME, 1]]);
		expect(await names({ limit: 1, page: 2 })).toEqual([["Party Hat", 2]]);
		// A filter would tell what is inside, and without `presents` none show.
		expect(await names({ category: "Trail" })).toEqual([["Party Hat", 2]]);
		expect(await names({ presents: false })).toEqual([["Party Hat", 2]]);
	});
});

describe("what Gift Wrap refuses", () => {
	test("without a Gift Wrap nothing is wrapped", async () => {
		const dana = await makePlayer("Dana");
		const { id } = await hatAndWraps(dana, 0);
		expect(await codeOf(wrapItem(dana, id))).toBe("NO_GIFT_WRAP");
		expect((await seen(id, dana))?.wrap ?? null).toBeNull();
	});

	test("untradable, favourited and wrapped items, and the Gift Wrap itself", async () => {
		const dana = await makePlayer("Dana");
		const { hat, id, paper } = await hatAndWraps(dana, 3);
		const set = (fields: Record<string, unknown>) =>
			InventoryItemModel.updateOne({ _id: id }, { $set: fields });

		await StoreItemModel.updateOne({ _id: hat._id }, { isTradable: false });
		expect(await codeOf(wrapItem(dana, id))).toBe("NOT_WRAPPABLE");
		await StoreItemModel.updateOne({ _id: hat._id }, { isTradable: true });
		await set({ favourite: true });
		expect(await codeOf(wrapItem(dana, id))).toBe("NOT_WRAPPABLE");
		await set({ favourite: false });
		const wrap = await InventoryItemModel.findOne({ itemId: paper._id }).lean();
		expect(await codeOf(wrapItem(dana, String(wrap?._id)))).toBe(
			"NOT_WRAPPABLE"
		);
		await wrapItem(dana, id);
		expect(await codeOf(wrapItem(dana, id))).toBe("NOT_WRAPPABLE");
		expect((await giftWrapState(dana, id, null)).wraps).toBe(2);
	});

	test("two wraps at the same moment spend one Gift Wrap", async () => {
		const dana = await makePlayer("Dana");
		const { id, paper } = await hatAndWraps(dana, 2);
		const codes = await Promise.all([
			codeOf(wrapItem(dana, id)),
			codeOf(wrapItem(dana, id)),
		]);
		expect(codes.filter((code) => code === "done")).toHaveLength(1);
		expect(await wrapsLeft(dana, paper._id)).toBe(1);
	});

	test("another player's item, and selling a present to the shop", async () => {
		const dana = await makePlayer("Dana");
		const kim = await makePlayer("Kim");
		const { id } = await hatAndWraps(dana);
		expect(await codeOf(wrapItem(kim, id))).not.toBe("done");
		await wrapItem(dana, id);
		expect(await codeOf(sellItem(dana, id))).toBe("ITEM_WRAPPED");
		expect((await seen(id, dana))?.wrap?.self).toBe(true);
	});

	test("a present is never worn, listed, deleted or opened", async () => {
		const dana = await makePlayer("Dana");
		const { hat, id } = await hatAndWraps(dana);
		await wrapItem(dana, id);
		expect(await codeOf(equipItem(dana, id, 0, 5))).toBe("ITEM_WRAPPED");
		expect(await codeOf(createListing(actor(dana), id, 700))).toBe(
			"ITEM_WRAPPED"
		);
		expect(await codeOf(deleteItem(dana, id))).toBe("ITEM_WRAPPED");
		expect(await codeOf(openChest(dana, id))).toBe("ITEM_WRAPPED");
		expect(await wrapsLeft(dana, hat._id)).toBe(1);
		expect((await seen(id, dana))?.wrap?.self).toBe(true);
	});

	test("a present is never used up, and a refused use changes nothing", async () => {
		const dana = await makePlayer("Dana");
		await hatAndWraps(dana);
		const key = await makeStoreItem({
			function: GOLDEN_KEY_FUNCTION,
			name: "Golden Key",
			type: "Consumable",
		});
		await StoreItemModel.updateOne(
			{ _id: key._id },
			{ $set: { isTradable: true } }
		);
		const { id } = await giveCopy(dana, key._id);
		await wrapItem(dana, id);
		expect(await codeOf(applyItem(dana, id))).toBe("ITEM_WRAPPED");
		// Had the first try armed the key, this one would say so instead.
		expect(await codeOf(applyItem(dana, id))).toBe("ITEM_WRAPPED");
		expect(await wrapsLeft(dana, key._id)).toBe(1);
	});
});
