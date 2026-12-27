// Shop items priced in gems (#233): each currency is its own debit, all of
// them in one transaction, once, and vouchers and sales take something off
// credits only. No item is ever sold for lucky coins (#1770).
import { describe, expect, test } from "bun:test";

import {
	cartCheckoutRequestSchema,
	shopBuyRequestSchema,
} from "@hype/contracts/commerce";
import {
	CartItemModel,
	InventoryItemModel,
	ShopPurchaseModel,
	StoreItemModel,
} from "@hype/db";

import { addToCart, checkoutCart, getCart } from "./cart";
import { buyItem } from "./shop";
import {
	ledgerOf,
	makeItem,
	makeUser,
	type Oid,
	profileOf,
	race,
	setupTestDb,
} from "./test-helpers";
import { setCartVoucher } from "./vouchers";
import { createVoucher } from "./vouchers-admin";

setupTestDb("shop-currency");

const key = () => crypto.randomUUID();
const gemItem = (currencyPrice = 200, fields: Record<string, unknown> = {}) =>
	makeItem({ currency: "gems", currencyPrice, price: 0, ...fields });

async function walletOf(user: Oid) {
	const profile = await profileOf(user);
	return [profile?.credits, profile?.gems];
}

const copiesOf = (user: Oid) =>
	InventoryItemModel.countDocuments({ userId: user });

/** 750 credits (25% off 1000) and 2 x 200 gems in the cart. */
async function shopper(credits: number, gems: number) {
	const user = await makeUser({ credits, gems });
	const creditItemId = await makeItem({ price: 1000, sale: 0.25 });
	await addToCart(user, creditItemId);
	const gemItemId = await gemItem();
	await addToCart(user, gemItemId, 2);
	return { creditItemId, gemItemId, user };
}

const SEEN = [{ amount: 400, currency: "gems" }] as const;

const pay = (user: Oid, requestId = key(), total = 750) =>
	checkoutCart(user, requestId, null, false, total, SEEN);

async function expectNothingPaid(user: Oid, wallet: number[]) {
	expect(await walletOf(user)).toEqual(wallet);
	expect(await copiesOf(user)).toBe(0);
	expect(await CartItemModel.countDocuments({ userId: user })).toBeGreaterThan(
		0
	);
	expect(await ShopPurchaseModel.countDocuments({ userId: user })).toBe(0);
	expect(await ledgerOf(user, "shop.cart")).toEqual([]);
}

describe("buy now", () => {
	test("an item priced in gems takes gems and no credits", async () => {
		const user = await makeUser({ credits: 9000, gems: 500 });
		const itemId = await gemItem();
		const res = await buyItem(user, itemId, key(), 200, 2, null, "gems");
		expect(res).toMatchObject({ currency: "gems", total: 400 });
		expect(await walletOf(user)).toEqual([9000, 100]);
		expect(await copiesOf(user)).toBe(2);
		const [entry] = await ledgerOf(user, "shop.purchase");
		expect(entry).toMatchObject({ currency: "gems", delta: -400 });
	});

	test("credits do not stand in for missing gems", async () => {
		const user = await makeUser({ credits: 9000, gems: 199 });
		await expect(
			buyItem(user, await gemItem(), key(), 200, 1, null, "gems")
		).rejects.toMatchObject({ code: "INSUFFICIENT_FUNDS" });
		expect(await walletOf(user)).toEqual([9000, 199]);
		expect(await copiesOf(user)).toBe(0);
	});

	test("a currency or price the buyer did not see is refused", async () => {
		const user = await makeUser({ credits: 9000, gems: 9000 });
		const itemId = await gemItem();
		// A page that still shows the item at 200 cents.
		await expect(buyItem(user, itemId, key(), 200)).rejects.toMatchObject({
			code: "PRICE_CHANGED",
			details: { currency: "gems", price: 200 },
		});
		await expect(
			buyItem(user, itemId, key(), 199, 1, null, "gems")
		).rejects.toMatchObject({ code: "PRICE_CHANGED" });
		// Gems, but no price at all.
		await expect(
			buyItem(user, itemId, key(), undefined, 1, null, "gems")
		).rejects.toMatchObject({ code: "PRICE_CHANGED" });
		expect(await walletOf(user)).toEqual([9000, 9000]);
	});

	test("an item that costs credits again takes no gems and no credits", async () => {
		const user = await makeUser({ credits: 9000, gems: 9000 });
		const itemId = await makeItem({ price: 200 });
		await expect(
			buyItem(user, itemId, key(), 200, 1, null, "gems")
		).rejects.toMatchObject({
			code: "PRICE_CHANGED",
			details: { currency: "credits", price: 200 },
		});
		expect(await walletOf(user)).toEqual([9000, 9000]);
	});

	test("a sale on the item takes nothing off gems", async () => {
		const user = await makeUser({ gems: 500 });
		const itemId = await gemItem(200, { sale: 0.5 });
		const res = await buyItem(user, itemId, key(), 200, 1, null, "gems");
		expect(res.total).toBe(200);
	});

	test("gems for one, pressed many times: one purchase", async () => {
		const user = await makeUser({ gems: 200 });
		const itemId = await gemItem();
		const { ok } = await race(5, () =>
			buyItem(user, itemId, key(), 200, 1, null, "gems")
		);
		expect(ok).toHaveLength(1);
		expect(await walletOf(user)).toEqual([0, 0]);
		expect(await copiesOf(user)).toBe(1);
	});
});

