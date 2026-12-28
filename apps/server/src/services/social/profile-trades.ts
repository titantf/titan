// The Trades tab of a profile (#1374): active Market listings and the latest
// Market trades of a player, from the Market's own queries. Hidden like the
// inventory: a player with a private inventory shows their trades only to
// themselves and staff.

import { hasRole } from "@hype/auth";
import {
	PROFILE_TRADES_LISTINGS,
	PROFILE_TRADES_RECENT,
	type ProfileTrades,
} from "@hype/contracts/profile-trades";
import type { Types } from "mongoose";

import { listingsOfUser } from "../market/listing-views";
import { mySales } from "../market/sales";
import type { Viewer } from "./viewer";

interface TradesOwner {
	settings?: { privateInventory?: boolean | null } | null;
	userId: Types.ObjectId;
}

/** May `viewer` see this player's trades? */
export function canViewTrades(
	profile: TradesOwner,
	viewer: Viewer | null
): boolean {
	if (!profile.settings?.privateInventory) {
		return true;
	}
	return Boolean(
		viewer &&
			(viewer.id === String(profile.userId) || hasRole(viewer.role, "mod"))
	);
}

/** The tab's Market part; the Outpost lists load by `ownerId`. */
export async function profileTrades(
	profile: TradesOwner,
	viewer: Viewer | null
): Promise<ProfileTrades> {
	const userId = String(profile.userId);
	const [listings, sold, bought] = await Promise.all([
		// Signed out is null: the default would read them as the seller's own.
		listingsOfUser(
			userId,
			undefined,
			PROFILE_TRADES_LISTINGS,
			viewer?.id ?? null
		),
		mySales(userId, "sold", undefined, PROFILE_TRADES_RECENT),
		mySales(userId, "bought", undefined, PROFILE_TRADES_RECENT),
	]);
	const recent = [...sold.items, ...bought.items]
		.sort((a, b) => b.soldAt.localeCompare(a.soldAt))
		.slice(0, PROFILE_TRADES_RECENT)
		.map(({ extraCredits: _extra, fee: _fee, ...trade }) => trade);
	return {
		listings: listings.items,
		moreListings: Boolean(listings.nextCursor),
		ownerId: userId,
		recent,
	};
}
