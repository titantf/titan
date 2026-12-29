// What happens when copies reach an inventory. The history writers of the item
// gateway (./item-history.ts) and the end of a hold (./item-gateway-hold.ts)
// call this for every copy a player receives, in the transaction that gives it.
import { type Arrival, queueArrivals } from "./auto-open";
import type { ClientSession } from "./items";
import { leaveWishlists } from "./wish-arrivals";

export async function itemsArrived(
	arrivals: readonly Arrival[],
	session: ClientSession
): Promise<void> {
	if (arrivals.length === 0) {
		return;
	}
	await queueArrivals(arrivals, session);
	await leaveWishlists(arrivals, session);
}
