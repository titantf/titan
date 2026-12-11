// Real-money flows: server-created checkouts, Polar fulfilment (amount checks,
// exactly-once), refunds (clawback / unrecovered value / partial refunds).
import { beforeEach, describe, expect, spyOn, test } from "bun:test";
import {
	CheckoutIntentModel,
	CouponModel,
	DonationModel,
	ExchangeOrderModel,
	InventoryItemModel,
	mongoose,
	NotificationModel,
	PaymentOrderModel,
	PLUS_MONTH_MS,
	ProfileModel,
	StockModel,
	UserModel,
} from "@hype/db";
import type { PolarCheckoutParams } from "./checkout";
import { startCheckout, startExchangeCheckout } from "./checkout";
import { redeemCoupon } from "./coupons";
import { processOrders } from "./exchange-admin";
import { createTf2Order } from "./exchange-tf2";
import { handleOrderPaid } from "./polar";
import { handleOrderRefunded } from "./polar-refund";
import {
	makeItem,
	makeUser,
	polarOrder,
	profileOf,
	setupTestDb,
} from "./test-helpers";

setupTestDb("polar");

const { ObjectId } = mongoose.Types;
const IDS = {
	exchange: "prod_ex",
	expPack: "prod_exp",
	giftcard: "prod_gc",
	titanPlus: "prod_plus",
};

/** Fake Polar: records the params and returns a fresh checkout id. */
function fakePolar() {
	const calls: PolarCheckoutParams[] = [];
	const create = (params: PolarCheckoutParams) => {
		calls.push(params);
		const id = `co_${new ObjectId().toHexString()}`;
		return Promise.resolve({ id, url: `https://polar.test/${id}` });
	};
	return { calls, create };
}

const paymentOf = (polarOrderId: string) =>
	PaymentOrderModel.findOne({ polarOrderId }).lean();

let staffId: mongoose.Types.ObjectId;
beforeEach(async () => {
	await StockModel.deleteMany({});
	if (!staffId) {
		const staff = await UserModel.create({
			email: `staff${Date.now()}@test.invalid`,
			name: "staff",
			role: "admin",
		});
		staffId = staff._id as mongoose.Types.ObjectId;
	}
});

const staffAlerts = () =>
	NotificationModel.countDocuments({
		recipientId: staffId,
		type: "commerce.refund.review",
	});

describe("checkout creation", () => {
	test("server picks product, disables discounts/trials and records the intent", async () => {
		const u = await makeUser();
		const friend = await makeUser();
		const polar = fakePolar();
		const { url } = await startCheckout(
			{ recipientId: String(friend), slug: "giftcard", userId: String(u) },
			IDS,
			polar.create
		);
		expect(url).toStartWith("https://polar.test/");
		expect(polar.calls[0]).toMatchObject({
			allowDiscountCodes: false,
			allowTrial: false,
			externalCustomerId: String(u),
			products: ["prod_gc"],
		});
		const intent = await CheckoutIntentModel.findOne({ userId: u }).lean();
		expect(String(intent?.recipientId)).toBe(String(friend));
	});

	test("recipients only for gift cards; unconfigured products → NOT_CONFIGURED", async () => {
		const u = await makeUser();
		const friend = await makeUser();
		const polar = fakePolar();
		await expect(
			startCheckout(
				{ recipientId: String(friend), slug: "titan-plus", userId: String(u) },
				IDS,
				polar.create
			)
		).rejects.toMatchObject({ code: "INVALID_RECIPIENT" });
		await expect(
			startCheckout({ slug: "exp-pack", userId: String(u) }, {}, polar.create)
		).rejects.toMatchObject({ code: "NOT_CONFIGURED", status: 503 });
		expect(polar.calls).toHaveLength(0);
	});
});

