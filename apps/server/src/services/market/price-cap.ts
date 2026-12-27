// The Marketplace price cap (2× the shop price; a price in gems counts at the
// site's gem rate, ./shop-value.ts). One rule for a listing's
// asking price and a buy order's offered price: both call these functions.
import {
	CHEMISTRY_RULES,
	CHEMISTRY_SET_TYPE,
} from "@hype/contracts/chemistry-rules";
import { isCraftedQuality } from "@hype/contracts/items";
import { LISTING_PRICE_MULTIPLIER } from "@hype/contracts/market-limits";
import { type mongoose, StoreItemModel } from "@hype/db";

import { dollars, MarketError } from "./common";
import {
	creditValueOf,
	SHOP_PRICE_FIELDS,
	type ShopPriced,
	shopPricedFilter,
} from "./shop-value";

/** Check a requested price (cents) against the cap for this catalog price. */
export function validateListingPrice(priceCents: number, shopPrice: number) {
	if (!Number.isSafeInteger(priceCents) || priceCents <= 0) {
		throw new MarketError(400, "INVALID_PRICE", "Price must be above $0.00.");
	}
	if (shopPrice > 0 && priceCents > shopPrice * LISTING_PRICE_MULTIPLIER) {
		throw new MarketError(
			400,
			"PRICE_TOO_HIGH",
			`The price cannot exceed ${dollars(shopPrice * LISTING_PRICE_MULTIPLIER)} (2× the shop price).`
		);
	}
}

const noReferencePrice = (what: string) =>
	new MarketError(
		400,
		"NO_REFERENCE_PRICE",
		`This ${what} item has no shop price to cap its listing price.`
	);

/**
 * Price the 2× listing cap is based on. Rarity variants (Titanium staff
 * grants, Chemistry Set crafts) are created with price 0, which would leave
 * them uncapped and mint sellable value: they are capped by their base
 * item's shop price (`parentId`; unlinked legacy Titanium by name), and are
 * not listable when the base has no price. Unopened Chemistry Sets use the
 * rule table's reference price for their rarity.
 */
export async function referencePrice(
	def: ShopPriced & {
		name: string;
		parentId?: unknown;
		quality?: string | null;
		type?: string | null;
	},
	session: mongoose.ClientSession
): Promise<number> {
	const own = creditValueOf(def);
	if (own > 0) {
		return own;
	}
	if (def.type === CHEMISTRY_SET_TYPE) {
		const ref = isCraftedQuality(def.quality)
			? CHEMISTRY_RULES.marketReferenceCents[def.quality]
			: 0;
		if (!ref) {
			throw noReferencePrice("Chemistry Set");
		}
		return ref;
	}
	if (def.parentId) {
		const base = await StoreItemModel.findById(
			def.parentId,
			SHOP_PRICE_FIELDS,
			{ session }
		).lean();
		const value = base ? creditValueOf(base) : 0;
		if (value <= 0) {
			throw noReferencePrice(def.quality ?? "variant");
		}
		return value;
	}
	if (def.quality !== "Titanium") {
		return own;
	}
	const bases = await StoreItemModel.find(
		{ ...shopPricedFilter, name: def.name, quality: { $ne: "Titanium" } },
		SHOP_PRICE_FIELDS,
		{ session }
	).lean();
	if (bases.length === 0) {
		throw noReferencePrice("Titanium");
	}
	return Math.min(...bases.map(creditValueOf));
}
