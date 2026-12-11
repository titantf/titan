// What the market screens' skeletons are measured from while the real
// listings, offers and inventories load. Layout only: Skullet lays each
// screen out unseen from it and draws bars and blocks in its place, so none
// of it is ever shown. Every item is a drawn text item, so a sample loads no
// picture, and every player has no avatar, so none loads either.

import {
	DRAWN_ART,
	many,
	SOME_TIME,
} from "@/components/commerce/commerce-sample";

import type {
	InventoryEntry,
	MarketItem,
	MarketUser,
	OfferSide,
	TradeOffer,
} from "./types";

export function sampleMarketItem(index: number): MarketItem {
	return {
		...DRAWN_ART,
		description: "",
		id: `sample-item-${index}`,
		legacyId: null,
		name: "Item name",
		price: 1000,
		quality: "Unique",
	};
}

export const SAMPLE_MARKET_USER: MarketUser = {
	avatar: "",
	legacyId: null,
	name: "Player name",
	nameColor: "",
	steamId: "76561197960265728",
	userId: "sample-user",
};

/** `count` inventory rows. */
export const sampleInventory = (count: number): InventoryEntry[] =>
	many(count, (index) => ({
		favourite: false,
		inventoryItemId: `sample-entry-${index}`,
		item: sampleMarketItem(index),
	}));

function sampleSide(items: number, credits: number): OfferSide {
	return {
		credits,
		gems: 0,
		items: many(items, (index) => ({
			inventoryItemId: `sample-entry-${index}`,
			item: sampleMarketItem(index),
			serial: null,
		})),
		user: SAMPLE_MARKET_USER,
	};
}

/** A pending offer: three items for some credits, or a gift when `gift`. */
export function sampleOffer(index: number, gift = false): TradeOffer {
	return {
		createdAt: SOME_TIME,
		endedAt: null,
		expiresAt: SOME_TIME,
		id: `sample-offer-${index}`,
		message: "",
		partner: sampleSide(0, gift ? 0 : 1000),
		ref: `sample-${index}`,
		role: "partner",
		sender: sampleSide(3, 0),
		status: "pending",
	};
}