describe("lucky coins buy no items (#1770)", () => {
	test("a request that names them is refused", () => {
		const itemId = "a".repeat(24);
		for (const [currency, ok] of [
			["gems", true],
			["luckycoins", false],
		] as const) {
			expect(shopBuyRequestSchema.safeParse({ currency, itemId }).success).toBe(
				ok
			);
			expect(
				cartCheckoutRequestSchema.safeParse({
					expectedOther: [{ amount: 5, currency }],
				}).success
			).toBe(ok);
		}
	});

	test("no item can be stored with them, and one that has them is not sold", async () => {
		await expect(
			makeItem({ currency: "luckycoins", currencyPrice: 5, price: 0 })
		).rejects.toThrow();
		const user = await makeUser({ credits: 9000, gems: 9000 });
		const itemId = await gemItem(5);
		await addToCart(user, itemId);
		// Past the model, as an old script would write it.
		await StoreItemModel.collection.updateOne(
			{ currencyPrice: 5 },
			{ $set: { currency: "luckycoins" } }
		);
		for (const shown of ["credits", "gems"] as const) {
			// biome-ignore lint/performance/noAwaitInLoops: one purchase at a time
			await expect(
				buyItem(user, itemId, key(), 5, 1, null, shown)
			).rejects.toMatchObject({ code: "NOT_PURCHASABLE" });
		}
		expect((await getCart(user)).lines).toEqual([]);
		await expect(
			checkoutCart(user, key(), null, false, 0, [])
		).rejects.toMatchObject({ code: "CART_EMPTY" });
		expect(await walletOf(user)).toEqual([9000, 9000]);
	});
});

