// What the bot asks after a start: withdrawals it has not finished, and offers
// that no longer belong to one. Reading only; ./payouts.ts moves the orders.
import type {
	BotPayoutLeftover,
	BotPayoutOpen,
} from "@hype/contracts/bot-exchange";
import { ExchangeOrderModel } from "@hype/db";
import { isoOrNull } from "@hype/db/lib/created-at";

import { orderDate } from "../commerce/exchange";
import {
	kindFilter,
	type PayoutOrderLean,
	payoutContent,
	payoutMessage,
	WITHDRAWAL,
} from "./payout-order";

/** Claims and offers the bot has to finish (also while new ones are switched off). */
export async function listOpenPayouts(
	items = false,
	limit = 100
): Promise<BotPayoutOpen[]> {
	const rows = await ExchangeOrderModel.find({
		...WITHDRAWAL,
		...kindFilter(items),
		"payout.state": { $in: ["sending", "sent"] },
	})
		.sort({ "payout.claimedAt": 1 })
		.limit(limit)
		.lean<PayoutOrderLean[]>();
	return rows.map((r) => ({
		...payoutContent(r),
		accepted: Boolean(r.payout?.acceptedAt),
		active: Boolean(r.payout?.activeAt),
		claimedAt: isoOrNull(r.payout?.claimedAt),
		message: payoutMessage(String(r._id)),
		orderId: String(r._id),
		since: orderDate(r).toISOString(),
		state: r.payout?.state as "sending" | "sent",
		steamId: r.steamId ?? "",
		// The link's token is only handed out with a claim.
		token: "",
		tradeOfferId: r.payout?.tradeOfferId ?? null,
	}));
}

/** Steam closes an offer by itself after two weeks. */
const LEFTOVER_MS = 30 * 86_400_000;

/**
 * Offers that do not pay their withdrawal: the bot asks once after a start and
 * cancels the ones that are still open.
 */
export async function listLeftoverOffers(
	now = new Date(),
	items = false,
	limit = 50
): Promise<BotPayoutLeftover[]> {
	const rows = await ExchangeOrderModel.find({
		...kindFilter(items),
		"payout.claimedAt": { $gt: new Date(now.getTime() - LEFTOVER_MS) },
		"payout.offerIds.0": { $exists: true },
		type: WITHDRAWAL.type,
	})
		.sort({ _id: -1 })
		.limit(limit)
		.lean<PayoutOrderLean[]>();
	return rows.flatMap((r) =>
		(r.payout?.offerIds ?? [])
			.filter((id) => id !== r.payout?.tradeOfferId)
			.map((tradeOfferId) => ({
				...payoutContent(r),
				message: payoutMessage(String(r._id)),
				orderId: String(r._id),
				steamId: r.steamId ?? "",
				tradeOfferId,
			}))
	);
}
