// Lost chargebacks: what the orders granted is taken back once, only with the
// switch on, and after the recovery of missed orders. Polar is a fake list:
// nothing here reaches it.
import { beforeEach, describe, expect, test } from "bun:test";
import { CheckoutIntentModel, mongoose, PaymentOrderModel } from "@hype/db";

import { runCardOrders, runLostDisputes } from "../../jobs/recover-card-orders";
import { type PolarDisputesApi, takeBackLostDisputes } from "./lost-disputes";
import { handleOrderPaid } from "./polar";
import { handleOrderRefunded } from "./polar-refund";
import type { PolarOrderRow, PolarOrdersApi } from "./recover-orders";
import {
	ledgerOf,
	makeUser,
	type Oid,
	polarOrder,
	profileOf,
	setupTestDb,
} from "./test-helpers";

setupTestDb("lost-disputes");

const IDS = { gems: "prod_gems" };
const PACK = 5000;

const newId = (prefix: string) =>
	`${prefix}_${new mongoose.Types.ObjectId().toHexString()}`;

const gemOrder = (userId: Oid) =>
	polarOrder(userId, {
		product: { metadata: { gems: PACK }, name: "Gems" },
		productId: IDS.gems,
	});

const paymentOf = (order: { id: string }) =>
	PaymentOrderModel.findOne({ polarOrderId: order.id }).lean();

const gemsOf = async (userId: Oid) => (await profileOf(userId))?.gems;

/** Polar's list of lost disputes. */
const lost = (...orders: { id: string }[]): PolarDisputesApi => ({
	async *iterList() {
		await Promise.resolve();
		yield* orders.map((order) => ({ order_id: order.id }));
	},
});

const unreadable: PolarDisputesApi = {
	iterList: () => {
		throw new Error("403");
	},
};

const noOrders: PolarOrdersApi = {
	async *iterList() {
		yield* await Promise.resolve([]);
	},
};

/** A job context that keeps the alerts it was given. */
function fakeContext() {
	const alerts: { data?: Record<string, unknown>; kind: string }[] = [];
	const ctx = {
		alert: (kind: string, _message: string, data?: Record<string, unknown>) => {
			alerts.push({ data, kind });
			return Promise.resolve();
		},
		log: () => undefined,
		signal: new AbortController().signal,
	};
	return { alerts, ctx };
}

async function checkoutOf(userId: Oid): Promise<string> {
	const polarCheckoutId = newId("co");
	await CheckoutIntentModel.create({
		polarCheckoutId,
		slug: "gem-pack",
		userId,
	});
	return polarCheckoutId;
}

/** A paid gem pack as Polar's API lists it. */
const paidRow = (userId: Oid, checkoutId: string): PolarOrderRow =>
	({
		billing_reason: "purchase",
		checkout_id: checkoutId,
		currency: "usd",
		customer: { external_id: String(userId) },
		customer_id: "cus_test",
		description: "Gems",
		discount_amount: 0,
		discount_id: null,
		id: newId("ord"),
		metadata: {},
		net_amount: 499,
		product: { metadata: { gems: PACK }, name: "Gems" },
		product_id: IDS.gems,
		refunded_amount: 0,
		refunded_tax_amount: 0,
		status: "paid",
		subscription: null,
		subscription_id: null,
		total_amount: 499,
	}) as unknown as PolarOrderRow;

beforeEach(async () => {
	await Promise.all([
		CheckoutIntentModel.deleteMany({}),
		PaymentOrderModel.deleteMany({}),
	]);
	await checkoutOf(await makeUser());
});

