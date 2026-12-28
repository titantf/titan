// Store item helpers: catalogue filters, prices and display formatting.
import { colouredName, plainText } from "@hype/contracts/colour-codes";
import type { SaleRules } from "@hype/contracts/commerce";
import { failChanceOf } from "@hype/contracts/item-fail-chance";
import { itemLevelRange } from "@hype/contracts/item-schema";
import { MOMENT_QUALITIES, STAFF_QUALITIES } from "@hype/contracts/items";
import { tagColourCode } from "@hype/contracts/name-tags";
import { titleColourCode } from "@hype/contracts/player-titles";
import { publicEffectFunction } from "@hype/contracts/public-item-function";
import { priceOnSale } from "@hype/contracts/sale-price";
import {
	OTHER_SHOP_CURRENCIES,
	type OtherShopCurrency,
	type ShopCurrency,
} from "@hype/contracts/shop-currency";
import { TF2_WARDROBE_FUNCTION } from "@hype/contracts/site-items";
import { StoreItemModel } from "@hype/db";
import { itemExplanation } from "../inventory/item-mode-lines";
import { withoutFiller } from "../inventory/legacy-explanations";
import { PREVIEWABLE_TYPES } from "./constants";
import { CommerceError } from "./errors";
import { givesRandomItem, RANDOM_ITEM_FUNCTION } from "./random-items";
import type { ClientSession, ObjectId } from "./types";
import { LOOKALIKE_FUNCTION } from "./unsold-looks";

export interface StoreItemLean {
	_id: ObjectId;
	/** What the shop charges for it (#233); in credits when unset. */
	currency?: string | null;
	/** Its price in gems, while `price` is 0. */
	currencyPrice?: number | null;
	description?: string | null;
	/** Percent of the uses that fail (contracts/item-fail-chance). */
	failChance?: number | null;
	featured?: boolean | null;
	function?: string | null;
	image?: string | null;
	legacyId?: unknown;
	/** Copies sold under `shopLimit`. */
	limitSold?: number | null;
	maxLevel?: number | null;
	minLevel?: number | null;
	name: string;
	parentId?: unknown;
	/** Only players with Titan+ can buy it (./sale-rules). */
	plusOnly?: boolean | null;
	price?: number | null;
	quality?: string | null;
	/** Set when staff retired the item: it is no longer sold. */
	retiredAt?: Date | null;
	sale?: number | null;
	/** Epoch ms after which nobody can buy it; 0: no end (./sale-window). */
	saleEndsAt?: number | null;
	/** Epoch ms before which nobody can buy it; 0: at once. */
	saleStartsAt?: number | null;
	/** Most copies the shop sells; 0: no limit. */
	shopLimit?: number | null;
	sold?: number | null;
	type?: string | null;
}

const OBJECT_ID = /^[a-f0-9]{24}$/iu;
const LEGACY_ID = /^\d{1,9}$/u;
const ESCAPED_NEWLINE = /\\n/gu;
const ESCAPED_CR = /\\r/gu;
const ESCAPED_SQUOTE = /\\'/gu;
const ESCAPED_DQUOTE = /\\"/gu;
/** A real Windows (`\r\n`) or old Mac (`\r`) line break. */
const CR_BREAK = /\r\n?/gu;

/**
 * Strip `#RRGGBB` colour codes and un-double `''` (legacy display rule):
 * `plainText`, the one parser (@hype/contracts/colour-codes).
 */
export const cleanItemName = (name: string): string => plainText(name).trim();

/**
 * Legacy descriptions store escaped `\n`, `\r`, quotes. Returns plain text
 * whose every line break is one real `\n` (#1257): a pasted `\r\n` would
 * otherwise reach the game files and Discord with a stray carriage return.
 * The old "No description." filler becomes an empty text (#2279).
 */
export const cleanItemDescription = (desc: string | null | undefined): string =>
	withoutFiller(desc ?? "")
		.replace(CR_BREAK, "\n")
		.replaceAll("''", "'")
		.replace(ESCAPED_NEWLINE, "\n")
		.replace(ESCAPED_CR, "")
		.replace(ESCAPED_SQUOTE, "'")
		.replace(ESCAPED_DQUOTE, '"');

/** CalculatePrice(): sale is a 0..1 fraction. Credits are integer cents. */
export const salePrice = (price: number, sale: number | null | undefined) =>
	priceOnSale(price, sale ?? 0);

/* ------------------------------ item classes ------------------------------ */

/**
 * Gift cards and passes. The Giftapult (#276) is a consumable, not money, and
 * `gifting_man` is a mini hat (contracts/mini-hat-names).
 */
