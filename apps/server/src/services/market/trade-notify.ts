// Trade offer notifications, shared by sending (./trade-send.ts) and the
// later transitions (./trades.ts).
import type { Id, Session } from "./common";
import { notifyEffect } from "./common";
import type { OfferLean } from "./trade-views";
import { tradeRef } from "./trade-views";

/** Notify one or both sides of an offer (inside the caller's transaction). */
export function notifyTrade(
	offer: Pick<OfferLean, "_id" | "legacyId">,
	recipients: Id[],
	type: string,
	message: string,
	session?: Session | null,
	senderId?: Id
) {
	return notifyEffect(
		recipients.map((recipientId) => ({
			category: "trading" as const,
			message,
			payload: { tradeId: String(offer._id) },
			recipientId,
			senderId,
			title: `Trade Offer #${tradeRef(offer)}`,
			type,
		})),
		session
	);
}
