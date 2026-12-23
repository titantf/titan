// Polar order.refunded → take back what the order granted, once.
//
// Full refunds revert the grant where it still exists. Value that already
// left the buyer's hands cannot simply be deleted, so it is recorded on the
// PaymentOrder (`unrecovered`) and staff are notified:
//   - a gift card code that was already redeemed: the redeemer's credits are
//     debited when they still have them, otherwise the account is flagged;
//   - EXP packs that were used, sold or traded (inventory rows gone);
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
import { endCopies, pruneLoadout } from "../inventory";
import { shortenPlus } from "./plus";
import { type Fulfilled, type PolarSlug, userIdOf } from "./polar";
import type { ClientSession, ObjectId } from "./types";
import { notify } from "./users";

interface RefundedPayment {
	_id: ObjectId;
	fulfilment?: Fulfilled;
	polarOrderId: string;
	polarSubscriptionId?: string | null;
	slug: PolarSlug;
	userId?: ObjectId;
}

type Unrecovered = Record<string, unknown>;

/** Tell every admin/root that a payment needs a look. */
async function notifyStaff(
	payment: RefundedPayment,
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
					paymentOrderId: String(payment._id),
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
	// Through the item gateway: each removed copy gets its history entry.
	const present = await endCopies(
		payment.userId,
		ids,
		{
			event: "destroyed",
			ref: { id: payment._id, type: "PaymentOrder" },
			via: "refund",
		},
		session
	);
	if (present.length) {
		await pruneLoadout(payment.userId, { session });
	}
	const kept = new Set(present.map(String));
	const missing = ids.map(String).filter((id) => !kept.has(id));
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
		case "exchange":
			return revertExchange(payment, session);
		default:
			return null;
	}
}

/** What came back in all: Polar keeps the tax apart, `totalAmount` has it in. */
const refundedTotal = (order: PolarOrder): number =>
	order.refundedAmount + (order.refundedTaxAmount ?? 0);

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
				`Polar order ${order.id} was partially refunded ($${(refundedTotal(order) / 100).toFixed(2)} of $${(order.totalAmount / 100).toFixed(2)}). Nothing was reverted automatically.`,
				session
			);
		}
	});
}

/**
 * A full refund of an order that was never fulfilled (its order.paid failed
 * and Polar is still retrying it, or has not arrived yet): record the order
 * as refunded so a later order.paid — which only fulfils `processing` rows or
 * missing ones — grants nothing for it.
 */
async function tombstoneUnfulfilled(
	order: PolarOrder,
	session: ClientSession
): Promise<void> {
	await PaymentOrderModel.updateOne(
		{ polarOrderId: order.id, status: "processing" },
		{ $set: { refundedCents: refundedTotal(order), status: "refunded" } },
		{ session }
	);
	const userId = userIdOf(order);
	await PaymentOrderModel.updateOne(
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
		{ session, upsert: true }
	);
}

/** order.refunded → full refunds revert the grant once; partial ones are recorded. */
export async function handleOrderRefunded(order: PolarOrder): Promise<void> {
	if (refundedTotal(order) < order.totalAmount) {
		await recordPartialRefund(order);
		return;
	}
	await withTransaction(async (session) => {
		const payment = await PaymentOrderModel.findOneAndUpdate(
			{
				polarOrderId: order.id,
				status: { $in: ["fulfilled", "partially_refunded"] },
			},
			{ $set: { refundedCents: refundedTotal(order), status: "refunded" } },
			{ session }
		).lean<RefundedPayment>();
		if (!payment) {
			await tombstoneUnfulfilled(order, session);
			return;
		}
		if (!payment.userId) {
			return;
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
				`Polar order ${order.id} (${payment.slug}) was refunded but not all value could be taken back (${String(unrecovered.type)}).`,
				session
			);
		}
	});
}