describe("fulfilment", () => {
	test("Titan+ fulfils once (first-time bonus month) and a full refund reverts once", async () => {
		const u = await makeUser();
		const order = polarOrder(u, {
			billing_reason: "subscription_create",
			net_amount: 239,
			product_id: "prod_plus",
			subscription: {
				recurring_interval: "month",
				recurring_interval_count: 1,
			},
			subscription_id: "sub_1",
		});
		const before = Date.now();
		await Promise.allSettled([
			handleOrderPaid(order, IDS),
			handleOrderPaid(order, IDS),
		]);
		await handleOrderPaid(order, IDS); // redelivery
		const until = (await profileOf(u))?.plusUntil?.getTime() ?? 0;
		expect(until - before).toBeGreaterThanOrEqual(2 * PLUS_MONTH_MS - 5000);
		expect(until - before).toBeLessThanOrEqual(2 * PLUS_MONTH_MS + 5000);
		expect(await DonationModel.countDocuments({ userId: u })).toBe(1);

		const refunded = { ...order, refunded_amount: 239 };
		await handleOrderRefunded(refunded);
		await handleOrderRefunded(refunded);
		expect((await profileOf(u))?.plusUntil?.getTime() ?? 0).toBeLessThanOrEqual(
			Date.now() + 1000
		);
		expect(await DonationModel.countDocuments({ userId: u })).toBe(0);
		expect((await paymentOf(order.id))?.status).toBe("refunded");
	});

	test("$0 (trial / 100% code) and discounted orders are recorded as failed and grant nothing", async () => {
		const u = await makeUser();
		const free = polarOrder(u, {
			billing_reason: "subscription_create",
			net_amount: 0,
			product_id: "prod_plus",
		});
		await handleOrderPaid(free, IDS);
		expect(await paymentOf(free.id)).toMatchObject({
			fulfilment: { reason: "amount mismatch: nothing paid" },
			status: "failed",
		});
		const discounted = polarOrder(u, {
			discount_amount: 100,
			discount_id: "disc_1",
			net_amount: 400,
			product_id: "prod_gc",
			subtotal_amount: 500,
		});
		await handleOrderPaid(discounted, IDS);
		expect((await paymentOf(discounted.id))?.status).toBe("failed");
		expect((await profileOf(u))?.plusUntil ?? null).toBeNull();
		expect(await CouponModel.countDocuments({ purchasedById: u })).toBe(0);
	});

	test("gift card: one single-use code; recipient comes from the intent, not metadata", async () => {
		const u = await makeUser();
		const friend = await makeUser();
		const stranger = await makeUser();
		const polar = fakePolar();
		await startCheckout(
			{ recipientId: String(friend), slug: "giftcard", userId: String(u) },
			IDS,
			polar.create
		);
		const intent = await CheckoutIntentModel.findOne({ userId: u }).lean();
		const order = polarOrder(u, {
			checkout_id: intent?.polarCheckoutId,
			metadata: { recipientId: String(stranger) },
			product: { metadata: { credits: 1000 }, name: "Gift card" },
			product_id: "prod_gc",
		});
		await handleOrderPaid(order, IDS);
		await handleOrderPaid(order, IDS);
		const coupons = await CouponModel.find({ purchasedById: u }).lean();
		expect(coupons).toHaveLength(1);
		expect(coupons[0]?.rewardAmount).toBe(100_000);
		expect(
			await NotificationModel.countDocuments({
				recipientId: friend,
				type: "giftcard.issued",
			})
		).toBe(1);
		expect(
			await NotificationModel.countDocuments({ recipientId: stranger })
		).toBe(0);
	});

	test("gift card without credits metadata is valued from the net amount", async () => {
		const u = await makeUser();
		const order = polarOrder(u, { net_amount: 300, product_id: "prod_gc" });
		await handleOrderPaid(order, IDS);
		const coupon = await CouponModel.findOne({ purchasedById: u }).lean();
		expect(coupon?.rewardAmount).toBe(30_000);
	});

	test("TF2 order: paid in full → pending + stock reserved once; underpaid or foreign → failed", async () => {
		await StockModel.create({ priceCents: 250, quantity: 5, type: "key" });
		const u = await makeUser();
		const order = await createTf2Order(u, "key", 2);
		const polar = fakePolar();
		await startExchangeCheckout(order, String(u), IDS, polar.create);
		expect(polar.calls[0]).toMatchObject({
			amount: 500,
			products: ["prod_ex"],
		});
		const intent = await CheckoutIntentModel.findOne({ userId: u }).lean();
		const paid = polarOrder(u, {
			checkout_id: intent?.polarCheckoutId,
			net_amount: 500,
			product_id: "prod_ex",
		});
		await handleOrderPaid(paid, IDS);
		await handleOrderPaid(paid, IDS);
		expect((await ExchangeOrderModel.findById(order.id).lean())?.status).toBe(
			"pending"
		);
		expect((await StockModel.findOne({ type: "key" }).lean())?.quantity).toBe(
			3
		);

		const second = await createTf2Order(u, "key", 1);
		const under = polarOrder(u, {
			metadata: { exchangeOrderId: second.id },
			net_amount: 100,
			product_id: "prod_ex",
		});
		await handleOrderPaid(under, IDS);
		expect((await paymentOf(under.id))?.status).toBe("failed");
		expect((await ExchangeOrderModel.findById(second.id).lean())?.status).toBe(
			"awaiting_payment"
		);

		const other = await makeUser();
		const foreign = await createTf2Order(other, "key", 1);
		const stolen = polarOrder(u, {
			metadata: { exchangeOrderId: foreign.id },
			net_amount: 250,
			product_id: "prod_ex",
		});
		await handleOrderPaid(stolen, IDS);
		expect((await ExchangeOrderModel.findById(foreign.id).lean())?.status).toBe(
			"awaiting_payment"
		);
	});
});

