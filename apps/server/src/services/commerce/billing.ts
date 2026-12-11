// Payment history (external/accounts payments.php): Titan Plus donations,
// gems exchange purchases, Polar orders and gift-card codes.
import {
	CouponModel,
	DonationModel,
	ExchangeOrderModel,
	PaymentOrderModel,
} from "@hype/db";
import type { ExchangeOrderLean } from "./exchange";
import { serializeOrder } from "./exchange";
import { sortBy } from "./sort";
import type { ObjectId } from "./types";

type Id = string | ObjectId;

export async function billingHistory(userId: Id) {
	const [donations, gems, payments, giftcards] = await Promise.all([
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
		PaymentOrderModel.find({ userId }).sort({ createdAt: -1 }).limit(200).lean<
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
					createdAt: Date;
					rewardAmount: number;
					usesRemaining: number;
				}[]
			>(),
	]);
	return {
		donations: donations.map((d) => ({
			amountCents: d.amountCents,
			currency: d.currency,
			date: d.date ? d.date.toISOString() : null,
			id: String(d._id),
			invoice: typeof d.legacyId === "number" ? d.legacyId : null,
			months: d.months ?? 0,
		})),
		gems: gems.map(serializeOrder),
		giftcards: giftcards.map((g) => ({
			code: g.code,
			createdAt: g.createdAt.toISOString(),
			creditsCents: g.rewardAmount,
			id: String(g._id),
			redeemed: g.usesRemaining <= 0,
		})),
		payments: payments.map((p) => ({
			amountCents: p.amountCents,
			createdAt: p.createdAt.toISOString(),
			currency: p.currency,
			id: String(p._id),
			productName: p.productName,
			slug: p.slug,
			status: p.status,
		})),
	};
}
