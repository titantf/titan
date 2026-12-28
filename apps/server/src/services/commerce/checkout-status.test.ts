// Where a card checkout stands for its buyer, and what happens to a TF2 order
// whose checkout could not be made.
import { beforeEach, describe, expect, test } from "bun:test";
import {
	CheckoutIntentModel,
	ExchangeOrderModel,
	mongoose,
	PaymentOrderModel,
	ProfileModel,
	StockModel,
} from "@hype/db";

import { startExchangeCheckout } from "./checkout";
import {
	checkoutStatus,
	WAITING_SHOWN_MS,
	waitingCheckouts,
} from "./checkout-status";
import { createTf2Order } from "./exchange-tf2";
import { handleOrderPaid } from "./polar";
import { makeUser, type Oid, polarOrder, setupTestDb } from "./test-helpers";

setupTestDb("checkout-status");

const IDS = {
	exchange: "prod_ex",
	expPack: "prod_exp",
	giftcard: "prod_gc",
	titanPlus: "prod_plus",
};

const newId = () => `co_${new mongoose.Types.ObjectId().toHexString()}`;

/** A checkout of the player, as ./checkout stores it. */
async function checkoutFor(
	userId: Oid,
	fields: Record<string, unknown> = {}
): Promise<string> {
	const polarCheckoutId = newId();
	await CheckoutIntentModel.create({
		polarCheckoutId,
		slug: "titan-plus",
		userId,
		...fields,
	});
	return polarCheckoutId;
}

const plusOrder = (userId: Oid, checkoutId: string, productId = "prod_plus") =>
	polarOrder(userId, {
		billingReason: "subscription_create",
		checkoutId,
		netAmount: 239,
		productId,
		subscription: { recurringInterval: "month", recurringIntervalCount: 1 },
	});

beforeEach(async () => {
	await StockModel.deleteMany({});
	await StockModel.create({ priceCents: 250, quantity: 5, type: "key" });
});

describe("checkoutStatus", () => {
	test("waiting until the payment came in, then delivered", async () => {
		const u = await makeUser();
		const id = await checkoutFor(u);
		expect(await checkoutStatus(String(u), id)).toEqual({
			slug: "titan-plus",
			state: "waiting",
		});
		await handleOrderPaid(plusOrder(u, id), IDS);
		expect((await checkoutStatus(String(u), id)).state).toBe("delivered");
	});

	test("a payment that delivered nothing is failed", async () => {
		const u = await makeUser();
		const id = await checkoutFor(u);
		await handleOrderPaid(plusOrder(u, id, "prod_unknown"), IDS);
		expect((await checkoutStatus(String(u), id)).state).toBe("failed");
	});

	test("a refunded payment is refunded", async () => {
		const u = await makeUser();
		const id = await checkoutFor(u);
		const order = plusOrder(u, id);
		await handleOrderPaid(order, IDS);
		await PaymentOrderModel.updateOne(
			{ polarOrderId: order.id },
			{ $set: { status: "refunded" } }
		);
		expect((await checkoutStatus(String(u), id)).state).toBe("refunded");
	});

	test("a gift card for a friend says whether the friend got it", async () => {
		const u = await makeUser();
		const buy = async (recipientId: Oid) => {
			const id = await checkoutFor(u, { recipientId, slug: "giftcard" });
			expect(await checkoutStatus(String(u), id)).toEqual({
				slug: "giftcard",
				state: "waiting",
			});
			return id;
		};
		const pay = (checkoutId: string) =>
			handleOrderPaid(
				polarOrder(u, { checkoutId, netAmount: 500, productId: "prod_gc" }),
				IDS
			);
		const friend = await makeUser({}, { name: "Ann" });
		const sent = await buy(friend);
		await pay(sent);
		expect(await checkoutStatus(String(u), sent)).toEqual({
			friend: { name: "Ann", sent: true },
			slug: "giftcard",
			state: "delivered",
		});

		// Their account is gone when the payment comes in: the buyer has the code.
		const gone = await makeUser();
		const kept = await buy(gone);
		await ProfileModel.deleteOne({ userId: gone });
		await pay(kept);
		expect((await checkoutStatus(String(u), kept)).friend).toEqual({
			name: "",
			sent: false,
		});
	});

	test("paid TF2 items are paid until staff sent them", async () => {
		const u = await makeUser();
		const order = await createTf2Order(u, "key", 1);
		const id = newId();
		await startExchangeCheckout(order, String(u), IDS, () =>
			Promise.resolve({ id, url: "https://polar.test/x" })
		);
		await handleOrderPaid(
			polarOrder(u, { checkoutId: id, netAmount: 250, productId: "prod_ex" }),
			IDS
		);
		expect(await checkoutStatus(String(u), id)).toEqual({
			slug: "exchange",
			state: "paid",
		});
		await ExchangeOrderModel.updateOne(
			{ _id: order.id },
			{ $set: { status: "delivered" } }
		);
		expect((await checkoutStatus(String(u), id)).state).toBe("delivered");
	});

	test("someone else's checkout looks like one that does not exist", async () => {
		const id = await checkoutFor(await makeUser());
		const stranger = String(await makeUser());
		const missing = { code: "CHECKOUT_NOT_FOUND", status: 404 };
		await expect(checkoutStatus(stranger, id)).rejects.toMatchObject(missing);
		await expect(checkoutStatus(stranger, "co_none")).rejects.toMatchObject(
			missing
		);
	});
});

describe("waitingCheckouts", () => {
	test("the player's own recent checkouts without a payment", async () => {
		const u = await makeUser();
		await checkoutFor(await makeUser());
		const waiting = await checkoutFor(u, { slug: "giftcard" });
		const paid = await checkoutFor(u);
		await handleOrderPaid(plusOrder(u, paid), IDS);
		const rows = await waitingCheckouts(u);
		expect(rows.map(({ checkoutId, slug }) => ({ checkoutId, slug }))).toEqual([
			{ checkoutId: waiting, slug: "giftcard" },
		]);
		const later = new Date(Date.now() + WAITING_SHOWN_MS + 60_000);
		expect(await waitingCheckouts(u, later)).toEqual([]);
	});
});

describe("a TF2 order whose checkout could not be made", () => {
	const down = () => Promise.reject(new Error("Polar is down"));

	test("is removed, and the buyer gets the checkout's own error", async () => {
		const u = await makeUser();
		const order = await createTf2Order(u, "key", 2);
		await expect(
			startExchangeCheckout(order, String(u), IDS, down)
		).rejects.toThrow("Polar is down");
		expect(await ExchangeOrderModel.countDocuments({ userId: u })).toBe(0);
		// Nothing was reserved for it.
		expect((await StockModel.findOne({ type: "key" }).lean())?.quantity).toBe(
			5
		);
	});

	test("is also removed while card payments are not set up", async () => {
		const u = await makeUser();
		const order = await createTf2Order(u, "key", 1);
		await expect(
			startExchangeCheckout(order, String(u), {}, down)
		).rejects.toMatchObject({ code: "NOT_CONFIGURED" });
		expect(await ExchangeOrderModel.countDocuments({ userId: u })).toBe(0);
	});

	test("stays when it is already paid", async () => {
		const u = await makeUser();
		const order = await createTf2Order(u, "key", 1);
		await ExchangeOrderModel.updateOne(
			{ _id: order.id },
			{ $set: { status: "pending" } }
		);
		await expect(
			startExchangeCheckout(order, String(u), IDS, down)
		).rejects.toThrow("Polar is down");
		expect(await ExchangeOrderModel.countDocuments({ userId: u })).toBe(1);
	});
});