describe("refunds", () => {
	test("redeemed gift card: credits are clawed back from the redeemer", async () => {
		const u = await makeUser();
		const order = polarOrder(u, {
			product: { metadata: { credits: 10 }, name: "Gift card" },
			product_id: "prod_gc",
		});
		await handleOrderPaid(order, IDS);
		const coupon = await CouponModel.findOne({ purchasedById: u }).lean();
		const friend = await makeUser();
		await redeemCoupon(friend, coupon?.code ?? "");
		expect((await profileOf(friend))?.credits).toBe(1000);
		const alertsBefore = await staffAlerts();

		await handleOrderRefunded({ ...order, refunded_amount: 500 });
		expect((await profileOf(friend))?.credits).toBe(0);
		expect((await paymentOf(order.id))?.unrecovered).toMatchObject({
			clawedBack: true,
			redeemerId: String(friend),
			type: "giftcard.redeemed",
		});
		expect(await staffAlerts()).toBe(alertsBefore + 1);
	});

	test("redeemed gift card already spent: account flagged, nothing goes negative", async () => {
		const u = await makeUser();
		const order = polarOrder(u, {
			product: { metadata: { credits: 10 }, name: "Gift card" },
			product_id: "prod_gc",
		});
		await handleOrderPaid(order, IDS);
		const coupon = await CouponModel.findOne({ purchasedById: u }).lean();
		const friend = await makeUser();
		await redeemCoupon(friend, coupon?.code ?? "");
		await mongoose.connection
			.collection("profiles")
			.updateOne({ userId: friend }, { $set: { credits: 200 } });
		await handleOrderRefunded({ ...order, refunded_amount: 500 });
		expect((await profileOf(friend))?.credits).toBe(200);
		expect((await paymentOf(order.id))?.unrecovered).toMatchObject({
			clawedBack: false,
			creditsCents: 1000,
		});
	});

	test("unused gift card code is voided without an alert", async () => {
		const u = await makeUser();
		const order = polarOrder(u, { product_id: "prod_gc" });
		await handleOrderPaid(order, IDS);
		const alertsBefore = await staffAlerts();
		await handleOrderRefunded({ ...order, refunded_amount: 500 });
		const coupon = await CouponModel.findOne({ purchasedById: u }).lean();
		expect(coupon?.usesRemaining).toBe(0);
		expect((await paymentOf(order.id))?.unrecovered ?? null).toBeNull();
		expect(await staffAlerts()).toBe(alertsBefore);
	});

	test("EXP packs: existing copies removed, used ones reported", async () => {
		const u = await makeUser();
		const pack = await makeItem({ function: "Item_ExpPack1", price: 300 });
		const order = polarOrder(u, {
			product: { metadata: { itemId: pack, quantity: 3 }, name: "EXP" },
			product_id: "prod_exp",
		});
		await handleOrderPaid(order, IDS);
		const copies = await InventoryItemModel.find({ userId: u }).lean();
		expect(copies).toHaveLength(3);
		await InventoryItemModel.deleteOne({ _id: copies[0]?._id }); // used
		await handleOrderRefunded({ ...order, refunded_amount: 500 });
		expect(await InventoryItemModel.countDocuments({ userId: u })).toBe(0);
		expect((await paymentOf(order.id))?.unrecovered).toMatchObject({
			missingInventoryIds: [String(copies[0]?._id)],
			type: "exppack.used",
		});
	});

	test("delivered TF2 order is reported, undelivered one is cancelled with stock back", async () => {
		await StockModel.create({ priceCents: 250, quantity: 5, type: "key" });
		const u = await makeUser();
		const pay = async (qty: number) => {
			const o = await createTf2Order(u, "key", qty);
			const po = polarOrder(u, {
				metadata: { exchangeOrderId: o.id },
				net_amount: o.priceCents,
				product_id: "prod_ex",
				total_amount: o.priceCents,
			});
			await handleOrderPaid(po, IDS);
			return { o, po };
		};
		const delivered = await pay(1);
		const open = await pay(2);
		expect((await StockModel.findOne({ type: "key" }).lean())?.quantity).toBe(
			2
		);
		await processOrders(
			"deliver",
			{ orderId: delivered.o.id },
			{
				id: new ObjectId(),
				name: "admin",
			}
		);

		await handleOrderRefunded({ ...open.po, refunded_amount: 500 });
		expect((await ExchangeOrderModel.findById(open.o.id).lean())?.status).toBe(
			"refunded"
		);
		expect((await StockModel.findOne({ type: "key" }).lean())?.quantity).toBe(
			4
		);

		await handleOrderRefunded({ ...delivered.po, refunded_amount: 250 });
		expect((await paymentOf(delivered.po.id))?.unrecovered).toMatchObject({
			exchangeOrderId: delivered.o.id,
			type: "exchange.delivered",
		});
	});

	test("partial refund is recorded with its amount, then a full refund reverts", async () => {
		const u = await makeUser();
		const order = polarOrder(u, { net_amount: 1000, product_id: "prod_gc" });
		await handleOrderPaid(order, IDS);
		const alertsBefore = await staffAlerts();
		await handleOrderRefunded({ ...order, refunded_amount: 300 });
		await handleOrderRefunded({ ...order, refunded_amount: 300 }); // redelivery
		expect(await paymentOf(order.id)).toMatchObject({
			refundedCents: 300,
			status: "partially_refunded",
		});
		expect(await staffAlerts()).toBe(alertsBefore + 1);
		expect(
			(await CouponModel.findOne({ purchasedById: u }).lean())?.usesRemaining
		).toBe(1);

		await handleOrderRefunded({ ...order, refunded_amount: 1000 });
		expect(await paymentOf(order.id)).toMatchObject({
			refundedCents: 1000,
			status: "refunded",
		});
		expect(
			(await CouponModel.findOne({ purchasedById: u }).lean())?.usesRemaining
		).toBe(0);
	});

	test("a full refund before a retried order.paid: the retry grants nothing", async () => {
		const u = await makeUser();
		const order = polarOrder(u, { net_amount: 1000, product_id: "prod_gc" });
		// order.paid failed (rolled back, no row) → staff refund → Polar retries.
		await handleOrderRefunded({ ...order, refunded_amount: 1000 });
		expect(await paymentOf(order.id)).toMatchObject({
			refundedCents: 1000,
			status: "refunded",
			userId: u,
		});
		await handleOrderPaid(order, IDS);
		expect(await CouponModel.countDocuments({ purchasedById: u })).toBe(0);
		expect((await paymentOf(order.id))?.status).toBe("refunded");
	});

	test("a late, smaller partial refund does not lower refundedCents or alert again", async () => {
		const u = await makeUser();
		const order = polarOrder(u, { net_amount: 1000, product_id: "prod_gc" });
		await handleOrderPaid(order, IDS);
		const alertsBefore = await staffAlerts();
		await handleOrderRefunded({ ...order, refunded_amount: 500 });
		await handleOrderRefunded({ ...order, refunded_amount: 200 }); // stale
		expect(await paymentOf(order.id)).toMatchObject({
			refundedCents: 500,
			status: "partially_refunded",
		});
		expect(await staffAlerts()).toBe(alertsBefore + 1);
	});
});

