// The sale rules of a website look bought outside the shop: the Loadout's
// Wardrobe pickers and the Flair route take the credits themselves, not through
// executePurchase (./purchase). The look is the same store item there, so what
// staff set on it (dates, Titan+ only, a number of copies) holds there too.
import type { SiteItemSource } from "@hype/contracts/site-items";

import { siteStoreItems } from "../inventory/site-items";
import { takeSaleRules } from "./sale-rules";
import type { ClientSession, ObjectId } from "./types";

/**
 * Refuse a look that is not sold to this player now, and take its limited copy.
 * Call it inside the transaction that charges the player. A look without a
 * store item yet has no rules.
 */
export async function takeLookSaleRules(
	userId: ObjectId | string,
	look: { id: string; source: SiteItemSource },
	session: ClientSession
): Promise<void> {
	const items = await siteStoreItems(look.source, [look.id], session);
	const lines = [...items.values()].map((_id) => ({ item: { _id } }));
	if (lines.length > 0) {
		await takeSaleRules({ userId }, lines, session);
	}
}
