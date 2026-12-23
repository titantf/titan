// Featured items (#1430): the items of a player's Featured Items card. Only
// the choice is stored (Profile.settings.featuredItems); what the player has
// is read each time, so an item that was sold is gone from the card at once.
// Which items count and the automatic set: @hype/contracts/featured-items.
import { BOUNTY_HEAD_ITEM_TYPE } from "@hype/contracts/bounty-head-item";
import {
	FEATURED_ITEM_QUALITIES,
	FEATURED_ITEM_TYPES,
	FEATURED_ITEMS_MAX,
	type FeaturedItem,
	type FeaturedItemsSettings,
	featuredItemsShown,
	pickedItems,
	rarestFirst,
} from "@hype/contracts/featured-items";
import { MEDAL_ITEM_TYPE } from "@hype/contracts/medal-items";
import {
	InventoryItemModel,
	type mongoose,
	ProfileModel,
	StoreItemModel,
} from "@hype/db";

import { HttpError } from "../../lib/errors";
import { itemImageUrl } from "../inventory/catalog";
import { socialNotFound } from "./errors";

type ObjectIdT = mongoose.Types.ObjectId;

export const toFeaturedItem = (i: {
	_id: ObjectIdT;
	image?: string;
	name: string;
	quality?: string;
	type?: string;
}): FeaturedItem => ({
	id: String(i._id),
	image: itemImageUrl(i.image),
	name: i.name,
	quality: i.quality ?? "",
	type: i.type ?? "",
});

/**
 * The items the player has that can be featured. The definitions are a small,
 * indexed set ({quality}, {type, name}), so only the owner's rows of those
 * items are read, never the whole backpack.
 */
async function ownedFeatured(userId: ObjectIdT): Promise<FeaturedItem[]> {
	const featured = await StoreItemModel.find({
		$or: [
			{ quality: { $in: [...FEATURED_ITEM_QUALITIES] } },
			{ type: { $in: [...FEATURED_ITEM_TYPES] } },
		],
		// A profile has its own medal shelves (#1478) and trophy shelf (#52).
		type: { $nin: [BOUNTY_HEAD_ITEM_TYPE, MEDAL_ITEM_TYPE] },
	})
		.select("name image quality type")
		.lean();
	if (featured.length === 0) {
		return [];
	}
	const owned = new Set(
		(
			await InventoryItemModel.distinct("itemId", {
				itemId: { $in: featured.map((i) => i._id) },
				// Emptied stacks are deleted in the same transaction; legacy rows
				// may still carry 0.
				quantity: { $gt: 0 },
				userId,
			})
		).map(String)
	);
	return featured.filter((i) => owned.has(String(i._id))).map(toFeaturedItem);
}

/** What a profile's Featured Items card shows. */
export async function featuredItems(
	userId: ObjectIdT,
	saved: readonly string[] | null | undefined
): Promise<FeaturedItem[]> {
	return featuredItemsShown(await ownedFeatured(userId), saved);
}

interface FeaturedProfile {
	settings?: { featuredItems?: string[] | null } | null;
	userId: ObjectIdT;
}

async function loadOwner(userId: string): Promise<FeaturedProfile> {
	const profile = await ProfileModel.findOne({ userId })
		.select({ "settings.featuredItems": 1, userId: 1 })
		.lean<FeaturedProfile>();
	if (!profile) {
		throw socialNotFound("This profile does not exist.");
	}
	return profile;
}

const settingsOf = (
	owned: readonly FeaturedItem[],
	saved: readonly string[] | null | undefined
): FeaturedItemsSettings => ({
	choices: rarestFirst(owned),
	items: pickedItems(owned, saved).map(({ id }) => id),
	shown: featuredItemsShown(owned, saved),
});

/** The owner's picker: their choice and everything they can pick. */
export async function featuredItemsSettings(
	userId: string
): Promise<FeaturedItemsSettings> {
	const profile = await loadOwner(userId);
	return settingsOf(
		await ownedFeatured(profile.userId),
		profile.settings?.featuredItems
	);
}

/**
 * Saves the owner's choice; none is the automatic set. Throws 400
 * VALIDATION_ERROR for too many, a repeat, or an item the player does not
 * have or that can't be featured (`details.items`), and saves nothing.
 */
export async function saveFeaturedItems(
	userId: string,
	items: readonly string[]
): Promise<FeaturedItemsSettings> {
	const profile = await loadOwner(userId);
	if (items.length > FEATURED_ITEMS_MAX) {
		throw new HttpError(
			400,
			"VALIDATION_ERROR",
			`Pick at most ${FEATURED_ITEMS_MAX} items.`
		);
	}
	if (new Set(items).size !== items.length) {
		throw new HttpError(400, "VALIDATION_ERROR", "Pick each item once.");
	}
	const owned = await ownedFeatured(profile.userId);
	const known = new Set(owned.map(({ id }) => id));
	const wrong = items.filter((id) => !known.has(id));
	if (wrong.length > 0) {
		throw new HttpError(
			400,
			"VALIDATION_ERROR",
			"You can only feature an item you have.",
			{ items: wrong }
		);
	}
	await ProfileModel.updateOne(
		{ userId: profile.userId },
		items.length > 0
			? { $set: { "settings.featuredItems": items } }
			: { $unset: { "settings.featuredItems": 1 } }
	);
	return settingsOf(owned, items);
}