const GIFT = /gift(?!apult|ing_man)/iu;
const EXP_PACK = /exppack/iu;
const PLUS = /plus/iu;
/** Gift cards, Titan+ passes and EXP packs: credits, Titan+ time and XP. */
export const VALUE_FUNCTION = /gift(?!apult|ing_man)|exppack|plus/iu;
/** Items that stand in for money, never a deal (StoreItem.function). */
export const NO_DEAL_FUNCTION =
	/gift(?!apult|ing_man)|exppack|plus|refund|cheatcode/iu;
/** Cheat codes (`Item_CheatCode_<key>`, gems; contract CHEAT_CODES). */
const CHEAT_CODE = /^Item_CheatCode_/iu;

/** TF2's own effects and poses (#1888) are sold in the Loadout's
 * picker: as shop tiles they would bury everything else. */
const TF2_LOOK = TF2_WARDROBE_FUNCTION;

const fn = (item: Pick<StoreItemLean, "function">) => item.function ?? "";

type SaleFacts = Omit<StoreItemLean, "_id">;

/**
 * For sale at all: priced, not retired by staff (StoreItem.retiredAt) and not
 * Iconic, which no shop sells whatever price it has (#299).
 */
const forSale = (item: SaleFacts): boolean =>
	(item.price ?? 0) > 0 &&
	!item.retiredAt &&
	!(MOMENT_QUALITIES as readonly string[]).includes(item.quality ?? "");

/**
 * Shop catalogue / cart / buy-now: credits-priced, not a gift, EXP pack, cheat
 * code, TF2 look or lookalike pose, and nothing that gives a random item (./random-items, #1770).
 */
export const isShopItem = (item: SaleFacts): boolean =>
	forSale(item) &&
	!GIFT.test(fn(item)) &&
	!EXP_PACK.test(fn(item)) &&
	!CHEAT_CODE.test(fn(item)) &&
	!TF2_LOOK.test(fn(item)) &&
	!LOOKALIKE_FUNCTION.test(fn(item)) &&
	!givesRandomItem(item);

/** The other currency an item is priced in (#233), or null: credits. */
export const otherCurrencyOf = (
	item: Pick<StoreItemLean, "currency" | "currencyPrice">
): OtherShopCurrency | null =>
	(item.currencyPrice ?? 0) > 0
		? (OTHER_SHOP_CURRENCIES.find((one) => one === item.currency) ?? null)
		: null;

/** A shop item by the same rules, sold for credits or gems. */
export const isSoldInShop = (item: SaleFacts): boolean =>
	isShopItem(
		otherCurrencyOf(item) ? { ...item, price: item.currencyPrice } : item
	);

/** What one copy costs. A sale only ever takes something off credits. */
export function shopPriceOf(item: StoreItemLean): {
	currency: ShopCurrency;
	price: number;
} {
	const currency = otherCurrencyOf(item);
	return currency
		? { currency, price: item.currencyPrice ?? 0 }
		: { currency: "credits", price: salePrice(item.price ?? 0, item.sale) };
}

/** Gift card (credits, sale ignored): Gift and not plus, not Titanium. */
export const isGiftCard = (item: StoreItemLean): boolean =>
	forSale(item) &&
	GIFT.test(fn(item)) &&
	!PLUS.test(fn(item)) &&
	item.quality !== "Titanium";

/** Titan+ gift pass (gems). */
export const isPlusGift = (item: StoreItemLean): boolean =>
	forSale(item) && PLUS.test(fn(item)) && item.quality !== "Titanium";

/** EXP pack (gems). */
export const isExpPack = (item: StoreItemLean): boolean =>
	forSale(item) && EXP_PACK.test(fn(item));

/** Cheat code (gems): a Miscellaneous `Item_CheatCode_<key>` item. */
export const isCheatCode = (item: StoreItemLean): boolean =>
	forSale(item) && CHEAT_CODE.test(fn(item)) && item.type === "Miscellaneous";

