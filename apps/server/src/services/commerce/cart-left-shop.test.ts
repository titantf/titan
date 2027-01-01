// An item leaves the shop while it is in a cart (titantf/titan#5272): who still
// saw it is told and pays nothing, who did not buys the rest.
import { describe, expect, test } from "bun:test";

import type { OtherTotal } from "@hype/contracts/shop-currency";
import {
	CartItemModel,
	InventoryItemModel,
	ShopPurchaseModel,
	StoreItemModel,
} from "@hype/db";

import { addToCart, checkoutCart, getCart, getCartCount } from "./cart";
import { MAX_CART_UNITS } from "./constants";
import {
	makeItem,
	makeUser,
	type Oid,
	profileOf,
	setupTestDb,
} from "./test-helpers";

setupTestDb("cart-left-shop");

/** A cart with an item for 1000 credits and one more. */
async function shopper(more: Record<string, unknown>) {
	const user = await makeUser({ credits: 5000, gems: 500 });
	await addToCart(user, await makeItem({ name: "Kept Hat", price: 1000 }));
	const leaving = await makeItem(more);
	await addToCart(user, leaving);
	const leave = () =>
		StoreItemModel.updateOne(
			{ _id: leaving },
			{ $set: { currencyPrice: 0, price: 0 } }
		);
	return { leave, leaving, user };
}

/** Pays the cart as `seen` showed it. */
const pay = (
	user: Oid,
	{ otherTotals, total }: { otherTotals?: OtherTotal[]; total: number }
) =>
	checkoutCart(
		user,
		crypto.randomUUID(),
		null,
		false,
		total,
		otherTotals ?? []
	);

async function expectNothingPaid(user: Oid) {
	const profile = await profileOf(user);
	expect([profile?.credits, profile?.gems]).toEqual([5000, 500]);
	expect(await InventoryItemModel.countDocuments({ userId: user })).toBe(0);
	expect(await ShopPurchaseModel.countDocuments({ userId: user })).toBe(0);
	expect(await CartItemModel.countDocuments({ userId: user })).toBe(2);
}

const PRICES = [
	["credits", { name: "Leaving Hat", price: 700 }],
	[
		"gems",
		{ currency: "gems", currencyPrice: 200, name: "Leaving Hat", price: 0 },
	],
] as const;

describe("an item that left the shop", () => {
	for (const [currency, fields] of PRICES) {
		test(`priced in ${currency}: the player is told, then buys the rest`, async () => {
			const { leave, user } = await shopper(fields);
			const seen = await getCart(user);
			await leave();
			await expect(pay(user, seen)).rejects.toMatchObject({
				code: "CART_CHANGED",
				message: "Rare Leaving Hat left the shop. Nothing was charged.",
				status: 409,
			});
			await expectNothingPaid(user);

			const now = await getCart(user);
			expect(now.total).toBe(1000);
			const res = await pay(user, now);
			expect(res.items).toHaveLength(1);
			expect((await profileOf(user))?.credits).toBe(4000);
		});
	}

	test("a deleted item is told too", async () => {
		const { leaving, user } = await shopper({ price: 700 });
		const seen = await getCart(user);
		await StoreItemModel.deleteOne({ _id: leaving });
		await expect(pay(user, seen)).rejects.toMatchObject({
			code: "CART_CHANGED",
			message: "An item left the shop. Nothing was charged.",
		});
		await expectNothingPaid(user);
	});

	test("it takes no place in the cart (#6749)", async () => {
		const { leave, leaving, user } = await shopper({ price: 700 });
		await addToCart(user, leaving, MAX_CART_UNITS - 2);
		const more = await makeItem({ price: 100 });
		await expect(addToCart(user, more)).rejects.toMatchObject({
			code: "CART_FULL",
		});
		await leave();
		await addToCart(user, more);
		expect(await getCartCount(user)).toBe(2);
		expect((await getCart(user)).count).toBe(2);
	});

	test("the cart a player opens after it left is paid at once", async () => {
		const { leave, user } = await shopper({ price: 700 });
		await leave();
		const res = await pay(user, await getCart(user));
		expect(res.items).toHaveLength(1);
	});
});
