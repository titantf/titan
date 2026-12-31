// The in-game shop says who can buy an item and how many are left (#5273).
import {
	beforeAll,
	beforeEach,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";

import { StoreItemModel } from "@hype/db";

import { setupGameTests } from "../testing/setup";
import { catalogItemDetail } from "./catalog";
import { resetStore, STORE_MODELS, seedItems } from "./test-kit";

const ITEM = 7001;

setDefaultTimeout(30_000);

beforeAll(async () => {
	await setupGameTests([...STORE_MODELS]);
}, 120_000);

beforeEach(async () => {
	await resetStore();
	await seedItems([{ legacyId: ITEM, price: 500 }]);
});

/** The text of the item with these fields. */
async function textWith(fields: Record<string, unknown>) {
	await StoreItemModel.updateOne(
		{ legacyId: ITEM },
		{ $set: { description: "A fine hat.", ...fields } }
	);
	return (await catalogItemDetail(String(ITEM)))?.description;
}

test("an item without a rule keeps its own text", async () => {
	expect(await textWith({})).toBe("A fine hat.");
});

test("Titan+ only and limited are said first", async () => {
	expect(await textWith({ plusOnly: true })).toBe(
		"Only Titan+ players can buy this.\nA fine hat."
	);
	expect(await textWith({ limitSold: 22, shopLimit: 25 })).toBe(
		"Only Titan+ players can buy this. Limited: 3 of 25 left.\nA fine hat."
	);
	expect(await textWith({ limitSold: 25, plusOnly: false })).toBe(
		"Sold out.\nA fine hat."
	);
	expect(await textWith({ description: "", limitSold: 24 })).toBe(
		"Limited: 1 of 25 left."
	);
});

test("an item the shop does not sell has no such line", async () => {
	expect(await textWith({ plusOnly: true, price: 0 })).toBe("A fine hat.");
});
