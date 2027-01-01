/**
 * The share cards of one item in the Item Catalog and on the Market (#435):
 * its picture on its quality colour, its price now and how many players have
 * for sale. Null when there is no such item.
 */
import { plainText } from "@hype/contracts/colour-codes";
import { catalogSlugRef } from "@hype/contracts/item-catalog";
import type {
	CatalogDetail,
	CatalogRow,
} from "@hype/contracts/item-catalog-schemas";
import { itemTypeName } from "@hype/contracts/item-type-names";
import {
	normalizeQuality,
	qualifiedName,
	qualityColor,
} from "@hype/contracts/items";
import type { MarketItem, MarketItemPage } from "@hype/contracts/market";

import { brandCardStill } from "@/components/items/brand-cards/spec";
import { formatCredits } from "@/lib/format";
import { itemDescriptionLine } from "@/lib/item-description";

import type { DetailCardModel } from "./detail-card";
import { cardRead } from "./read";
import { siteLookStill } from "./site-look-still";
import { clampText, countOf, formatCount } from "./text";
import { CARD_CACHE } from "./theme";

/** What `/market/<item>` accepts: an item id or its legacy number. */
const MARKET_REF = /^(?:[a-f0-9]{24}|\d{1,9})$/i;
/** Figures at the bottom of a card. */
const FACTS_MAX = 3;
const ALT_NAME = 90;
/** Behind a look that is made of light, which a bright quality would swallow. */
const GLOW_GROUND = "#26323d";

type Fact = NonNullable<DetailCardModel["facts"]>[number];

/** A figure of the card; nothing when it is not known. */
const fact = (label: string, value: string | null): Fact[] =>
	value === null ? [] : [{ label, value }];

const creditsOf = (cents: number | null | undefined): string | null =>
	cents ? formatCredits(cents) : null;

const countAbove0 = (n: number): string | null =>
	n > 0 ? formatCount(n) : null;

/**
 * What the item costs in the shop now, as its page says it (`inShop` and
 * `CatalogPrice` in components/item-catalog); null when no shop sells it.
 */
function shopPrice(item: CatalogRow): string | null {
	if (item.price <= 0 || !item.soldIn) {
		return null;
	}
	const onSale = item.sale > 0 && item.salePrice < item.price;
	const price = onSale ? item.salePrice : item.price;
	return item.currency === "gems"
		? countOf(price, "gem")
		: formatCredits(price);
}

/** The item on its quality colour; a scene (a profile theme) fills the panel. */
function itemArt(item: CatalogRow | MarketItem): DetailCardModel["art"] {
	const look = siteLookStill(item.image);
	if (look?.fills) {
		return { kind: "cover", src: look.src };
	}
	return {
		color: look?.glows ? GLOW_GROUND : qualityColor(item.quality),
		kind: "item",
		src: brandCardStill(item.image, item.name) ?? item.image,
	};
}

/** What both cards say about the item itself: name, quality, type, picture. */
function itemParts(item: CatalogRow | MarketItem) {
	const name = plainText(item.name);
	const quality = normalizeQuality(item.quality) ?? item.quality;
	const what = [quality, itemTypeName(item.type)].filter(Boolean).join(" ");
	const about = itemDescriptionLine(item.description);
	return {
		art: itemArt(item),
		label: qualifiedName(quality, clampText(name, ALT_NAME)),
		text: about ? `${what}. ${about}` : what,
		title: name,
	};
}

/** "12 for sale from $4.00", or null when nobody sells one. */
function saleText({ market }: CatalogRow): string | null {
	const from = creditsOf(market.lowest);
	if (market.listed <= 0) {
		return null;
	}
	return `${formatCount(market.listed)} for sale${from ? ` from ${from}` : ""}`;
}

const altOf = (start: string, facts: (string | null)[]): string => {
	const known = facts.filter(Boolean).join(", ");
	return known ? `${start}: ${known}` : start;
};

/** `/items/<slug>`: the price is the shop's, else the lowest on the Market. */
export function catalogItemCard({
	circulation,
	item,
}: CatalogDetail): DetailCardModel {
	const { label, ...parts } = itemParts(item);
	const shop = shopPrice(item);
	const lowest = creditsOf(item.market.lowest);
	return {
		...parts,
		alt: altOf(`${label} in the titan.tf item catalog`, [
			shop && `${shop} in the shop`,
			saleText(item),
		]),
		facts: [
			...fact("Price now", shop ?? lowest),
			...fact("For sale", countAbove0(item.market.listed)),
			...fact("Lowest listing", shop && lowest),
			...fact("In circulation", countAbove0(circulation.copies)),
		].slice(0, FACTS_MAX),
		kind: "Item",
	};
}

/**
 * `/market/<item>`: the lowest price players ask, how many are for sale and
 * the price in the shop. `detail` is null when the catalog leaves the item
 * out or did not answer: its figures are left out then.
 */
export function marketItemCard(
	item: MarketItem,
	detail: CatalogDetail | null
): DetailCardModel {
	const { label, ...parts } = itemParts(item);
	const start = `${label} on the titan.tf Market`;
	if (!detail) {
		return { ...parts, alt: start, kind: "Market" };
	}
	const { item: row, sales } = detail;
	const shop = shopPrice(row);
	return {
		...parts,
		alt: altOf(start, [saleText(row), shop && `${shop} in the shop`]),
		facts: [
			...fact("Lowest price", creditsOf(row.market.lowest)),
			...fact("For sale", countAbove0(row.market.listed)),
			...fact("Shop price", shop),
			...fact("Last sold for", creditsOf(sales.market?.lastPrice)),
		].slice(0, FACTS_MAX),
		kind: "Market",
	};
}

const readDetail = (ref: string) =>
	cardRead<CatalogDetail>(`/api/items/catalog/${ref}`, CARD_CACHE.catalogue);

/** `/items/<slug>`: the id or legacy number the slug starts with. */
export async function loadCatalogItem(
	slug: string | undefined
): Promise<DetailCardModel | null> {
	const ref = catalogSlugRef(slug ?? "");
	const detail = ref ? await readDetail(ref) : null;
	return detail ? catalogItemCard(detail) : null;
}

/** `/market/<item>`. */
export async function loadMarketItem(
	ref: string | undefined
): Promise<DetailCardModel | null> {
	if (!(ref && MARKET_REF.test(ref))) {
		return null;
	}
	const [page, detail] = await Promise.all([
		cardRead<MarketItemPage>(`/api/market/items/${ref}`, CARD_CACHE.catalogue),
		readDetail(ref),
	]);
	return page ? marketItemCard(page.item, detail) : null;
}