describe("takeBackLostDisputes", () => {
	test("takes the gems of that order back once, and no other's", async () => {
		const buyer = await makeUser();
		const disputed = gemOrder(buyer);
		const kept = gemOrder(buyer);
		await handleOrderPaid(disputed, IDS);
		await handleOrderPaid(kept, IDS);
		const api = lost(disputed);
		expect(await takeBackLostDisputes(api)).toEqual({
			failed: [],
			reverted: [disputed.id],
		});
		expect(await takeBackLostDisputes(api)).toEqual({
			failed: [],
			reverted: [],
		});
		// A refund Polar reports afterwards changes nothing either.
		await handleOrderRefunded({
			...disputed,
			refundedAmount: disputed.totalAmount,
		});
		expect(await gemsOf(buyer)).toBe(PACK);
		expect(await paymentOf(disputed)).toMatchObject({
			refundedCents: disputed.totalAmount,
			status: "refunded",
		});
		expect((await paymentOf(kept))?.status).toBe("fulfilled");
	});

	test("an order we do not have yet grants nothing when it comes", async () => {
		const buyer = await makeUser();
		const unknown = gemOrder(buyer);
		const waiting = gemOrder(buyer);
		await PaymentOrderModel.create({
			amountCents: waiting.totalAmount,
			polarOrderId: waiting.id,
			status: "processing",
		});
		const run = await takeBackLostDisputes(lost(unknown, waiting));
		expect(run).toEqual({ failed: [], reverted: [] });
		expect((await paymentOf(unknown))?.status).toBe("refunded");
		expect(await paymentOf(waiting)).toMatchObject({
			refundedCents: waiting.totalAmount,
			status: "refunded",
		});
		await handleOrderPaid(unknown, IDS);
		await handleOrderPaid(waiting, IDS);
		expect(await gemsOf(buyer)).toBe(0);
	});

	test("a failed payment is refunded, and no balance changes (#6160)", async () => {
		const buyer = await makeUser();
		await handleOrderPaid(gemOrder(buyer), IDS);
		const order = gemOrder(buyer);
		await PaymentOrderModel.create({
			amountCents: order.totalAmount,
			polarOrderId: order.id,
			status: "failed",
			userId: buyer,
		});
		const run = await takeBackLostDisputes(lost(order));
		expect(run).toEqual({ failed: [], reverted: [] });
		expect(await paymentOf(order)).toMatchObject({
			refundedCents: order.totalAmount,
			status: "refunded",
		});
		expect(await gemsOf(buyer)).toBe(PACK);
	});

	test("Polar is not asked while no checkout was ever made", async () => {
		await CheckoutIntentModel.deleteMany({});
		expect(await takeBackLostDisputes(unreadable)).toEqual({
			failed: [],
			reverted: [],
		});
	});
});

describe("runLostDisputes", () => {
	test("one order that throws does not stop the next, and is alerted", async () => {
		const buyer = await makeUser();
		const bad = gemOrder(buyer);
		const good = gemOrder(buyer);
		await handleOrderPaid(bad, IDS);
		await handleOrderPaid(good, IDS);
		// The wallet refuses a part of a gem.
		await PaymentOrderModel.updateOne(
			{ polarOrderId: bad.id },
			{ $set: { fulfilment: { gems: 1.5 } } }
		);
		const { alerts, ctx } = fakeContext();
		expect(await runLostDisputes(ctx, lost(bad, good))).toBe(1);
		expect(alerts).toMatchObject([
			{ data: { orders: [good.id] }, kind: "card-disputes-lost" },
			{ data: { failed: [{ id: bad.id }] }, kind: "card-disputes-failed" },
		]);
		expect((await paymentOf(bad))?.status).toBe("fulfilled");
		expect((await paymentOf(good))?.status).toBe("refunded");
		expect(await gemsOf(buyer)).toBe(PACK);
	});

	test("a refusal by Polar raises an alert instead of failing the job", async () => {
		const { alerts, ctx } = fakeContext();
		expect(await runLostDisputes(ctx, unreadable)).toBe(0);
		expect(alerts.map((a) => a.kind)).toEqual(["card-disputes-unread"]);
	});
});

describe("the job", () => {
	test("with the switch off, disputes are not read and nothing is alerted", async () => {
		const buyer = await makeUser();
		await handleOrderPaid(gemOrder(buyer), IDS);
		let asked = 0;
		const disputes: PolarDisputesApi = {
			iterList: () => {
				asked += 1;
				throw new Error("403");
			},
		};
		const { alerts, ctx } = fakeContext();
		const polar = { disputes, orders: noOrders };
		const run = await runCardOrders(ctx, polar, false, IDS);
		expect(run.chargedBack).toBe(0);
		expect(asked).toBe(0);
		expect(alerts).toEqual([]);
		expect(await gemsOf(buyer)).toBe(PACK);
	});

	test("an order recovered in a run is taken back in the same run", async () => {
		const buyer = await makeUser();
		const row = paidRow(buyer, await checkoutOf(buyer));
		const orders: PolarOrdersApi = {
			async *iterList() {
				yield await Promise.resolve(row);
			},
		};
		const { ctx } = fakeContext();
		const polar = { disputes: lost(row), orders };
		const run = await runCardOrders(ctx, polar, true, IDS);
		expect(run).toMatchObject({ chargedBack: 1, recovered: 1 });
		expect(await gemsOf(buyer)).toBe(0);
		expect(await ledgerOf(buyer, "exchange.card-refunded")).toHaveLength(1);
		expect((await paymentOf(row))?.status).toBe("refunded");
	});
});
