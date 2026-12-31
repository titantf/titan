// After a delivery: Steam can still take the trade back (Steam Support, a failed
// commit). The bot reads each delivered withdrawal again, daily for 30 days, the
// same way as the payments (./refunds). A reversed one is marked once, together
// with the notice to the player and one staff alert. Nothing else moves: no
// gems, no stock and no second offer. Staff decide.
import type { BotPayoutDelivered } from "@hype/contracts/bot-exchange";
import { ExchangeOrderModel } from "@hype/db";

import type { ClientSession } from "../commerce/types";
import { notify } from "../commerce/users";
import { type PostDeps, postToFeed } from "../discord-feeds/post";
import { payoutAlertMessage } from "./payout-alert";
import {
	conflict,
	findOrder,
	type PayoutOrderLean,
	WITHDRAWAL,
} from "./payout-order";
import { VERIFY_EVERY_MS, VERIFY_WINDOW_MS } from "./records";
import { reversalOf } from "./trade-states";

/**
 * Delivered by the bot (only then the trade id is there: one that staff handed
 * over keeps the bot's old offer, which says nothing about the delivery).
 */
const DELIVERED = {
	"payout.state": "done",
	"payout.tradeId": { $exists: true },
	"payout.tradeOfferId": { $gt: "" },
	status: "delivered",
	type: WITHDRAWAL.type,
} as const;

/**
 * Delivered withdrawals whose trade is due for another look. The one asked for
 * longest ago comes first, so trades without an answer hold nobody back.
 */
export async function listDeliveredPayouts(
	now = new Date(),
	limit = 50
): Promise<BotPayoutDelivered[]> {
	const rows = await ExchangeOrderModel.find(
		{
			...DELIVERED,
			$or: [
				{ "payout.verifiedAt": { $exists: false } },
				{
					"payout.verifiedAt": {
						$lt: new Date(now.getTime() - VERIFY_EVERY_MS),
					},
				},
			],
			handledAt: { $gte: new Date(now.getTime() - VERIFY_WINDOW_MS) },
		},
		{ "payout.tradeOfferId": 1 }
	)
		.sort({ "payout.verifyTriedAt": 1, _id: 1 })
		.limit(limit)
		.lean<PayoutOrderLean[]>();
	if (rows.length > 0) {
		await ExchangeOrderModel.updateMany(
			{ ...DELIVERED, _id: { $in: rows.map((r) => r._id) } },
			{ $set: { "payout.verifyTriedAt": now } }
		);
	}
	return rows.map((r) => ({
		orderId: String(r._id),
		tradeOfferId: r.payout?.tradeOfferId ?? "",
	}));
}

export interface PayoutVerification {
	offerState?: number | undefined;
	orderId: string;
	tradeOfferId: string;
	tradeStatus: number;
}

/** Marks it and tells the player. False when it was marked before. */
async function markReversed(
	input: PayoutVerification,
	reversal: string,
	now: Date,
	session: ClientSession
): Promise<boolean> {
	const order = await ExchangeOrderModel.findOneAndUpdate(
		{
			...DELIVERED,
			_id: input.orderId,
			"payout.tradeOfferId": input.tradeOfferId,
		},
		{
			$set: {
				"payout.reason": "STEAM_ROLLBACK",
				"payout.reversedAt": now,
				"payout.state": "reversed",
				"payout.tradeStatus": input.tradeStatus,
				"payout.verifiedAt": now,
			},
		},
		{ returnDocument: "after", session }
	).lean<PayoutOrderLean>();
	if (!order) {
		return false;
	}
	await notify(
		{
			message: `Steam reversed the trade that delivered your withdrawal (${reversal}). Staff will look at it. Nothing is sent again until then.`,
			payload: { href: "/orders", tradeOfferId: input.tradeOfferId },
			recipientId: order.userId,
			title: "Withdrawal reversed",
			type: "tradebot.reversed",
		},
		session
	);
	return true;
}

/**
 * The bot's report of a delivered withdrawal's trade now. The mark, the notice
 * and the staff alert are saved in one transaction, so a repeated or parallel
 * report changes nothing and tells nobody twice. The alert goes out at once, or
 * later by the retry job while Discord does not take it.
 */
export async function recordPayoutVerification(
	input: PayoutVerification,
	now = new Date(),
	deps: PostDeps = {}
): Promise<{ reversed: boolean }> {
	const { payout } = await findOrder(input.orderId);
	if (
		payout?.tradeOfferId !== input.tradeOfferId ||
		!(payout.tradeId && ["done", "reversed"].includes(payout.state))
	) {
		throw conflict(
			"PAYOUT_NOT_DELIVERED",
			"This offer did not deliver the withdrawal"
		);
	}
	const reversal = reversalOf(input);
	if (!reversal) {
		await ExchangeOrderModel.updateOne(
			{ ...DELIVERED, _id: input.orderId },
			{
				$set: {
					"payout.tradeStatus": input.tradeStatus,
					"payout.verifiedAt": now,
				},
			}
		);
		return { reversed: false };
	}
	await postToFeed(
		"tickets",
		`payout-reversed:${input.orderId}`,
		payoutAlertMessage("payout-reversed"),
		{ claim: (session) => markReversed(input, reversal, now, session) },
		{ ...deps, now }
	);
	return { reversed: true };
}
