// An item leaves the wishlist when its player gets it, whichever way (#4987).
import { StoreFavouriteModel } from "@hype/db";

import type { Arrival } from "./auto-open";
import type { ClientSession } from "./items";

/** The item ids that reached each player. */
export function itemsByPlayer(
	arrivals: readonly Arrival[]
): Map<string, string[]> {
	const byPlayer = new Map<string, Set<string>>();
	for (const { itemId, userId } of arrivals) {
		if (!userId) {
			continue;
		}
		const player = String(userId);
		const items = byPlayer.get(player) ?? new Set<string>();
		items.add(String(itemId));
		byPlayer.set(player, items);
	}
	return new Map([...byPlayer].map(([player, items]) => [player, [...items]]));
}

export async function leaveWishlists(
	arrivals: readonly Arrival[],
	session: ClientSession
): Promise<void> {
	const players = itemsByPlayer(arrivals);
	if (players.size === 0) {
		return;
	}
	await StoreFavouriteModel.bulkWrite(
		[...players].map(([userId, itemIds]) => ({
			deleteMany: { filter: { itemId: { $in: itemIds }, userId } },
		})),
		{ session }
	);
}
