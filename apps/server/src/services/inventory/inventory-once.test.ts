// #804 proofs for using items: ten uses of one gift card or one chest at
// once take effect exactly once (one ledger row, one drop), and a failure
// in the middle (after the card or chest is gone, before the history is
// written) keeps the item and grants nothing. Shared setup in
// inventory.fixtures.ts.
import { afterEach, beforeEach, describe, expect, test } from "bun:test";

import {
	InventoryItemModel,
	ItemHistoryModel,
	LedgerEntryModel,
} from "@hype/db";
import { type ArmedFailpoint, failOnCall } from "../market/testing/failpoint";
import { openChest } from "./chests";
import {
	credits,
	currentOwner,
	makeItem,
	settle,
	setupInventoryDatabase,
} from "./inventory.fixtures";
import type { Owner } from "./items";
import { grantItems } from "./testing";
import { applyItem } from "./use";

setupInventoryDatabase();

const N = 10;
let owner: Owner;
let armed: ArmedFailpoint | null = null;

beforeEach(() => {
	owner = currentOwner();
});
afterEach(() => {
	armed?.restore();
	armed = null;
});

const itemsHeld = () =>
	InventoryItemModel.countDocuments({ userId: owner.userId });

async function chestWithDrops() {
	const chest = await makeItem({
		function: "Chest",
		price: 100,
		quality: "Rare",
	});
	await makeItem({ price: 500, quality: "Rare" });
	await makeItem({ price: 500, quality: "Epic" });
	const [id] = await grantItems(owner, chest._id);
	return String(id);
}

describe("gift card: once", () => {
	test("10 uses at once credit once, one ledger row", async () => {
		const card = await makeItem({ function: "Item_Gift10", price: 1000 });
		const [id] = await grantItems(owner, card._id);
		const results = await settle(
			Array.from({ length: N }, () => applyItem(owner, String(id)))
		);
		expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
		expect(await credits()).toBe(1000);
		expect(
			await LedgerEntryModel.countDocuments({ userId: owner.userId })
		).toBe(1);
		expect(await itemsHeld()).toBe(0);
	});

	test("a failure after the credit keeps the card and the balance", async () => {
		const card = await makeItem({ function: "Item_Gift10", price: 1000 });
		const [id] = await grantItems(owner, card._id);
		armed = failOnCall(LedgerEntryModel, "insertMany", 1);
		await expect(applyItem(owner, String(id))).rejects.toThrow("failpoint");
		armed.restore();
		armed = null;
		expect(await credits()).toBe(0);
		expect(await InventoryItemModel.exists({ _id: id })).not.toBeNull();
		expect(
			await LedgerEntryModel.countDocuments({ userId: owner.userId })
		).toBe(0);
		await applyItem(owner, String(id));
		expect(await credits()).toBe(1000);
	});
});

describe("chest: once", () => {
	test("10 opens at once give one drop", async () => {
		const id = await chestWithDrops();
		const results = await settle(
			Array.from({ length: N }, () => openChest(owner, id))
		);
		expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
		expect(await itemsHeld()).toBe(1);
		expect(await InventoryItemModel.exists({ _id: id })).toBeNull();
	});

	test("a failure after the chest is used up keeps the chest and gives nothing", async () => {
		const id = await chestWithDrops();
		// The drop's history row: the chest's own end was written before it.
		armed = failOnCall(ItemHistoryModel, "insertMany", 2);
		await expect(openChest(owner, id)).rejects.toThrow("failpoint");
		armed.restore();
		armed = null;
		expect(await InventoryItemModel.exists({ _id: id })).not.toBeNull();
		expect(await itemsHeld()).toBe(1);
		await openChest(owner, id);
		expect(await InventoryItemModel.exists({ _id: id })).toBeNull();
		expect(await itemsHeld()).toBe(1);
	});
});