describe("a cart in credits and gems", () => {
	test("shows a total per currency and pays each once", async () => {
		const { user } = await shopper(1000, 500);
		expect(await getCart(user)).toMatchObject({
			otherTotals: SEEN,
			total: 750,
		});
		const res = await pay(user);
		expect(res).toMatchObject({
			currency: "credits",
			otherTotals: SEEN,
			total: 750,
		});
		expect(await walletOf(user)).toEqual([250, 100]);
		expect(await copiesOf(user)).toBe(3);
		const rows = await ledgerOf(user, "shop.cart");
		expect(rows.map((row) => [row.currency, row.delta]).sort()).toEqual([
			["credits", -750],
			["gems", -400],
		]);
		expect(rows.every((row) => row.refId === res.purchaseId)).toBe(true);
	});

	test("the same checkout sent again and again charges once", async () => {
		const { user } = await shopper(5000, 5000);
		const requestId = key();
		const { ok } = await race(4, () => pay(user, requestId));
		expect(ok.length).toBeGreaterThan(0);
		const again = await pay(user, requestId);
		expect(again).toMatchObject({ otherTotals: SEEN, replayed: true });
		expect(await walletOf(user)).toEqual([4250, 4600]);
		expect(await copiesOf(user)).toBe(3);
		expect(await ledgerOf(user, "shop.cart")).toHaveLength(2);
	});

	test("two checkouts of one cart at the same time: one is paid", async () => {
		const { user } = await shopper(5000, 5000);
		const { ok } = await race(4, () => pay(user));
		expect(ok).toHaveLength(1);
		expect(await walletOf(user)).toEqual([4250, 4600]);
		expect(await copiesOf(user)).toBe(3);
		expect(await ShopPurchaseModel.countDocuments({ userId: user })).toBe(1);
	});

	test("as a gift the friend gets every item and the buyer pays once", async () => {
		const { user } = await shopper(1000, 500);
		const friend = await makeUser({ credits: 5, gems: 5 });
		const requestId = key();
		const gift = () =>
			checkoutCart(user, requestId, String(friend), false, 750, SEEN);
		await gift();
		expect(await gift()).toMatchObject({ replayed: true });
		expect(await walletOf(user)).toEqual([250, 100]);
		expect(await walletOf(friend)).toEqual([5, 5]);
		expect(await copiesOf(user)).toBe(0);
		expect(await copiesOf(friend)).toBe(3);
		const rows = await ledgerOf(user, "shop.cart.gift");
		expect(rows.map((row) => [row.currency, row.delta]).sort()).toEqual([
			["credits", -750],
			["gems", -400],
		]);
	});

	test("a copy paid in gems is worth no credits when it is sold back", async () => {
		const { gemItemId, user } = await shopper(1000, 500);
		await pay(user);
		const copies = await InventoryItemModel.find({
			itemId: gemItemId,
			userId: user,
		}).lean();
		expect(copies.map((copy) => copy.paidPrice)).toEqual([0, 0]);
	});

	test("too little of any one currency pays nothing at all", async () => {
		for (const [credits, gems] of [
			[749, 400],
			[750, 399],
		] as const) {
			// biome-ignore lint/performance/noAwaitInLoops: one player at a time
			const { user } = await shopper(credits, gems);
			await expect(pay(user)).rejects.toMatchObject({
				code: "INSUFFICIENT_FUNDS",
			});
			await expectNothingPaid(user, [credits, gems]);
		}
	});

	test("a page that shows no gems, or fewer, is not charged for them", async () => {
		const { gemItemId, user } = await shopper(5000, 5000);
		await expect(
			checkoutCart(user, key(), null, false, 750)
		).rejects.toMatchObject({ code: "PRICE_CHANGED" });
		await StoreItemModel.updateOne({ _id: gemItemId }, { currencyPrice: 201 });
		await expect(pay(user)).rejects.toMatchObject({ code: "PRICE_CHANGED" });
		await expectNothingPaid(user, [5000, 5000]);
	});

	test("an item that changed its currency in the cart is not charged unseen", async () => {
		const toGems = {
			currency: "gems",
			currencyPrice: 750,
			price: 0,
			sale: 0,
		} as const;
		const toCredits = {
			currency: "credits",
			currencyPrice: 0,
			price: 400,
		} as const;
		const one = await shopper(5000, 5000);
		await StoreItemModel.updateOne({ _id: one.creditItemId }, toGems);
		await expect(pay(one.user)).rejects.toMatchObject({
			code: "PRICE_CHANGED",
		});
		await expectNothingPaid(one.user, [5000, 5000]);
		// The cart shows the new amounts, and those can be paid.
		expect(await getCart(one.user)).toMatchObject({
			otherTotals: [{ amount: 1150, currency: "gems" }],
			total: 0,
		});
		const two = await shopper(5000, 5000);
		await StoreItemModel.updateOne({ _id: two.gemItemId }, toCredits);
		await expect(pay(two.user)).rejects.toMatchObject({
			code: "PRICE_CHANGED",
		});
		await expectNothingPaid(two.user, [5000, 5000]);
	});

	test("a voucher takes its part off the credits only", async () => {
		const { user } = await shopper(1000, 400);
		const { code } = await createVoucher(
			{
				code: "CREDITS-ONLY",
				itemIds: [],
				kind: "percent",
				name: "Ten off",
				uses: 0,
				validSeconds: 604_800,
				value: 10,
			},
			{ id: "a".repeat(24), name: "Staff" }
		);
		await setCartVoucher(user, { code: code ?? "" });
		expect(await getCart(user)).toMatchObject({
			otherTotals: SEEN,
			total: 675,
			voucher: { discount: 75 },
		});
		await pay(user, key(), 675);
		expect(await walletOf(user)).toEqual([325, 0]);
	});
});