/** Mongo filters equivalent to the predicates above (`retiredAt: null` also matches a missing field). */
export const shopCatalogFilter = {
	$nor: [
		{ function: GIFT },
		{ function: EXP_PACK },
		{ function: CHEAT_CODE },
		{ function: TF2_LOOK },
		{ function: LOOKALIKE_FUNCTION },
		{ function: RANDOM_ITEM_FUNCTION },
		// In here, not as `quality`: lists that filter by rarity set that key.
		{ quality: { $in: [...MOMENT_QUALITIES] } },
	],
	price: { $gt: 0 },
	retiredAt: null,
};
/** The Mongo filter of `isSoldInShop`. Under $and: lists bring an $or. */
export const soldInShopFilter = {
	$and: [
		{
			$or: [
				{ price: shopCatalogFilter.price },
				{
					currency: { $in: [...OTHER_SHOP_CURRENCIES] },
					currencyPrice: { $gt: 0 },
				},
			],
		},
	],
	$nor: shopCatalogFilter.$nor,
	retiredAt: null,
};
export const giftCardFilter = {
	$and: [{ function: GIFT }, { function: { $not: PLUS } }],
	price: { $gt: 0 },
	quality: { $nin: [...STAFF_QUALITIES, ...MOMENT_QUALITIES] },
	retiredAt: null,
};
export const plusGiftFilter = {
	function: PLUS,
	price: { $gt: 0 },
	quality: { $nin: [...STAFF_QUALITIES, ...MOMENT_QUALITIES] },
	retiredAt: null,
};
export const expPackFilter = {
	function: EXP_PACK,
	price: { $gt: 0 },
	quality: { $nin: [...MOMENT_QUALITIES] },
	retiredAt: null,
};
export const cheatCodeFilter = {
	function: CHEAT_CODE,
	price: { $gt: 0 },
	quality: { $nin: [...MOMENT_QUALITIES] },
	retiredAt: null,
	type: "Miscellaneous",
};

/* -------------------------------- lookups --------------------------------- */

/** Accepts an ObjectId string or a legacy numeric item id. */
export function itemRefFilter(ref: string): Record<string, unknown> {
	if (OBJECT_ID.test(ref)) {
		return { _id: ref };
	}
	if (LEGACY_ID.test(ref)) {
		return { legacyId: Number(ref) };
	}
	throw new CommerceError(404, "ITEM_NOT_FOUND", "Item not found");
}

export async function getStoreItem(
	ref: string,
	session?: ClientSession | null
): Promise<StoreItemLean> {
	const item = await StoreItemModel.findOne(itemRefFilter(ref), null, {
		session,
	}).lean<StoreItemLean>();
	if (!item) {
		throw new CommerceError(404, "ITEM_NOT_FOUND", "Item not found");
	}
	return item;
}

/** Who can buy an item and for how long (#1811), or null without a rule. */
export function saleRulesOf(
	item: Pick<
		StoreItemLean,
		"limitSold" | "plusOnly" | "saleEndsAt" | "saleStartsAt" | "shopLimit"
	>
): SaleRules | null {
	const plusOnly = Boolean(item.plusOnly);
	const endsAt = item.saleEndsAt ?? 0;
	const startsAt = item.saleStartsAt ?? 0;
	const limit = item.shopLimit ?? 0;
	if (!(plusOnly || endsAt > 0 || startsAt > 0 || limit > 0)) {
		return null;
	}
	return {
		endsAt: endsAt > 0 ? new Date(endsAt).toISOString() : null,
		left: limit > 0 ? Math.max(0, limit - (item.limitSold ?? 0)) : null,
		limit: limit > 0 ? limit : null,
		plusOnly,
		startsAt: startsAt > 0 ? new Date(startsAt).toISOString() : null,
	};
}

/** Public JSON shape of a store item. */
export function serializeItem(item: StoreItemLean) {
	const other = otherCurrencyOf(item);
	const price = (other ? item.currencyPrice : item.price) ?? 0;
	const sale = other ? 0 : (item.sale ?? 0);
	const saleRules = saleRulesOf(item);
	const failChance = failChanceOf(item);
	return {
		colouredName: colouredName(item),
		...(other ? { currency: other } : {}),
		description: cleanItemDescription(item.description),
		/** A text item's `#RRGGBB|text` (Chat Bubble phrase, title, tag), a title's or name tag's own "RRGGBB" (#517), else null. */
		effect:
			publicEffectFunction(item) ??
			titleColourCode(item) ??
			tagColourCode(item),
		...(failChance > 0 ? { failChance } : {}),
		featured: Boolean(item.featured),
		id: String(item._id),
		image: item.image ?? "",
		legacyId: typeof item.legacyId === "number" ? item.legacyId : null,
		/** Level range a bought copy rolls in (null: no level). */
		levelRange: itemLevelRange(item),
		name: cleanItemName(item.name),
		/** Base item id of a rarity variant, else null. */
		parentId: item.parentId ? String(item.parentId) : null,
		previewable:
			(item.type ?? "").includes("Name Tag") ||
			PREVIEWABLE_TYPES.has(item.type ?? ""),
		price,
		quality: item.quality ?? "Common",
		sale,
		salePrice: salePrice(price, sale),
		...(saleRules ? { saleRules } : {}),
		type: item.type ?? "",
		/** Shared text for the item's type, with its MvM and Slender rules (item-mode-lines). */
		typeExplanation: itemExplanation(item),
	};
}
export type SerializedItem = ReturnType<typeof serializeItem>;

/** "<Quality> <name>" as legacy responses printed it. */
export const itemDisplayName = (item: StoreItemLean): string =>
	`${item.quality ?? ""} ${cleanItemName(item.name)}`.trim();
