// Card set badges (#207): every trading card series has one, and each full set
// a player crafted counts once towards it.
import { beforeEach, describe, expect, test } from "bun:test";

import { medalItemDef } from "@hype/contracts/medal-items";
import { InventoryItemModel, mongoose, StoreItemModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import { cardSetsOf } from "../medals/progress";
import { ensureCardSeries } from "./card-series";
import { CARD_SERIES } from "./catalog";
import { craftSet } from "./chests";
import {
	currentOwner,
	makeItem,
	setupInventoryDatabase,
} from "./inventory.fixtures";
import { endCopy } from "./item-gateway";
import type { Owner } from "./items";
import { grantItems } from "./testing";

setupInventoryDatabase();

let owner: Owner;
beforeEach(() => {
	owner = currentOwner();
});

const ownSets = () =>
	cardSetsOf(new mongoose.Types.ObjectId(String(owner.userId)));

describe("card set badges (#207)", () => {
	test("every series has a badge of its name, with five levels", () => {
		for (const { id, title } of CARD_SERIES) {
			const name = title.slice(title.indexOf(": ") + 2);
			expect(medalItemDef(`card-set-${id}-1`)?.name).toBe(`${name} Set I`);
			expect(medalItemDef(`card-set-${id}-5`)?.name).toBe(`${name} Set V`);
		}
		expect(medalItemDef(`card-set-${CARD_SERIES.length + 1}-1`)).toBe(
			undefined
		);
	});

	test("each full set crafted counts once, a lone card does not", async () => {
		await ensureCardSeries();
		await Promise.all(
			["Uncommon", "Rare", "Epic", "Legendary"].map((quality) =>
				makeItem({ price: 100, quality })
			)
		);
		expect(await ownSets()).toEqual([]);
		const cards = await StoreItemModel.find({
			legacyId: { $gte: 3801, $lte: 3808 },
		}).lean();
		await Promise.all(cards.map((card) => grantItems(owner, card._id, 2)));
		await craftSet(owner, 2);
		expect(await ownSets()).toEqual([{ crafted: 1, series: 2 }]);
		// one card of series 3 used up in another craft
		const lone = await StoreItemModel.findOne({ legacyId: 3821 }).lean();
		await grantItems(owner, String(lone?._id));
		await withTransaction((session) =>
			endCopy(
				{ itemId: lone?._id, userId: owner.userId },
				{ event: "used", via: "craft" },
				session
			)
		);
		await craftSet(owner, 2);
		expect(await ownSets()).toEqual([{ crafted: 2, series: 2 }]);
	});

	test("sets crafted from old stacks count too (#6581)", async () => {
		await ensureCardSeries();
		await Promise.all(
			["Uncommon", "Rare", "Epic", "Legendary"].map((quality) =>
				makeItem({ price: 100, quality })
			)
		);
		const cards = await StoreItemModel.find({
			legacyId: { $gte: 3801, $lte: 3808 },
		}).lean();
		await InventoryItemModel.insertMany(
			cards.map((card) => ({
				itemId: card._id,
				quantity: 3,
				steamId: owner.steamId,
				userId: owner.userId,
			}))
		);
		await craftSet(owner, 2);
		await craftSet(owner, 2);
		expect(await ownSets()).toEqual([{ crafted: 2, series: 2 }]);
	});

	test("cards used up in another craft are no set (#6584)", async () => {
		await ensureCardSeries();
		const cards = await StoreItemModel.find({
			legacyId: { $gte: 3801, $lte: 3808 },
		}).lean();
		await Promise.all(cards.map((card) => grantItems(owner, card._id)));
		const ref = {
			id: new mongoose.Types.ObjectId(),
			type: "ChemistrySetProgress",
		};
		await withTransaction(async (session) => {
			for (const card of cards) {
				// biome-ignore lint/performance/noAwaitInLoops: one session does one thing at a time
				await endCopy(
					{ itemId: card._id, userId: owner.userId },
					{ event: "used", ref, via: "craft" },
					session
				);
			}
		});
		expect(await ownSets()).toEqual([]);
	});

	test("a set crafted before its series got more cards still counts (#4057)", async () => {
		await ensureCardSeries();
		// Series 4 had only these five cards at first.
		const cards = await StoreItemModel.find({
			legacyId: { $gte: 3881, $lte: 3885 },
		}).lean();
		expect(cards).toHaveLength(5);
		await Promise.all(cards.map((card) => grantItems(owner, card._id)));
		await withTransaction(async (session) => {
			for (const card of cards) {
				// biome-ignore lint/performance/noAwaitInLoops: one session does one thing at a time
				await endCopy(
					{ itemId: card._id, userId: owner.userId },
					{ event: "used", via: "craft" },
					session
				);
			}
		});
		expect(await ownSets()).toEqual([{ crafted: 1, series: 4 }]);
	});
});
