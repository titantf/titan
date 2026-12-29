// The MvM Cash Pack sizes (#1437): each bigger pack costs more and gives more,
// all are MvM only and refundable, and the pack already in the catalog gets its
// new minimum in the text once, without touching a staff edit.
import { describe, expect, test } from "bun:test";

import { isMvmOnlyItem } from "@hype/contracts/item-modes";
import { StoreItemModel } from "@hype/db";
import { SERVER_SIDE_CONSUMABLES } from "@hype/game-contract";
import {
	BIG_CASH_PACKS,
	fixCashPackPictures,
	fixCashPackText,
	OLD_CASH_PACK_TEXT,
	oldCashPackText,
} from "./cash-packs";
import { makeItem, setupInventoryDatabase } from "./inventory.fixtures";
import { renameCashPacks } from "./item-name-prefixes";
import { MVM_CASH_PACK, RELEASED_ITEMS } from "./released-items";

setupInventoryDatabase();

const description = async (id: unknown) =>
	(await StoreItemModel.findById(id, { description: 1 }).lean())?.description;

describe("MvM Cash Packs (#1437)", () => {
	test("four sizes, each with its quality, price, share and minimum", () => {
		const names = new Set(BIG_CASH_PACKS.map((i) => i.function));
		expect(RELEASED_ITEMS.filter((i) => names.has(i.function))).toEqual(
			BIG_CASH_PACKS
		);
		const packs = [MVM_CASH_PACK, ...BIG_CASH_PACKS];
		expect(packs.map((i) => [i.name, i.quality, i.price])).toEqual([
			["MvM Cash Pack", "Uncommon", 2999],
			["MvM Cash Crate", "Rare", 6999],
			["MvM Cash Cart", "Epic", 14_999],
			["MvM Cash Trolley", "Legendary", 34_999],
		]);
		const texts = [
			"a quarter of the cash the previous wave dropped, at least 500 credits",
			"half of the cash the previous wave dropped, at least 3,000 credits",
			"all of the cash the previous wave dropped, at least 10,000 credits",
			"twice the cash the previous wave dropped, at least 30,000 credits",
		];
		for (const [i, pack] of packs.entries()) {
			expect(pack.description).toContain(texts[i] ?? "missing");
			expect(pack.description).toContain("unranked for the whole team");
		}
	});

	test("MvM only, and given in game so they stay refundable", () => {
		const serverSide: readonly string[] = SERVER_SIDE_CONSUMABLES;
		for (const pack of BIG_CASH_PACKS) {
			expect(isMvmOnlyItem({ function: pack.function })).toBe(true);
			expect(isMvmOnlyItem({ legacyId: pack.legacyId })).toBe(true);
			expect(serverSide).not.toContain(pack.function);
		}
	});

	test("the listed pack gets the new text once; a staff edit stays", async () => {
		const base = { function: "Item_MvMCashPack", type: "Consumable" };
		const old = await makeItem({ ...base, description: OLD_CASH_PACK_TEXT });
		const edited = await makeItem({
			...base,
			description: "Staff text.",
			quality: "Titanium",
		});
		expect(await fixCashPackText()).toBe(1);
		expect(await description(old._id)).toBe(MVM_CASH_PACK.description);
		expect(await description(edited._id)).toBe("Staff text.");
		expect(await fixCashPackText()).toBe(0);
	});

	test("every listed pack learns that it makes the run unranked (#3763)", async () => {
		const packs = [
			[MVM_CASH_PACK, oldCashPackText("a quarter of", 500, "")],
			[BIG_CASH_PACKS[0], oldCashPackText("half of", 3000, "")],
			[BIG_CASH_PACKS[1], oldCashPackText("all of", 10_000, "")],
			[BIG_CASH_PACKS[2], oldCashPackText("twice", 30_000, "")],
		] as const;
		const rows = await Promise.all(
			packs.map(([pack, old]) =>
				makeItem({
					description: old,
					function: pack?.function,
					type: "Consumable",
				})
			)
		);
		expect(packs[0][1]).not.toContain("unranked");
		expect(await fixCashPackText()).toBe(4);
		for (const [i, row] of rows.entries()) {
			// biome-ignore lint/performance/noAwaitInLoops: four rows
			expect(await description(row._id)).toBe(packs[i]?.[0]?.description);
		}
		expect(await fixCashPackText()).toBe(0);
	});

	test("every listed pack names BLU on Attack on Teufort (#4904)", async () => {
		const packs = [
			[MVM_CASH_PACK, oldCashPackText("a quarter of", 500)],
			[BIG_CASH_PACKS[0], oldCashPackText("half of", 3000)],
			[BIG_CASH_PACKS[1], oldCashPackText("all of", 10_000)],
			[BIG_CASH_PACKS[2], oldCashPackText("twice", 30_000)],
		] as const;
		expect(packs[0][1]).toContain("Use it on RED during setup");
		const rows = await Promise.all(
			packs.map(([pack, old]) =>
				makeItem({
					description: old,
					function: pack?.function,
					type: "Consumable",
				})
			)
		);
		expect(await fixCashPackText()).toBe(4);
		const texts = await Promise.all(rows.map((row) => description(row._id)));
		expect(texts).toEqual(packs.map(([pack]) => pack?.description));
		expect(texts[0]).toContain("RED, or BLU after a side vote");
		expect(await fixCashPackText()).toBe(0);
	});

	test("listed packs get their new name and picture once; staff edits stay (#1625)", async () => {
		const olds = [
			["Item_MvMCashPackLarge", "Large MvM Cash Pack", "large"],
			["Item_MvMCashPackHuge", "Huge MvM Cash Pack", "huge"],
			["Item_MvMCashPackJackpot", "Jackpot MvM Cash Pack", "jackpot"],
		] as const;
		const rows = await Promise.all(
			olds.map(([fn, name, size]) =>
				makeItem({
					description: "Staff text.",
					function: fn,
					image: `art/items/mvm-cash-pack-${size}.webp`,
					name,
					price: 1,
					type: "Consumable",
				})
			)
		);
		const edited = await makeItem({
			function: "Item_MvMCashPackHuge",
			image: "images/items/staff.png",
			name: "Wagon of Cash",
			type: "Consumable",
		});
		expect(await renameCashPacks()).toBe(3);
		expect(await fixCashPackPictures()).toBe(3);
		for (const [i, row] of rows.entries()) {
			// biome-ignore lint/performance/noAwaitInLoops: three rows
			const now = await StoreItemModel.findById(row._id).lean();
			expect(now?.name).toBe(BIG_CASH_PACKS[i]?.name ?? "missing");
			expect(now?.image).toBe(BIG_CASH_PACKS[i]?.image ?? "missing");
			expect(now?.price).toBe(1);
			expect(now?.description).toBe("Staff text.");
		}
		const kept = await StoreItemModel.findById(edited._id).lean();
		expect(kept?.name).toBe("Wagon of Cash");
		expect(kept?.image).toBe("images/items/staff.png");
		expect(await renameCashPacks()).toBe(0);
		expect(await fixCashPackPictures()).toBe(0);
	});
});
