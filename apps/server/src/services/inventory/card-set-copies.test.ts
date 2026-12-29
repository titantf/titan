// Which copy of a card a set craft uses up: a plain one that is in no trade
// before the one the player offers, and the offered one when it is the last.
import { beforeEach, describe, expect, test } from "bun:test";
import {
	InventoryItemModel,
	mongoose,
	TradeItemModel,
	TradeOfferModel,
	TradePostModel,
} from "@hype/db";

import { craftSet } from "./chests";
import {
	currentOwner,
	makeItem,
	setupInventoryDatabase,
} from "./inventory.fixtures";
import type { Owner } from "./items";
import { grantItems } from "./testing";

setupInventoryDatabase();

const SERIES_1 = Array.from({ length: 9 }, (_, i) => 3201 + i);

let owner: Owner;
/** The first card of the set. */
let cardId: string;

/** A full set of series 1 and something for every roll of its crate. */
beforeEach(async () => {
	owner = currentOwner();
	for (const quality of ["Uncommon", "Rare", "Epic", "Legendary"]) {
		// biome-ignore lint/performance/noAwaitInLoops: setup
		await makeItem({ price: 100, quality });
	}
	const cards: string[] = [];
	for (const legacyId of SERIES_1) {
		// biome-ignore lint/performance/noAwaitInLoops: setup
		const card = await makeItem({ legacyId, type: "Trading Card" });
		cards.push(String(card._id));
		await grantItems(owner, card._id);
	}
	cardId = cards[0] ?? "";
});

/** The owner's copies of the first card, the oldest first. */
const copies = async () =>
	(
		await InventoryItemModel.find({ itemId: cardId, userId: owner.userId })
			.sort({ _id: 1 })
			.lean()
	).map(({ _id }) => String(_id));

/** One more copy of the first card, newer than the others. */
const another = async () => {
	const [id] = await grantItems(owner, cardId);
	return String(id);
};

/** Puts a copy in a pending trade offer of the owner. */
async function offer(inventoryItemId: string | undefined) {
	const trade = await TradeOfferModel.create({
		partnerId: new mongoose.Types.ObjectId(),
		partnerSteamId: "76561197960265730",
		senderId: owner.userId,
		senderSteamId: owner.steamId,
		status: "pending",
	});
	await TradeItemModel.create({
		inventoryItemId,
		itemId: cardId,
		ownerId: owner.userId,
		tradeId: trade._id,
	});
}

describe("the copy a set craft uses up", () => {
	test("a spare one, not the older one in a trade offer", async () => {
		const [offered] = await copies();
		await another();
		await offer(offered);
		await craftSet(owner, 1);
		expect(await copies()).toEqual([String(offered)]);
	});

	test("a spare one, not the older one in an open trade post", async () => {
		const [posted] = await copies();
		await another();
		await TradePostModel.create({
			code: "cardcopy",
			expiresAt: new Date(Date.now() + 86_400_000),
			has: [{ inventoryItemId: posted, itemId: cardId }],
			slot: 0,
			status: "open",
			steamId: owner.steamId,
			userId: owner.userId,
		});
		await craftSet(owner, 1);
		expect(await copies()).toEqual([String(posted)]);
	});

	test("the one in a trade before a Shiny or a favourite one", async () => {
		const [offered] = await copies();
		const kept = [await another(), await another()];
		await InventoryItemModel.updateOne({ _id: kept[0] }, { shiny: true });
		await InventoryItemModel.updateOne({ _id: kept[1] }, { favourite: true });
		await offer(offered);
		await craftSet(owner, 1);
		expect(await copies()).toEqual(kept);
	});

	test("the one in a trade when it is the last", async () => {
		const [offered] = await copies();
		await offer(offered);
		await craftSet(owner, 1);
		expect(await copies()).toEqual([]);
	});

	test("the oldest one when none is in a trade", async () => {
		const newer = await another();
		await craftSet(owner, 1);
		expect(await copies()).toEqual([newer]);
	});
});
