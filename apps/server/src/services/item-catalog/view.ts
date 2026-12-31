// One item definition as the public item catalog (#1078) shows it: the shop's
// serialized item plus where it comes from (./sources), its season and set.
import {
	CATALOG_SOURCE_IDS,
	catalogSlug,
	SEASONAL_CHEST_SEASONS,
} from "@hype/contracts/item-catalog";
import type {
	CatalogItem,
	CatalogWay,
} from "@hype/contracts/item-catalog-schemas";

import { type StoreItemLean, serializeItem } from "../commerce/items";
import {
	CARD_SERIES,
	inLegacySet,
	SEASONAL_CHESTS,
} from "../inventory/catalog";
import {
	giftBlockReason,
	marketBlockReason,
	moveBlockReason,
} from "../market/tradable";
import { isGemItem, soldInOf } from "./item-ways";
import { sourcesOf, statusOf } from "./ways";

/** A lean StoreItem with the fields the catalog reads. */
export interface CatalogDoc extends StoreItemLean {
	createdAt?: Date | null;
	/** Made by enchanting a copy (#298). */
	enchanted?: boolean | null;
	isGiftable?: boolean | null;
	isMarketable?: boolean | null;
	isTradable?: boolean | null;
	medalKey?: string | null;
	titleKey?: string | null;
	weaponKey?: string | null;
}

/** The StoreItem fields the catalog reads (a projection). */
export const CATALOG_FIELDS = {
	createdAt: 1,
	currency: 1,
	currencyPrice: 1,
	description: 1,
	enchanted: 1,
	featured: 1,
	function: 1,
	image: 1,
	isGiftable: 1,
	isMarketable: 1,
	isTradable: 1,
	legacyId: 1,
	limitSold: 1,
	maxLevel: 1,
	medalKey: 1,
	minLevel: 1,
	name: 1,
	parentId: 1,
	plusOnly: 1,
	price: 1,
	quality: 1,
	retiredAt: 1,
	sale: 1,
	saleEndsAt: 1,
	saleStartsAt: 1,
	shopLimit: 1,
	sold: 1,
	titleKey: 1,
	type: 1,
	weaponKey: 1,
} as const;

/** The event season of an item (its seasonal chest pool), else null. */
export function seasonOf(legacyId: unknown): string | null {
	for (const [fn, set] of Object.entries(SEASONAL_CHESTS)) {
		if (inLegacySet(legacyId, set)) {
			return SEASONAL_CHEST_SEASONS[fn] ?? null;
		}
	}
	return null;
}

/** The trading card series an item belongs to, else undefined. */
export const cardSeriesOf = (legacyId: unknown) =>
	CARD_SERIES.find((series) => inLegacySet(legacyId, series.set));

/** The public catalog view of a definition with its ways (./sources). */
export function toCatalogItem(
	doc: CatalogDoc,
	ways: readonly CatalogWay[]
): CatalogItem {
	const base = serializeItem(doc);
	const season = seasonOf(doc.legacyId);
	const sources = new Set(sourcesOf(ways));
	if (season || doc.type === "Event Coin") {
		sources.add("event");
	}
	return {
		...base,
		currency: isGemItem(doc) ? "gems" : (base.currency ?? "credits"),
		// The rules of the moves themselves, not only the staff switches (#2019).
		giftable: giftBlockReason(doc) === null,
		marketable: marketBlockReason(doc) === null,
		retired: Boolean(doc.retiredAt),
		season,
		set: cardSeriesOf(doc.legacyId)?.title ?? null,
		slug: catalogSlug(base),
		soldIn: soldInOf(doc),
		sources: CATALOG_SOURCE_IDS.filter((id) => sources.has(id)),
		status: statusOf(ways),
		tradable: moveBlockReason(doc, "trade") === null,
	};
}
