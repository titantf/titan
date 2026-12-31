// An account that is being erased takes on nothing new. Everything a player
// opens on the Marketplace (auction, bid, listing, buy order, bundle) asks this
// in its own transaction; the other half is ../core/account-data/erasing.ts.
import { ProfileModel } from "@hype/db";

import { isBeingErased } from "../core/account-data/erasing";
import { type Actor, MarketError, type Session, toObjectId } from "./common";

/**
 * Refuses it while a deletion run has the account. The profile write first
 * makes it conflict with the run (`settleOpenWrites`), and with another
 * transaction of the same player: the second one starts again and sees the first.
 */
export async function assertKept(
	actor: Actor,
	session: Session
): Promise<void> {
	await ProfileModel.updateOne(
		{ userId: toObjectId(actor.userId) },
		{ $inc: { listingWrites: 1 } },
		{ session }
	);
	if (await isBeingErased(actor.userId, session)) {
		throw new MarketError(
			409,
			"DELETION_STARTED",
			"Your account is being deleted."
		);
	}
}
