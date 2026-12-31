// After a payment: which trades the bot reads on Steam again, daily for 30 days.
// What it finds is recorded in ./refunds, or in ./donations for a gift.
import { KeyPaymentModel, TradeBotDonationModel } from "@hype/db";

import { type PaymentLean, VERIFY_EVERY_MS, VERIFY_WINDOW_MS } from "./records";

export const toVerify = (p: PaymentLean) => ({
	orderId: String(p.orderId) as string | null,
	receivedAt: p.receivedAt.toISOString(),
	tradeOfferId: p.tradeOfferId,
});

/**
 * Payments that still gave the player something: not flagged, or flagged by
 * staff without taking anything back. Steam can still reverse those.
 */
export const STILL_PAID = {
	$nor: [
		{ "refund.automatic": true },
		{ "refund.owedAmount": { $gt: 0 } },
		{ "refund.revokedAmount": { $gt: 0 } },
		{ "refund.revokedMs": { $gt: 0 } },
	],
};

/**
 * Bot payments and donations whose trade status is due for a re-check
 * (rollback detection). `orderId` is null for a donation. The one asked for
 * longest ago comes first, so trades without an answer hold nobody back.
 */
export async function listPaymentsToVerify(now = new Date(), limit = 50) {
	const due = {
		$or: [
			{ verifiedAt: { $exists: false } },
			{ verifiedAt: { $lt: new Date(now.getTime() - VERIFY_EVERY_MS) } },
		],
		receivedAt: { $gte: new Date(now.getTime() - VERIFY_WINDOW_MS) },
	};
	const [payments, donations] = await Promise.all([
		KeyPaymentModel.find({
			...due,
			...STILL_PAID,
			source: "bot",
		})
			.sort({ verifyTriedAt: 1, _id: 1 })
			.limit(limit)
			.lean<PaymentLean[]>(),
		TradeBotDonationModel.find({ ...due, state: "received" })
			.sort({ verifyTriedAt: 1, _id: 1 })
			.limit(limit)
			.lean<{ _id: string; receivedAt: Date }[]>(),
	]);
	const tried = { $set: { verifyTriedAt: now } };
	await Promise.all([
		KeyPaymentModel.updateMany(
			{ _id: { $in: payments.map((p) => p._id) } },
			tried
		),
		TradeBotDonationModel.updateMany(
			{ _id: { $in: donations.map((d) => d._id) } },
			tried
		),
	]);
	return [
		...payments.map(toVerify),
		...donations.map((d) => ({
			orderId: null,
			receivedAt: d.receivedAt.toISOString(),
			tradeOfferId: d._id,
		})),
	];
}
