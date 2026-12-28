// The stored search name (#1744): the pass that mends it, and the searches
// that run in the database.
//
// Run: TEST_DATABASE_URL="mongodb://127.0.0.1:27017/hype_test_item_search?replicaSet=rs0" bun test src/services/inventory/item-search-names.test.ts
import { describe, expect, setDefaultTimeout, test } from "bun:test";

import { itemSearchFilter, StoreItemModel } from "@hype/db";

import { searchRewardItems } from "../challenges/factory-rewards";
import { searchTargets } from "../chemistry/targets";
import { searchSaleItems } from "../commerce/daily-sales-admin";
import { makeItem, setupInventoryDatabase } from "./inventory.fixtures";
import { fixItemSearchNames } from "./item-search-names";

setDefaultTimeout(60_000);
setupInventoryDatabase();

const BLACK_KNIGHT =
	"Name Tag: #5773f1B#6073efl#6a74eea#7374ecc#7c74eak #8575e9K#8e75e7n#9875e5i#a176e4g#aa76e2h#b476e0t";

const makeTag = () =>
	makeItem({ name: BLACK_KNIGHT, quality: "Legendary", type: "Name Tag" });

const found = async (search: string) =>
	(await StoreItemModel.find(itemSearchFilter(search)).lean()).map((item) =>
		String(item._id)
	);

describe("fixItemSearchNames", () => {
	test("mends the name an older rule stored, once", async () => {
		const tag = await makeTag();
		const nuke = await makeItem({ name: "Nuke" });
		await StoreItemModel.updateOne(
			{ _id: tag._id },
			{
				$set: {
					searchName: "LEGENDARY NAME TAG: #5773F1BL#6A74EEA#7374ECCK KNIGHT",
				},
			}
		);
		expect(await found("black knight")).toEqual([]);

		expect(await fixItemSearchNames()).toBe(1);
		expect(await found("black knight")).toEqual([String(tag._id)]);
		expect((await StoreItemModel.findById(tag._id).lean())?.searchName).toBe(
			"LEGENDARY NAME TAG: BLACK KNIGHT"
		);
		expect((await StoreItemModel.findById(nuke._id).lean())?.updatedAt).toEqual(
			nuke.updatedAt
		);

		expect(await fixItemSearchNames()).toBe(0);
	});

	test("mends a row without a search name or a rarity", async () => {
		const { _id } = await makeItem({ name: "Ghost" });
		await StoreItemModel.updateOne(
			{ _id },
			{ $unset: { quality: 1, searchName: 1 } }
		);
		expect(await fixItemSearchNames()).toBe(1);
		expect(await found("ghost")).toEqual([String(_id)]);
		expect(await fixItemSearchNames()).toBe(0);
	});
});

describe("a Halloween spell is found by what it is (#1681)", () => {
	test("a new one, and one saved before the rule once it is mended", async () => {
		const fn = "Item_SpellExorcism";
		const spell = await makeItem({ function: fn, name: "Exorcism" });
		const caller = await makeItem({
			function: "Item_SpellCaller",
			name: "Conjurer",
		});
		const searches = ["spell", "halloween", "exorcism"];
		const id = String(spell._id);
		expect(await Promise.all(searches.map(found))).toEqual([[id], [id], [id]]);

		await StoreItemModel.updateOne(
			{ _id: spell._id },
			{ $set: { searchName: "COMMON EXORCISM" } }
		);
		expect(await found("spell")).toEqual([]);
		expect(await fixItemSearchNames()).toBe(1);
		expect(await found("halloween spell")).toEqual([id]);
		expect(await found("conjurer")).toEqual([String(caller._id)]);
		expect(await fixItemSearchNames()).toBe(0);
	});
});

describe("a multi-colour name tag is found by its words", () => {
	test("in any order, by the database", async () => {
		const id = String((await makeTag())._id);
		await makeItem({ name: "Black Trail", type: "Trail" });
		const searches = ["black knight", "Knight black", "legendary knig"];
		expect(await Promise.all(searches.map(found))).toEqual([[id], [id], [id]]);
		expect(await found("5773f1")).toEqual([]);
		expect(await found("")).toHaveLength(2);
	});

	test("without its accents and with a curly quote, by the database", async () => {
		const pinata = await makeItem({ name: "Piñata" });
		const cry = await makeItem({ name: "You're Next" });
		expect(await found("pinata")).toEqual([String(pinata._id)]);
		expect(await found("piñata")).toEqual([String(pinata._id)]);
		expect(await found("you’re next")).toEqual([String(cry._id)]);
	});

	test("in the staff pickers", async () => {
		const id = String((await makeTag())._id);
		const search = "black knight";
		expect((await searchRewardItems(search)).map((item) => item.id)).toEqual([
			id,
		]);
		expect(
			(await searchTargets(search)).map((item) => String(item._id))
		).toEqual([id]);
		expect((await searchSaleItems(search)).items).toHaveLength(1);
	});
});
