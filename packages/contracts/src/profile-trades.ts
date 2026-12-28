// The Trades tab of a profile (#1374): the player's Market items for sale
// and their latest Market trades. Their Outpost trades come from the
// Outpost's own public lists, by `ownerId` (TF2 trades) and by SteamID
// (titan trade posts). What a sale left the seller after the fee and the
// credits on top of an item trade stay theirs: a profile shows the price only.

import { z } from "zod";

import { listingSchema } from "./market";
import { mySaleSchema } from "./market-exchange";

/** Market listings shown on the tab, newest first. */
export const PROFILE_TRADES_LISTINGS = 12;
/** Latest Market trades shown on the tab, sales and purchases together. */
export const PROFILE_TRADES_RECENT = 8;

/** One finished Market trade of the player: what they sold or bought. */
export const profileTradeSchema = mySaleSchema.omit({
	extraCredits: true,
	fee: true,
});
export type ProfileTrade = z.infer<typeof profileTradeSchema>;

export const profileTradesSchema = z.object({
	/** Active Market listings, newest first. */
	listings: z.array(listingSchema),
	/** The player has more active listings than `listings` holds. */
	moreListings: z.boolean(),
	/** The player's account id: the Outpost's `ownerId` filter. */
	ownerId: z.string(),
	/** Latest finished Market trades, newest first. */
	recent: z.array(profileTradeSchema),
});
export type ProfileTrades = z.infer<typeof profileTradesSchema>;
