// A full refund takes back the copies the order gave, also after they were on
// the Marketplace (a copy taken off it is a new inventory row).
import { describe, expect, test } from "bun:test";
import {
	InventoryItemModel,
	MarketListingModel,
	PaymentOrderModel,
} from "@hype/db";

import { buyListing, createListing, removeListing } from "../market/listings";
import { handleOrderPaid } from "./polar";
import { handleOrderRefunded } from "./polar-refund";
import {
	makeItem,
	makeUser,
	type Oid,
	polarOrder,
	setupTestDb,
} from "./test-helpers";

setupTestDb("refund-copies");

const IDS = { expPack: "prod_exp" };
const actor = (userId: Oid) => ({ name: "Test", steamId: null, userId });

/** A paid order of `quantity` EXP packs whose hold (#483) is over. */
async function paidPacks(userId: Oid, quantity: number) {
	const pack = await makeItem({ function: "Item_ExpPack1", price: 300 });
	const order = polarOrder(userId, {
		product: { metadata: { itemId: pack, quantity }, name: "EXP" },
		productId: "prod_exp",
	});
	await handleOrderPaid(order, IDS);
	await InventoryItemModel.updateMany({ userId }, { $unset: { heldUntil: 1 } });
	const copies = await InventoryItemModel.find({ userId }).lean();
	return { ids: copies.map(({ _id }) => _id), order };
}

const unrecoveredOf = async (polarOrderId: string) =>
	(await PaymentOrderModel.findOne({ polarOrderId }).lean())?.unrecovered ??
	null;

describe("refund of copies that were on the Marketplace", () => {
	test("a pack that was listed and taken off again is removed", async () => {
		const buyer = await makeUser();
		const { ids, order } = await paidPacks(buyer, 2);
		const listing = await createListing(actor(buyer), ids[0] as Oid, 400);
		await removeListing(actor(buyer), listing.id);
		expect(await InventoryItemModel.countDocuments({ userId: buyer })).toBe(2);
		await handleOrderRefunded({ ...order, refundedAmount: 500 });
		expect(await InventoryItemModel.countDocuments({ userId: buyer })).toBe(0);
		expect(await unrecoveredOf(order.id)).toBeNull();
	});

	test("a pack that is still listed comes off the Marketplace and is removed", async () => {
		const buyer = await makeUser();
		const { ids, order } = await paidPacks(buyer, 1);
		const listing = await createListing(actor(buyer), ids[0] as Oid, 400);
		await handleOrderRefunded({ ...order, refundedAmount: 500 });
		expect((await MarketListingModel.findById(listing.id).lean())?.status).toBe(
			"removed"
		);
		expect(await InventoryItemModel.countDocuments({ userId: buyer })).toBe(0);
		expect(await unrecoveredOf(order.id)).toBeNull();
	});

	test("a pack that was sold stays with the player who bought it and is reported", async () => {
		const buyer = await makeUser();
		const other = await makeUser({ credits: 1000 });
		const { ids, order } = await paidPacks(buyer, 1);
		const listing = await createListing(actor(buyer), ids[0] as Oid, 400);
		await buyListing(actor(other), listing.id);
		await handleOrderRefunded({ ...order, refundedAmount: 500 });
		expect(await InventoryItemModel.countDocuments({ userId: other })).toBe(1);
		expect(await unrecoveredOf(order.id)).toMatchObject({
			missingInventoryIds: [String(ids[0])],
			type: "exppack.used",
		});
	});
});
