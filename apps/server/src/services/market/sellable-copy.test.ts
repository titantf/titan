/// <reference types="bun" />
// "Sell" on an item's page (#1525) never offers a copy the market refuses.
import { describe, expect, test } from "bun:test";
import { MEDAL_ITEM_TYPE } from "@hype/contracts/medal-items";
import { InventoryItemModel } from "@hype/db";

import {
	currentOwner,
	holdRef,
	makeItem,
	setupInventoryDatabase,
	stake,
} from "../inventory/inventory.fixtures";
import { ownedCopies } from "../item-catalog";
import { toObjectId } from "./common";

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

const mine = (def: Def) =>
	ownedCopies(String(def._id), toObjectId(currentOwner().userId));

const wrapped = () => ({
	wrap: { at: new Date(), by: currentOwner().userId },
});

describe("the copy Sell offers", () => {
	test("skips favourites and wrapped presents", async () => {
		const def = await makeItem({});
		const plain = await give(def);
		await give(def, { favourite: true });
		await give(def, wrapped());
		expect(await mine(def)).toEqual({ copies: 3, sellableId: plain });
	});

	test("skips a copy staked in a game", async () => {
		const def = await makeItem({});
		const plain = await give(def);
		await stake([await give(def)], holdRef());
		expect(await mine(def)).toEqual({ copies: 1, sellableId: plain });
	});

	test("is none when no copy can be sold", async () => {
		const def = await makeItem({});
		await give(def, { favourite: true });
		await give(def, wrapped());
		expect(await mine(def)).toEqual({ copies: 2, sellableId: null });
	});

	test("is none for an item the market never takes", async () => {
		const def = await makeItem({ type: MEDAL_ITEM_TYPE });
		await give(def);
		expect(await mine(def)).toEqual({ copies: 1, sellableId: null });
	});
});
