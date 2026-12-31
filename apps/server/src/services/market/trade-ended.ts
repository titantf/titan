// What happened to a trade offer that somebody still tries to accept, decline or
// cancel: it was answered in another tab, on another device or by the other
// player, or its time is over.
import { TradeOfferModel, type TradeStatus } from "@hype/db";

import { type Id, type Session, toObjectId } from "./common";

const ENDED: Record<Exclude<TradeStatus, "pending">, string> = {
	accepted: "This trade offer was already accepted, and the trade is done.",
	cancelled:
		"This trade offer was cancelled by its sender. Nothing was traded.",
	declined: "This trade offer was already declined. Nothing was traded.",
	expired: "This trade offer has expired. Nothing was traded.",
	invalid:
		"This trade offer has ended because it could not go through any more. Nothing was traded.",
};

/** Why `userId` can do nothing with this offer. Only its two players are told. */
export async function endedMessage(
	offerId: Id,
	userId: Id,
	at: Date,
	session?: Session
): Promise<string> {
	const me = toObjectId(userId);
	const offer = await TradeOfferModel.findOne(
		{ _id: toObjectId(offerId), $or: [{ senderId: me }, { partnerId: me }] },
		{ expiresAt: 1, status: 1 },
		session ? { session } : {}
	).lean<{ expiresAt?: Date | null; status: TradeStatus }>();
	if (offer && offer.status !== "pending") {
		return ENDED[offer.status];
	}
	// Its time is over, and the job that ends it has not run yet.
	return offer?.expiresAt && offer.expiresAt <= at
		? ENDED.expired
		: "This trade offer does not exist.";
}
