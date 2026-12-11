// The swap of an accepted trade offer (accept_offer.php): every item changes
// owner through the item gateway (one `traded` history entry per item, in
// this transaction), then credits and gems move. Split out of ./trades.ts.
import { tradesCreditsForGems } from "@hype/contracts/market-limits";
import { TradeItemModel } from "@hype/db";
import { applyDeltas } from "@hype/db/lib/wallet";

import { handOver, pruneLoadout } from "../inventory";

import type { ObjectId, Session } from "./common";
import type { OfferLean } from "./trade-views";

/**
 * An item is gone, a side cannot pay, or the offer swaps credits for gems
 * (sent before that was refused): the offer is voided by the caller.
 */
export class TradeInvalid extends Error {}

export async function executeOffer(offer: OfferLean, session: Session) {
	if (
		tradesCreditsForGems({
			myCredits: offer.money,
			myGems: offer.gems,
			theirCredits: offer.partnerMoney,
			theirGems: offer.partnerGems,
		})
	) {
		throw new TradeInvalid();
	}
	const tradeItems = await TradeItemModel.find({ tradeId: offer._id }, null, {
		session,
	}).lean();
	const ref = { id: offer._id, type: "TradeOffer" };
	for (const ti of tradeItems) {
		const toSender = String(ti.ownerId) === String(offer.partnerId);
		const newOwner = toSender ? offer.senderId : offer.partnerId;
		const newSteamId = toSender ? offer.senderSteamId : offer.partnerSteamId;
		// Conditional on the old owner: only one of two racing accepts moves it.
		// biome-ignore lint/performance/noAwaitInLoops: sequential conditional updates inside one transaction
		const serial = await handOver(
			ti.inventoryItemId,
			ti.ownerId,
			{ steamId: newSteamId, userId: newOwner },
			{ event: "traded", ref },
			session
		);
		if (serial === null) {
			throw new TradeInvalid();
		}
		if (ti.serial !== serial) {
			// The offer keeps the serial so its items link to their history.
			await TradeItemModel.updateOne(
				{ _id: ti._id },
				{ $set: { serial } },
				{ session }
			);
		}
	}
	// Traded items leave their owner: unequip the last copies on both sides.
	await pruneLoadout(offer.senderId, { session });
	await pruneLoadout(offer.partnerId, { session });
	// Debit both sides first (guarded: never negative), then credit.
	const moves: [ObjectId, Record<string, number>, string][] = [
		[
			offer.senderId,
			{ credits: -offer.money, gems: -offer.gems },
			"trade.give",
		],
		[
			offer.partnerId,
			{ credits: -offer.partnerMoney, gems: -offer.partnerGems },
			"trade.give",
		],
		[
			offer.senderId,
			{ credits: offer.partnerMoney, gems: offer.partnerGems },
			"trade.receive",
		],
		[
			offer.partnerId,
			{ credits: offer.money, gems: offer.gems },
			"trade.receive",
		],
	];
	for (const [userId, deltas, reason] of moves) {
		if (Object.values(deltas).some((v) => v !== 0)) {
			// biome-ignore lint/performance/noAwaitInLoops: ordered wallet ops inside one transaction
			await applyDeltas(userId, deltas, { reason, ref, session });
		}
	}
}
