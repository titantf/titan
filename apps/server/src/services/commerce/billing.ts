// Payment history (external/accounts payments.php): Titan Plus donations,
// gems exchange purchases, Polar orders and gift-card codes.
import {
	CouponModel,
	DonationModel,
	ExchangeOrderModel,
	PaymentOrderModel,
	PlusSubscriptionModel,
} from "@hype/db";
import { createdIsoOf } from "@hype/db/lib/created-at";
import { waitingCheckouts } from "./checkout-status";
import { type ExchangeOrderLean, serializeOrder } from "./exchange";
import { sortBy } from "./sort";
import type { ObjectId } from "./types";

type Id = string | ObjectId;

/** Which of these payments were refunded: a gift card of one is worth nothing. */
async function refundedOf(
	paymentIds: readonly (ObjectId | null | undefined)[]
): Promise<Set<string>> {
	const ids = paymentIds.flatMap((id) => (id ? [id] : []));
	const rows = await PaymentOrderModel.find(
		{ _id: { $in: ids }, status: "refunded" },
		{ _id: 1 }
	).lean<{ _id: ObjectId }[]>();
	return new Set(rows.map((row) => String(row._id)));
}

export async function billingHistory(userId: Id) {
	const [donations, gems, payments, giftcards, subscription, waiting] =
		await Promise.all([
			DonationModel.find({ userId })
				.sort(sortBy(["date", -1], ["_id", -1]))
				.limit(200)
				.lean<
					{
						_id: ObjectId;
						amountCents: number;
						currency: string;
						date?: Date | null;
						legacyId?: unknown;
						months?: number;
					}[]
				>(),
			ExchangeOrderModel.find({ type: "Buy Gems", userId })
				.sort(sortBy(["date", -1], ["_id", -1]))
				.limit(200)
				.lean<ExchangeOrderLean[]>(),
			PaymentOrderModel.find({ userId })
				.sort({ createdAt: -1 })
				.limit(200)
				.lean<
					{
						_id: ObjectId;
						amountCents: number;
						createdAt: Date;
						currency: string;
						productName: string;
						slug: string;
						status: string;
					}[]
				>(),
			CouponModel.find({ kind: "giftcard", purchasedById: userId })
				.sort({ createdAt: -1 })
				.limit(200)
				.lean<
					{
						_id: ObjectId;
						code: string;
						createdAt?: Date | null;
						paymentOrderId?: ObjectId | null;
						rewardAmount: number;
						usesRemaining: number;
					}[]
				>(),
			// The Titan+ card subscription that still runs (a revoked one is over).
			PlusSubscriptionModel.findOne(
				{ revokedAt: null, status: { $ne: "canceled" }, userId },
				{ cancelAtPeriodEnd: 1, currentPeriodEnd: 1, status: 1 }
			)
				.sort({ updatedAt: -1 })
				.lean<{
					cancelAtPeriodEnd: boolean;
					currentPeriodEnd?: Date | null;
					status: string;
				}>(),
			waitingCheckouts(userId),
		]);
	const refunded = await refundedOf(giftcards.map((g) => g.paymentOrderId));
	return {
		donations: donations.map((d) => ({
			amountCents: d.amountCents,
			currency: d.currency,
			date: d.date ? d.date.toISOString() : null,
			id: String(d._id),
			invoice: typeof d.legacyId === "number" ? d.legacyId : null,
			// A gift of days is a part of a month: no month count to show.
			months: Math.floor(d.months ?? 0),
		})),
		gems: gems.map(serializeOrder),
		giftcards: giftcards.map((g) => ({
			code: g.code,
			createdAt: createdIsoOf(g),
			creditsCents: g.rewardAmount,
			id: String(g._id),
			// A refund voids an unused code (./gift-card-refund): nobody used it.
			redeemed: g.usesRemaining <= 0,
			refunded: refunded.has(String(g.paymentOrderId)),
		})),
		payments: payments.map((p) => ({
			amountCents: p.amountCents,
			createdAt: createdIsoOf(p),
			currency: p.currency,
			id: String(p._id),
			productName: p.productName,
			slug: p.slug,
			status: p.status,
		})),
		subscription: subscription
			? {
					cancelAtPeriodEnd: subscription.cancelAtPeriodEnd,
					currentPeriodEnd:
						subscription.currentPeriodEnd?.toISOString() ?? null,
					status: subscription.status,
				}
			: null,
		waitingCheckouts: waiting,
	};
}
