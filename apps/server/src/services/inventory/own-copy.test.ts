/// <reference types="bun" />
// "Open" and "Use" on an item's page (#2030) take the copy the player would
// miss least, and never a wrapped present.
import { describe, expect, test } from "bun:test";
import { InventoryItemModel } from "@hype/db";

import { ownedCopies } from "../item-catalog";
import { toObjectId } from "../market/common";
import {
	currentOwner,
	makeItem,
	setupInventoryDatabase,
} from "./inventory.fixtures";

setupInventoryDatabase();

type Def = Awaited<ReturnType<typeof makeItem>>;

const give = async (def: Def, fields: Record<string, unknown> = {}) => {
	const { userId } = currentOwner();
	const copy = await InventoryItemModel.create({ itemId: def._id, userId });
	if (Object.keys(fields).length > 0) {
		await InventoryItemModel.updateOne({ _id: copy._id }, { $set: fields });
	}
	return String(copy._id);
};

const copyOf = async (def: Def, copyId?: string) =>
	(
		await ownedCopies(
			String(def._id),
			toObjectId(currentOwner().userId),
			copyId
		)
	)?.copy;

const CHEST = { function: "Item_Chest_Common", type: "Miscellaneous" };
const PACK = { function: "Item_EXPPack100", type: "Miscellaneous" };

describe("the copy Open and Use take", () => {
	test("a chest opens, an EXP pack is used, a hat has no such button", async () => {
		const chest = await makeItem(CHEST);
		const pack = await makeItem(PACK);
		const hat = await makeItem({ type: "Hat" });
		const ids = [await give(chest), await give(pack), await give(hat)];
		expect(await copyOf(chest)).toMatchObject({ action: "open", id: ids[0] });
		expect(await copyOf(pack)).toMatchObject({ action: "use", id: ids[1] });
		expect(await copyOf(hat)).toMatchObject({ action: null, id: ids[2] });
	});

	test("a favourite or an Unusual one only when there is no other", async () => {
		const def = await makeItem(CHEST);
		const favourite = await give(def, { favourite: true });
		const unusual = await give(def, { unusual: 13 });
		const plain = await give(def);
		expect(await copyOf(def)).toMatchObject({ id: plain });
		await InventoryItemModel.deleteOne({ _id: plain });
		expect(await copyOf(def)).toMatchObject({ id: unusual });
		await InventoryItemModel.deleteOne({ _id: unusual });
		expect(await copyOf(def)).toMatchObject({ id: favourite });
	});

	test("a named copy is that one, or none at all", async () => {
		const def = await makeItem(CHEST);
		const hat = await makeItem({ type: "Hat" });
		const favourite = await give(def, { favourite: true });
		await give(def);
		const worn = await give(hat);
		expect(await copyOf(def, favourite)).toMatchObject({ id: favourite });
		// A copy of another item, and one the player no longer has.
		expect(await copyOf(def, worn)).toBeNull();
		await InventoryItemModel.updateOne(
			{ _id: favourite },
			{ $set: { userId: toObjectId("0".repeat(24)) } }
		);
		expect(await copyOf(def, favourite)).toBeNull();
	});

	test("never a wrapped present", async () => {
		const def = await makeItem(CHEST);
		await give(def, { wrap: { at: new Date(), by: currentOwner().userId } });
		expect(await copyOf(def)).toBeNull();
	});
});

test("a present of somebody else is not counted, so it stays a surprise", async () => {
	const { userId } = currentOwner();
	const def = await makeItem({ type: "Hat" });
	const mine = () => ownedCopies(String(def._id), toObjectId(userId));
	const at = new Date();
	await give(def, { wrap: { at, by: toObjectId("1".repeat(24)) } });
	expect(await mine()).toEqual({ copies: 0, copy: null, sellableId: null });
	// Their own present and a plain copy count as before.
	await give(def, { wrap: { at, by: toObjectId(userId) } });
	await give(def);
	expect(await mine()).toMatchObject({ copies: 2 });
	// An old stack is as many copies as it holds (#6706).
	await give(def, { quantity: 5 });
	expect(await mine()).toMatchObject({ copies: 7 });
});
