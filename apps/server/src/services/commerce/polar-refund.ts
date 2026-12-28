// Polar order.refunded, or a chargeback the player won (./lost-disputes) →
// take back what the order granted, once.
//
// Full refunds revert the grant where it still exists. Value that already
// left the buyer's hands cannot simply be deleted, so it is recorded on the
// PaymentOrder (`unrecovered`) and staff are notified:
//   - a gift card code that was already redeemed: the redeemer's credits are
//     debited when they still have them, otherwise the account is flagged;
//   - EXP packs that were used, sold or traded (inventory rows gone);
//   - gems that were already spent (./gem-pack);
//   - TF2 items already delivered by staff.
// Partial refunds are recorded as `partially_refunded` with the amount (no
// automatic clawback) and staff are notified.
import { adminRoleQuery } from "@hype/auth";
import type { PolarOrder } from "@hype/auth/lib/polar-hooks";
import {
	CouponClaimModel,
	CouponModel,
	DonationModel,
	ExchangeOrderModel,
	PaymentOrderModel,
	PlusSubscriptionModel,
	StockModel,
	UserModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import { debit, InsufficientFunds } from "@hype/db/lib/wallet";
import { revertGemPack } from "./gem-pack";
import { linkCheckout } from "./payment-outcome";
import { shortenPlus } from "./plus";
import { type Fulfilled, type PolarSlug, userIdOf } from "./polar";
import { endOrderCopies } from "./refund-copies";
import type { ClientSession, ObjectId } from "./types";
import { notify } from "./users";

/** What a staff notice names; `_id` is missing when nothing is recorded yet. */
interface PaymentRef {
	_id?: ObjectId;
	polarOrderId: string;
	userId?: ObjectId | string;
}

interface RefundedPayment extends PaymentRef {
	_id: ObjectId;
	fulfilment?: Fulfilled;
	polarSubscriptionId?: string | null;
	slug: PolarSlug;
	userId?: ObjectId;
}

type Unrecovered = Record<string, unknown>;

/** Tell every admin/root that a payment needs a look. */
async function notifyStaff(
	payment: PaymentRef,
	message: string,
	session: ClientSession
): Promise<void> {
	const staff = await UserModel.find(
		{ role: adminRoleQuery() },
		{ _id: 1 },
		{ session }
	)
		.limit(50)
		.lean<{ _id: ObjectId }[]>();
	for (const s of staff) {
		// biome-ignore lint/performance/noAwaitInLoops: writes share one transaction session
		await notify(
			{
				message,
				payload: {
					// No player on the payment: nothing of theirs to open.
					...(payment.userId
						? { href: `/admin/users/${payment.userId}/economy` }
						: {}),
					paymentOrderId: payment._id ? String(payment._id) : null,
					polarOrderId: payment.polarOrderId,
					userId: payment.userId ? String(payment.userId) : null,
				},
				recipientId: s._id,
				title: "Refund needs review",
				type: "commerce.refund.review",
			},
			session
		);
	}
}

/** Gift card: void an unused code, or claw the credits back from the redeemer. */
async function revertGiftCard(
	payment: RefundedPayment,
	session: ClientSession
): Promise<Unrecovered | null> {
	const voided = await CouponModel.findOneAndUpdate(
		{ paymentOrderId: payment._id, usesRemaining: { $gt: 0 } },
		{ $set: { usesRemaining: 0 } },
		{ session }
	);
	if (voided) {
		return null;
	}
	const coupon = await CouponModel.findOne(
		{ paymentOrderId: payment._id },
		{ _id: 1, rewardAmount: 1 },
		{ session }
	).lean<{ _id: ObjectId; rewardAmount: number }>();
	if (!coupon) {
		return null;
	}
	const claim = await CouponClaimModel.findOne(
		{ couponId: coupon._id },
		{ userId: 1 },
		{ session }
	).lean<{ userId: ObjectId }>();
	if (!claim) {
		return null;
	}
	let clawedBack = false;
	try {
		if (coupon.rewardAmount > 0) {
			await debit(claim.userId, "credits", coupon.rewardAmount, {
				reason: "giftcard.refund-clawback",
				ref: { id: payment._id, type: "PaymentOrder" },
				session,
			});
			clawedBack = true;
		}
	} catch (error) {
		if (!(error instanceof InsufficientFunds)) {
			throw error;
		}
	}
	return {
		clawedBack,
		couponId: String(coupon._id),
		creditsCents: coupon.rewardAmount,
		redeemerId: String(claim.userId),
		type: "giftcard.redeemed",
	};
}

/** EXP packs: delete the copies that still exist, report the rest. */
async function revertExpPack(
	payment: RefundedPayment & { userId: ObjectId },
	session: ClientSession
): Promise<Unrecovered | null> {
	const ids = payment.fulfilment?.inventoryIds;
	if (!Array.isArray(ids) || ids.length === 0) {
		return null;
	}
	const missing = await endOrderCopies(payment, ids.map(String), session);
	return missing.length
		? { missingInventoryIds: missing, type: "exppack.used" }
		: null;
}

/** TF2 order: cancel it while undelivered (releasing stock), else report. */
async function revertExchange(
	payment: RefundedPayment,
	session: ClientSession
): Promise<Unrecovered | null> {
	const ex = await ExchangeOrderModel.findOneAndUpdate(
		{ paymentOrderId: payment._id, status: { $in: ["pending", "failed"] } },
		{ $set: { status: "refunded" } },
		{ session }
	).lean<{ stockReserved?: number; type: string }>();
	if (ex) {
		if (ex.stockReserved) {
			await StockModel.updateOne(
				{ type: ex.type === "Buy Keys" ? "key" : "refined" },
				{ $inc: { quantity: ex.stockReserved } },
				{ session }
			);
		}
		return null;
	}
	const delivered = await ExchangeOrderModel.findOne(
		{ paymentOrderId: payment._id, status: "delivered" },
		{ _id: 1, amount: 1, type: 1 },
		{ session }
	).lean<{ _id: ObjectId; amount: number; type: string }>();
	return delivered
		? {
				amount: delivered.amount,
				exchangeOrderId: String(delivered._id),
				orderType: delivered.type,
				type: "exchange.delivered",
			}
		: null;
}

/**
 * Titan+: take back the time the payment gave, less what a revocation of the
 * subscription already took (./polar-subscription). The donation row goes with
 * the refund, so loyalty must not count the revocation a second time.
 */
async function revertPlus(
	payment: RefundedPayment & { userId: ObjectId },
	session: ClientSession
): Promise<void> {
	const { grantedMs, revokedMs } = payment.fulfilment ?? {};
	if (typeof grantedMs !== "number") {
		return;
	}
	const taken = typeof revokedMs === "number" ? revokedMs : 0;
	await shortenPlus(payment.userId, grantedMs - taken, session);
	if (taken > 0 && payment.polarSubscriptionId) {
		await PlusSubscriptionModel.updateOne(
			{ polarSubscriptionId: payment.polarSubscriptionId },
			{ $set: { takenMs: 0 } },
			{ session }
		);
	}
}

async function revertGrant(
	payment: RefundedPayment & { userId: ObjectId },
	session: ClientSession
): Promise<Unrecovered | null> {
	switch (payment.slug) {
		case "titan-plus":
			await revertPlus(payment, session);
			return null;
		case "giftcard":
			return revertGiftCard(payment, session);
		case "exp-pack":
			return revertExpPack(payment, session);
		case "gem-pack":
			return revertGemPack(payment, session);
		case "exchange":
			return revertExchange(payment, session);
		default:
			return null;
	}
}

/** What came back in all: Polar keeps the tax apart, `totalAmount` has it in. */
const refundedTotal = (order: PolarOrder): number =>
	order.refundedAmount + (order.refundedTaxAmount ?? 0);

const partOf = (order: PolarOrder): string =>
	`$${(refundedTotal(order) / 100).toFixed(2)} of $${(order.totalAmount / 100).toFixed(2)}`;

/**
 * A partial refund of an order that was not fulfilled yet (its order.paid
 * failed or is late): the player still gets all of it when that arrives, and
 * the amount is not on the payment. Staff read that here (#3661). An order
 * that is recorded was handled before, or never gave anything.
 */
async function reportEarlyPartialRefund(
	order: PolarOrder,
	session: ClientSession
): Promise<void> {
	const recorded = await PaymentOrderModel.exists({
		polarOrderId: order.id,
		status: { $ne: "processing" },
	}).session(session);
	if (recorded) {
		return;
	}
	await notifyStaff(
		{ polarOrderId: order.id, userId: userIdOf(order) ?? undefined },
		`Polar order ${order.id} was partially refunded (${partOf(order)}) before its payment was handled here. The player still gets everything they ordered, and the payment will not show the refund.`,
		session
	);
}

async function recordPartialRefund(order: PolarOrder): Promise<void> {
	await withTransaction(async (session) => {
		const payment = await PaymentOrderModel.findOneAndUpdate(
			{
				polarOrderId: order.id,
				// Only ever raise it: a late redelivery of an earlier, smaller
				// partial refund must not lower the amount or alert staff again.
				refundedCents: { $lt: refundedTotal(order) },
				status: { $in: ["fulfilled", "partially_refunded"] },
			},
			{
				$set: {
					refundedCents: refundedTotal(order),
					status: "partially_refunded",
				},
			},
			{ session }
		).lean<RefundedPayment>();
		if (payment) {
			await notifyStaff(
				payment,
				`Polar order ${order.id} was partially refunded (${partOf(order)}). Nothing was reverted automatically.`,
				session
			);
		} else {
			await reportEarlyPartialRefund(order, session);
		}
	});
}

/**
 * A full refund of an order that was never fulfilled (its order.paid failed
 * and Polar is still retrying it, or has not arrived yet): record the order
 * as refunded so a later order.paid — which only fulfils `processing` rows or
 * missing ones — grants nothing for it. One whose order.paid was handled but
 * could not be delivered (`failed`) becomes refunded too, and the checkout
 * learns of the payment: /success and Billing otherwise keep "Not delivered"
 * or "Confirming your payment" after the money went back.
 */
async function tombstoneUnfulfilled(
	order: PolarOrder,
	session: ClientSession
): Promise<void> {
	await PaymentOrderModel.updateOne(
		{ polarOrderId: order.id, status: { $in: ["failed", "processing"] } },
		{ $set: { refundedCents: refundedTotal(order), status: "refunded" } },
		{ session }
	);
	const userId = userIdOf(order);
	const payment = await PaymentOrderModel.findOneAndUpdate(
		{ polarOrderId: order.id },
		{
			$setOnInsert: {
				amountCents: order.totalAmount,
				billingReason: order.billingReason,
				currency: order.currency,
				fulfilment: { reason: "refunded before fulfilment" },
				polarCustomerId: order.customerId,
				polarOrderId: order.id,
				polarProductId: order.productId ?? "",
				productName: order.product?.name ?? order.description,
				refundedCents: refundedTotal(order),
				status: "refunded",
				...(userId ? { userId } : {}),
			},
		},
		{ returnDocument: "after", session, upsert: true }
	).lean<{ _id: ObjectId }>();
	if (payment && userId && order.checkoutId) {
		await linkCheckout(order.checkoutId, userId, payment._id, session);
	}
}

/**
 * Mark a granted payment as refunded and take its grant back, once. False when
 * there is no such payment (never granted, or already taken back).
 */
async function takeBack(
	polarOrderId: string,
	how: { refundedCents: number; text: string },
	session: ClientSession
): Promise<boolean> {
	const payment = await PaymentOrderModel.findOneAndUpdate(
		{ polarOrderId, status: { $in: ["fulfilled", "partially_refunded"] } },
		{ $set: { refundedCents: how.refundedCents, status: "refunded" } },
		{ session }
	).lean<RefundedPayment>();
	if (!payment) {
		return false;
	}
	if (!payment.userId) {
		return true;
	}
	const unrecovered = await revertGrant(
		{ ...payment, userId: payment.userId },
		session
	);
	await DonationModel.deleteOne({ paymentOrderId: payment._id }, { session });
	if (unrecovered) {
		await PaymentOrderModel.updateOne(
			{ _id: payment._id },
			{ $set: { unrecovered } },
			{ session }
		);
		await notifyStaff(
			payment,
			`Polar order ${polarOrderId} (${payment.slug}) ${how.text} but not all value could be taken back (${String(unrecovered.type)}).`,
			session
		);
	}
	return true;
}

/** order.refunded → full refunds revert the grant once; partial ones are recorded. */
export async function handleOrderRefunded(order: PolarOrder): Promise<void> {
	if (refundedTotal(order) < order.totalAmount) {
		await recordPartialRefund(order);
		return;
	}
	await withTransaction(async (session) => {
		const known = await takeBack(
			order.id,
			{ refundedCents: refundedTotal(order), text: "was refunded" },
			session
		);
		if (!known) {
			await tombstoneUnfulfilled(order, session);
		}
	});
}

/**
 * A lost chargeback of an order that was never fulfilled: like
 * `tombstoneUnfulfilled`, but the dispute names nothing except the order.
 */
async function tombstoneLost(
	polarOrderId: string,
	refundedCents: number,
	session: ClientSession
): Promise<void> {
	await PaymentOrderModel.updateOne(
		{ polarOrderId, status: "processing" },
		{ $set: { refundedCents, status: "refunded" } },
		{ session }
	);
	await PaymentOrderModel.updateOne(
		{ polarOrderId },
		{
			$setOnInsert: {
				fulfilment: { reason: "charged back before fulfilment" },
				polarOrderId,
				status: "refunded",
			},
		},
		{ session, upsert: true }
	);
}

/**
 * The bank gave the money back (./lost-disputes): the same as a full refund.
 * True when a grant was taken back in this call.
 */
export const revertLostOrder = (polarOrderId: string): Promise<boolean> =>
	withTransaction(async (session) => {
		const payment = await PaymentOrderModel.findOne(
			{ polarOrderId },
			{ amountCents: 1 },
			{ session }
		).lean<{ amountCents: number }>();
		const refundedCents = payment?.amountCents ?? 0;
		const known = await takeBack(
			polarOrderId,
			{ refundedCents, text: "was charged back" },
			session
		);
		if (!known) {
			await tombstoneLost(polarOrderId, refundedCents, session);
		}
		return known;
	});