describe("transient errors during fulfilment (chaos-03)", () => {
	test("a failed profile read aborts the webhook (Polar redelivers) instead of failing the paid order", async () => {
		const u = await makeUser();
		const friend = await makeUser();
		await startCheckout(
			{ recipientId: String(friend), slug: "giftcard", userId: String(u) },
			IDS,
			fakePolar().create
		);
		const order = polarOrder(u, { net_amount: 500, product_id: "prod_gc" });
		const shutdown = Object.assign(
			new Error("Failing command via failCommand"),
			{
				code: 91,
				codeName: "ShutdownInProgress",
			}
		);
		const find = spyOn(ProfileModel, "findOne").mockImplementationOnce((() => ({
			lean: () => Promise.reject(shutdown),
		})) as never);
		try {
			await expect(handleOrderPaid(order, IDS)).rejects.toThrow(
				"Failing command via failCommand"
			);
		} finally {
			find.mockRestore();
		}
		// Nothing recorded: the transaction aborted, so the redelivery fulfils.
		expect(await paymentOf(order.id)).toBeNull();
		await handleOrderPaid(order, IDS);
		const payment = await paymentOf(order.id);
		expect(payment?.status).toBe("fulfilled");
		expect(
			await CouponModel.countDocuments({ paymentOrderId: payment?._id })
		).toBe(1);
	});

	test("a customer without a profile is still a permanent failure", async () => {
		const order = polarOrder(new ObjectId(), { product_id: "prod_gc" });
		await handleOrderPaid(order, IDS);
		const payment = await paymentOf(order.id);
		expect(payment?.status).toBe("failed");
		expect(payment?.fulfilment).toEqual({ reason: "no profile for customer" });
	});
});
