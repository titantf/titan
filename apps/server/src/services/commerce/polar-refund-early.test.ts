// A card refund of a payment that was not delivered: before its payment was
// handled (a partial one: #3661), or after it failed. And what staff read about
// the refund of a used gift card (#6060).
import { beforeAll, expect, test } from "bun:test";
import {
	CheckoutIntentModel,
	CouponModel,
	NotificationModel,
	PaymentOrderModel,
	ProfileModel,
	UserModel,
} from "@hype/db";

import { checkoutStatus, waitingCheckouts } from "./checkout-status";
import { redeemCoupon } from "./coupons";
import { handleOrderPaid } from "./polar";
import { handleOrderRefunded } from "./polar-refund";
import { makeUser, type Oid, polarOrder, setupTestDb } from "./test-helpers";

setupTestDb("polar_refund_early");

const IDS = {
	exchange: "prod_ex",
	expPack: "prod_exp",
	giftcard: "prod_gc",
	titanPlus: "prod_plus",
};

beforeAll(async () => {
	await UserModel.create({
		email: "staff-early@test.invalid",
		name: "staff",
		role: "admin",
	});
});

const alertsOf = (polarOrderId: string) =>
	NotificationModel.find({
		"payload.polarOrderId": polarOrderId,
		type: "commerce.refund.review",
	}).lean();

test("staff hear of a partial refund that comes before the payment, and the payment still counts", async () => {
	const u = await makeUser();
	const order = polarOrder(u, { netAmount: 1000, productId: "prod_gc" });
	await handleOrderRefunded({ ...order, refundedAmount: 300 });
	const alerts = await alertsOf(order.id);
	expect(alerts).toHaveLength(1);
	expect(alerts[0]?.message).toContain("$3.00 of $10.00");
	expect(alerts[0]?.payload).toMatchObject({
		href: `/admin/users/${u}/economy`,
	});

	// Nothing was recorded that could stop the late payment.
	await handleOrderPaid(order, IDS);
	const payment = await PaymentOrderModel.findOne({
		polarOrderId: order.id,
	}).lean();
	expect(payment?.status).toBe("fulfilled");
	expect(await CouponModel.countDocuments({ purchasedById: u })).toBe(1);
});

test("a partial refund that comes after the full one alerts nobody", async () => {
	const u = await makeUser();
	const order = polarOrder(u, { netAmount: 1000, productId: "prod_gc" });
	await handleOrderPaid(order, IDS);
	await handleOrderRefunded({ ...order, refundedAmount: 1000 });
	const before = (await alertsOf(order.id)).length;
	await handleOrderRefunded({ ...order, refundedAmount: 300 });
	expect(await alertsOf(order.id)).toHaveLength(before);
});

/** A gift card checkout of the player, and the order that pays it. */
async function giftCardOrder(
	userId: Oid,
	polarCheckoutId: string,
	productId = "prod_gc"
) {
	await CheckoutIntentModel.create({
		polarCheckoutId,
		slug: "giftcard",
		userId,
	});
	return polarOrder(userId, {
		checkoutId: polarCheckoutId,
		netAmount: 1000,
		productId,
	});
}

test("a payment that could not be delivered is refunded once staff gave the money back", async () => {
	const u = await makeUser();
	const order = await giftCardOrder(u, "co_failed_refund", "prod_unknown");
	await handleOrderPaid(order, IDS);
	expect((await checkoutStatus(String(u), "co_failed_refund")).state).toBe(
		"failed"
	);

	// Polar may send the same refund twice.
	await handleOrderRefunded({ ...order, refundedAmount: 1000 });
	await handleOrderRefunded({ ...order, refundedAmount: 1000 });
	const rows = await PaymentOrderModel.find({ polarOrderId: order.id }).lean();
	expect(rows).toHaveLength(1);
	expect(rows[0]).toMatchObject({ refundedCents: 1000, status: "refunded" });
	expect((await checkoutStatus(String(u), "co_failed_refund")).state).toBe(
		"refunded"
	);
});

test("a full refund that comes before the payment ends the wait on the return page", async () => {
	const u = await makeUser();
	const order = await giftCardOrder(u, "co_early_refund");
	await handleOrderRefunded({ ...order, refundedAmount: 1000 });
	expect((await checkoutStatus(String(u), "co_early_refund")).state).toBe(
		"refunded"
	);
	expect(await waitingCheckouts(u)).toEqual([]);

	// The late payment changes nothing.
	await handleOrderPaid(order, IDS);
	expect((await checkoutStatus(String(u), "co_early_refund")).state).toBe(
		"refunded"
	);
	expect(await CouponModel.countDocuments({ purchasedById: u })).toBe(0);
});

/** What staff read when a used $10 gift card is refunded. */
async function usedCardAlert(creditsLeft: number) {
	const buyer = await makeUser();
	const friend = await makeUser();
	const order = polarOrder(buyer, {
		netAmount: 1000,
		product: { metadata: { credits: 10 }, name: "Gift card" },
		productId: "prod_gc",
	});
	await handleOrderPaid(order, IDS);
	const coupon = await CouponModel.findOne({ purchasedById: buyer }).lean();
	await redeemCoupon(friend, coupon?.code ?? "");
	await ProfileModel.updateOne({ userId: friend }, { credits: creditsLeft });
	await handleOrderRefunded({ ...order, refundedAmount: 1000 });
	const alerts = await alertsOf(order.id);
	expect(alerts).toHaveLength(1);
	return alerts[0];
}

test("staff read that value is missing only when the credits of a used gift card are gone", async () => {
	const back = await usedCardAlert(1000);
	expect(back?.title).toBe("Gift card credits taken back");
	expect(back?.message).toContain("all its credits were taken back");
	expect(back?.message).not.toContain("not all value");

	const spent = await usedCardAlert(200);
	expect(spent?.title).toBe("Refund needs review");
	expect(spent?.message).toContain("not all value could be taken back");
});
