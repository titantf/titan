// What the player sees of a gift that is on its way: the newest Steam offer of
// this account without an order, and why the bot refused it. The gifts that
// arrived live in ./donations.ts.
import type { BotGiftOffer } from "@hype/contracts/bot-exchange";
import { KeyTradeOfferModel, type KeyTradeOfferState } from "@hype/db";

import { declineMessage } from "./messages";

/** Reasons that read differently for a gift than for an order. */
const GIFT_REFUSALS: Record<string, string> = {
	ADMIN_FAILED:
		"Staff closed an order of yours around the time of this offer, so the bot did not take it as a gift. Your items were not taken. Send them again in an hour.",
	ORDER_CANCELLED:
		"You cancelled an order around the time of this offer, so the bot did not take it as a gift. Your items were not taken. Send them again in an hour.",
	ORDER_EXPIRED:
		"An order of yours ran out around the time of this offer, so the bot did not take it as a gift. Your items were not taken. Send them again in an hour.",
	ORDER_NOT_FOUND:
		"The message looked like an order code, but there is no open order with it. Your items were not taken. Send a gift without a code.",
};

/** The newest offer of this account that belongs to no order, not older than `withinMs`. */
export async function latestGiftOffer(
	steamId: string,
	now: Date,
	withinMs: number
): Promise<BotGiftOffer | null> {
	const offer = await KeyTradeOfferModel.findOne({
		orderId: null,
		partnerSteamId: steamId,
		state: { $in: ["claimed", "declined", "fulfilled", "released"] },
		updatedAt: { $gte: new Date(now.getTime() - withinMs) },
	})
		.sort({ updatedAt: -1 })
		.lean<{
			reason?: string;
			state: KeyTradeOfferState;
			tradeOfferId: string;
			updatedAt: Date;
		}>();
	if (!offer) {
		return null;
	}
	const base = { at: offer.updatedAt.toISOString(), id: offer.tradeOfferId };
	if (offer.state === "claimed" || offer.state === "fulfilled") {
		return {
			...base,
			message: null,
			state: offer.state === "claimed" ? "accepting" : "received",
		};
	}
	const reason = offer.reason ?? "";
	return {
		...base,
		message: GIFT_REFUSALS[reason] ?? declineMessage(reason),
		state: "refused",
	};
}
