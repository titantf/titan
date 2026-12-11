// Store item helpers: catalogue filters, prices and display formatting.
import { plainText } from "@hype/contracts/colour-codes";
import { publicEffectFunction } from "@hype/contracts/item-effect-functions";
import {
	itemLevelRange,
	itemTypeExplanation,
} from "@hype/contracts/item-schema";
import { StoreItemModel } from "@hype/db";
import { PREVIEWABLE_TYPES } from "./constants";
import { CommerceError } from "./errors";
import type { ClientSession, ObjectId } from "./types";

export interface StoreItemLean {
	_id: ObjectId;
	description?: string | null;
	featured?: boolean | null;
	function?: string | null;
	image?: string | null;
	legacyId?: unknown;
	maxLevel?: number | null;
	minLevel?: number | null;
	name: string;
	parentId?: unknown;
	price?: number | null;
	quality?: string | null;
	/** Set when staff retired the item: it is no longer sold. */
	retiredAt?: Date | null;
	sale?: number | null;
	sold?: number | null;
	type?: string | null;
}

const OBJECT_ID = /^[a-f0-9]{24}$/iu;
const LEGACY_ID = /^\d{1,9}$/u;
const ESCAPED_NEWLINE = /\\n/gu;
const ESCAPED_CR = /\\r/gu;
const ESCAPED_SQUOTE = /\\'/gu;
const ESCAPED_DQUOTE = /\\"/gu;

/**
 * Strip `#RRGGBB` colour codes and un-double `''` (legacy display rule):
 * `plainText`, the one parser (@hype/contracts/colour-codes).
 */
export const cleanItemName = (name: string): string => plainText(name).trim();

/** Legacy descriptions store escaped `\n`, `\r`, quotes. Returns plain text. */
export const cleanItemDescription = (desc: string | null | undefined): string =>
	(desc ?? "")
		.replaceAll("''", "'")
		.replace(ESCAPED_NEWLINE, "\n")
		.replace(ESCAPED_CR, "")
		.replace(ESCAPED_SQUOTE, "'")
		.replace(ESCAPED_DQUOTE, '"');

/** CalculatePrice(): sale is a 0..1 fraction. Credits are integer cents. */
export const salePrice = (price: number, sale: number | null | undefined) =>
	sale && sale > 0 ? Math.round(price * (1 - sale)) : price;

/* ------------------------------ item classes ------------------------------ */

const GIFT = /gift/iu;
const EXP_PACK = /exppack/iu;
const PLUS = /plus/iu;
/** Cheat codes (`Item_CheatCode_<key>`, gems; contract CHEAT_CODES). */
const CHEAT_CODE = /^Item_CheatCode_/iu;

const fn = (item: Pick<StoreItemLean, "function">) => item.function ?? "";

/** For sale at all: priced and not retired by staff (StoreItem.retiredAt). */
const forSale = (item: StoreItemLean): boolean =>
	(item.price ?? 0) > 0 && !item.retiredAt;

/** Shop catalogue / cart / buy-now: credits-priced, not a gift, EXP pack or cheat code. */
export const isShopItem = (item: StoreItemLean): boolean =>
	forSale(item) &&
	!GIFT.test(fn(item)) &&
	!EXP_PACK.test(fn(item)) &&
	!CHEAT_CODE.test(fn(item));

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
	$nor: [{ function: GIFT }, { function: EXP_PACK }, { function: CHEAT_CODE }],
	price: { $gt: 0 },
	retiredAt: null,
};
export const giftCardFilter = {
	$and: [{ function: GIFT }, { function: { $not: PLUS } }],
	price: { $gt: 0 },
	quality: { $ne: "Titanium" },
	retiredAt: null,
};
export const plusGiftFilter = {
	function: PLUS,
	price: { $gt: 0 },
	quality: { $ne: "Titanium" },
	retiredAt: null,
};
export const expPackFilter = {
	function: EXP_PACK,
	price: { $gt: 0 },
	retiredAt: null,
};
export const cheatCodeFilter = {
	function: CHEAT_CODE,
	price: { $gt: 0 },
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

/** Public JSON shape of a store item. */
export function serializeItem(item: StoreItemLean) {
	const price = item.price ?? 0;
	const sale = item.sale ?? 0;
	return {
		description: cleanItemDescription(item.description),
		/** A text item's `#RRGGBB|text` (Chat Bubble phrase, title, tag), else null. */
		effect: publicEffectFunction(item),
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
		type: item.type ?? "",
		/** Shared text for the item's type (item-schema), shown once per type. */
		typeExplanation: itemTypeExplanation(item.type),
	};
}
export type SerializedItem = ReturnType<typeof serializeItem>;

/** "<Quality> <name>" as legacy responses printed it. */
export const itemDisplayName = (item: StoreItemLean): string =>
	`${item.quality ?? ""} ${cleanItemName(item.name)}`.trim();
