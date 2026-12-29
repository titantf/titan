// "Give yours" on a wishlist or in a friend's collection book (#4987) is a
// trade offer that asks for nothing. Trade offers are Unlisted until the
// player chooses, so without these rules a friend would need the trade link to
// give an item the player asked for.
import {
	InventoryItemModel,
	mongoose,
	ProfileModel,
	StoreFavouriteModel,
} from "@hype/db";

import { offerChoice } from "../market/offer-rules";
import { areFriends } from "../social/friends";
import { canViewWishlist, type WishlistOwner } from "./audience";
import { missingInBook } from "./missing";

type ObjectId = mongoose.Types.ObjectId;

/** The settings that decide who may send a player offers. */
export interface OfferSettings {
	openGifts?: boolean | null;
	privateInventory?: boolean | null;
	privateProfile?: boolean | null;
	tradeOffersTitan?: string | null;
}

type OfferOwner = WishlistOwner & { settings?: OfferSettings | null };

/**
 * Whether the choices of a player leave room for these gifts: a player who
 * chose Friends only or Private for trade offers, or who hides the profile or
 * the inventory, said no to everything else.
 */
export const wishGiftsOpen = (
	settings: OfferSettings | null | undefined
): boolean =>
	!(settings?.privateInventory || settings?.privateProfile) &&
	offerChoice(settings?.tradeOffersTitan) === "unlisted";

const loadOfferOwner = (userId: ObjectId): Promise<OfferOwner | null> =>
	ProfileModel.findOne(
		{ userId },
		{
			"settings.privateInventory": 1,
			"settings.privateProfile": 1,
			"settings.tradeOffersTitan": 1,
			"settings.wishlist": 1,
			steamId: 1,
			userId: 1,
		}
	)
		.lean<OfferOwner>()
		.exec();

/** Without a role: staff may read every list, but are no friend by that. */
const seesList = (owner: OfferOwner, viewerId: string): Promise<boolean> =>
	canViewWishlist(owner, { id: viewerId, name: "", role: null });

/** Whether `ownerId` takes gifts off their wishlist from this player. */
export async function takesWishGifts(
	ownerId: ObjectId,
	viewerId: string
): Promise<boolean> {
	const owner = await loadOfferOwner(ownerId);
	return (
		owner !== null &&
		wishGiftsOpen(owner.settings) &&
		(await seesList(owner, viewerId))
	);
}

/** The items of the copies, or null when one is not the sender's own. */
async function itemsOfCopies(
	senderId: string,
	copies: readonly string[]
): Promise<string[] | null> {
	const rows = await InventoryItemModel.find(
		{
			_id: { $in: [...copies] },
			userId: new mongoose.Types.ObjectId(senderId),
		},
		{ itemId: 1 }
	).lean<{ itemId: ObjectId }[]>();
	return rows.length === new Set(copies).size
		? [...new Set(rows.map((row) => String(row.itemId)))]
		: null;
}

/**
 * Whether `ownerId` takes these copies as a gift without their trade link:
 * each is on their wishlist, which the sender may see, or the sender is a
 * friend and it is missing in their collection book.
 */
export async function takesCopies(
	ownerId: ObjectId,
	senderId: string,
	copies: readonly string[]
): Promise<boolean> {
	const owner = copies.length > 0 ? await loadOfferOwner(ownerId) : null;
	if (!(owner && wishGiftsOpen(owner.settings))) {
		return false;
	}
	const itemIds = await itemsOfCopies(senderId, copies);
	if (!itemIds) {
		return false;
	}
	const wished = (await seesList(owner, senderId))
		? await StoreFavouriteModel.distinct("itemId", {
				itemId: { $in: itemIds },
				userId: ownerId,
			})
		: [];
	const listed = new Set(wished.map(String));
	const others = itemIds.filter((id) => !listed.has(id));
	if (others.length === 0) {
		return true;
	}
	if (!(await areFriends(ownerId, new mongoose.Types.ObjectId(senderId)))) {
		return false;
	}
	const missing = await missingInBook(ownerId, senderId);
	return others.every((id) => missing.has(id));
}
