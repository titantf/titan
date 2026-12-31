// Inventory business constants ported verbatim from the legacy PHP
// (load_categories.php, loadout.php, use_chest.php, craft_set.php,
// load_collection.php, slot_item.php, load_inventory_item.php).
import { colouredName } from "@hype/contracts/colour-codes";
import type { ItemDef } from "@hype/contracts/inventory";
import { failChanceOf } from "@hype/contracts/item-fail-chance";
import {
	isKeepsakeItem,
	itemLevelRange,
	type KeepsakeFields,
} from "@hype/contracts/item-schema";
import { SHOP_ITEM_TYPES } from "@hype/contracts/item-types";
import { itemImageUrl as resolveItemImage } from "@hype/contracts/items";
import { priceOnSale } from "@hype/contracts/sale-price";
import { cleanItemName } from "@hype/db";
import { FRAGMENT_ROLLS, isDoubleXpFunction } from "@hype/game-contract";

import { itemExplanation } from "./item-mode-lines";
import { withoutFiller } from "./legacy-explanations";

/* ------------------------------- categories ------------------------------- */

/**
 * Item types that can be sold, and that staff can make. The inventory's own
 * filter has more: INVENTORY_ITEM_TYPES (@hype/contracts/inventory-types).
 */
export const ITEM_CATEGORIES: readonly string[] = SHOP_ITEM_TYPES;

/** Inventory sort orders (load_inventory_items.php `order`). */
export const INVENTORY_ORDERS = {
	1: "Alphabetic Order (A-Z)",
	2: "Alphabetic Order (Z-A)",
	3: "Newest First",
	4: "Oldest First",
	5: "Highest Price First",
	6: "Lowest Price First",
	7: "Highest Rarity First",
	8: "Lowest Rarity First",
	9: "Strongest Pets First",
} as const;

/** Inventory click modes (inventory.php quick modes → loader `quickmode`). */
export const INVENTORY_MODES = [
	"inspect", // 0
	"sell", // 1 quick sell
	"favourite", // 2 quick favourite
	"group", // 3 speed favourite (grouped by item)
	"delete", // 4 quick delete
] as const;
export type InventoryMode = (typeof INVENTORY_MODES)[number];

/* -------------------------------- loadout --------------------------------- */

export {
	canRandomizeSlot,
	fitsSlot,
	isEquippableType,
	isPreviewableType,
	itemFitsSlot,
	LOADOUT_PRESETS,
	LOADOUT_SLOT_BY_ID,
	LOADOUT_SLOTS,
	type LoadoutSlotDef,
	presetLetter,
	SHOWN_LOADOUT_SLOTS,
	slotsForItem,
	slotsForType,
	TITLE_SLOT_DEF,
} from "./loadout-slots";

/* -------------------------------- pricing --------------------------------- */

/** CalculatePrice(): price × (1 − sale) when on sale. Cents in, cents out. */
export const effectivePrice = priceOnSale;

/** Shop buy-back rate (sell_item.php). */
export const SELL_RATE = 0.6;
/** Items priced above $5000 cannot be sold back (load_inventory_item.php). */
export const SELL_MAX_PRICE = 500_000;

const NON_SELLABLE_FUNCTION_RE = /gift(?!apult|ing_man)|exppack|cheatcode/i;

/** What decides if the shop buys an item back. */
type SellFields = KeepsakeFields & {
	function?: string | null;
	price?: number | null;
};

/**
 * Whether an item may be sold back to the shop (rules of the inspect modal,
 * enforced server-side). Never a keepsake, whatever its price is (#2019).
 */
export const isSellable = (item: SellFields): boolean => {
	const price = item.price ?? 0;
	return (
		price > 0 &&
		price <= SELL_MAX_PRICE &&
		!isKeepsakeItem(item) &&
		!NON_SELLABLE_FUNCTION_RE.test(item.function ?? "")
	);
};

/**
 * 60% of the current shop price, in cents (sell_item.php). When the copy was
 * bought from the shop, the payout is also capped at 60% of what was paid, so
 * buying during a deep sale and selling after it ends is never profitable.
 */
export const sellPrice = (
	item: SellFields & { sale?: number | null },
	paidPrice?: number | null
): number => {
	if (!isSellable(item)) {
		return 0;
	}
	const current = effectivePrice(item.price ?? 0, item.sale ?? 0);
	const basis =
		typeof paidPrice === "number" && paidPrice >= 0
			? Math.min(current, paidPrice)
			: current;
	return Math.round(basis * SELL_RATE);
};

/* ------------------------------ item actions ------------------------------ */

const FRAGMENT_RE = /fragment/i;
const CHEST_RE = /chest/i;
/** Cheat codes are used in game only (`store.use`), apart from Double XP. */
const CHEAT_CODE_RE = /^Item_CheatCode_/i;

/** Chest detection used by the chest list (load_chests.php, case-insensitive LIKE). */
export const isChestFunction = (fn: string): boolean =>
	CHEST_RE.test(fn) && fn !== "Item_StackOfChests" && !FRAGMENT_RE.test(fn);

export type ItemAction = "open" | "open-fragment" | "use" | "in-game" | null;

/** Primary action of the inspect modal. */
export function primaryAction(item: {
	function: string;
	type: string;
}): ItemAction {
	const fn = item.function;
	// The Golden Key (#1050) and the Double XP code (#264) work here too.
	if (fn === "Item_GoldenKey" || isDoubleXpFunction(fn)) {
		return "use";
	}
	if (CHEAT_CODE_RE.test(fn)) {
		return "in-game";
	}
	// Supply Drop / Supply Chest Fragments open on the site too (#922).
	if (Object.hasOwn(FRAGMENT_ROLLS, fn)) {
		return "open-fragment";
	}
	if (fn.includes("Chest") && !fn.includes("Fragment")) {
		return "open";
	}
	if (item.type === "Miscellaneous" && !fn.includes("Fragment")) {
		return "use";
	}
	if (fn.includes("Fragment") || item.type === "Consumable") {
		return "in-game";
	}
	return null;
}

/* --------------------------------- chests --------------------------------- */

/** use_chest.php: rand(1,100) > 97 → next rarity. */
export const CHEST_UPGRADE_THRESHOLD = 97;

const NEXT_RARITY: Record<string, string> = {
	Common: "Uncommon",
	Epic: "Legendary",
	Legendary: "Legendary",
	Rare: "Epic",
	Uncommon: "Rare",
};
/** GetNextRarity(); qualities above Legendary stay the same. */
export const nextRarity = (quality: string): string =>
	NEXT_RARITY[quality] ?? quality;

/** Inclusive legacy item_id ranges / ids, with exclusions. */
export interface LegacyIdSet {
	exclude?: number[];
	ids?: number[];
	ranges?: [number, number][];
}

/** Seasonal chests drop a random item from fixed legacy id pools (use_chest.php). */
export const SEASONAL_CHESTS: Record<string, LegacyIdSet> = {
	Chest_BreakTheSafe2017: { ranges: [[1853, 2034]] },
	Chest_Halloween2017: { exclude: [2080], ranges: [[2069, 2294]] },
	Chest_Mystery2018: { ranges: [[2841, 3192]] },
	Chest_Summer2017: { ranges: [[1598, 1757]] },
	Chest_Winter2017_Naughty: {
		ids: [2500],
		ranges: [
			[2332, 2375],
			[2306, 2329],
		],
	},
	Chest_Winter2017_Nice: {
		ranges: [
			[2461, 2499],
			[2376, 2499],
			[2454, 2457],
		],
	},
	Chest_Winter2018_Naughty: { ranges: [[3227, 3378]] },
	Chest_Winter2018_Nice: { ranges: [[3478, 3598]] },
	// Gift Stuffed Stocking (#1766, ./stocking.ts): both Nice pools as one.
	// Last, so the event of an item stays the one of its own winter chest.
	Chest_WinterStocking: {
		ranges: [
			[2376, 2499],
			[3478, 3598],
		],
	},
};

/** Mongo filter on `legacyId` for a LegacyIdSet. */
export function legacyIdFilter(set: LegacyIdSet): Record<string, unknown> {
	const or: Record<string, unknown>[] = [];
	for (const [lo, hi] of set.ranges ?? []) {
		or.push({ legacyId: { $gte: lo, $lte: hi } });
	}
	if (set.ids?.length) {
		or.push({ legacyId: { $in: set.ids } });
	}
	const filter: Record<string, unknown> = { $or: or };
	if (set.exclude?.length) {
		return { $and: [filter, { legacyId: { $nin: set.exclude } }] };
	}
	return filter;
}

export const inLegacySet = (id: unknown, set: LegacyIdSet): boolean => {
	if (typeof id !== "number") {
		return false;
	}
	if (set.exclude?.includes(id)) {
		return false;
	}
	return (
		(set.ids?.includes(id) ?? false) ||
		(set.ranges ?? []).some(([lo, hi]) => id >= lo && id <= hi)
	);
};

/**
 * Base exclusion for chest drops: no gift cards, EXP packs, cheat codes,
 * fragments, website looks (sold in the shop only, #933) or Titanium.
 */
export const DROP_EXCLUDED_FUNCTION_RE =
	/gift(?!ing_man)|exppack|cheatcode|fragment|^site_/i;

/* ------------------------------ trading cards ----------------------------- */

export interface CardSeries {
	/**
	 * The cards a set began with, when more were added later: a set crafted
	 * before that used none of the later ones, and still counts (#4057).
	 */
	first?: LegacyIdSet;
	id: number;
	set: LegacyIdSet;
	title: string;
}

/**
 * Trading card sets. Series 1 came from the old site; later sets are defined in
 * ./card-series.ts and added to the catalog by the ensure-card-series job.
 */
export const CARD_SERIES: CardSeries[] = [
	{ id: 1, set: { ranges: [[3201, 3209]] }, title: "Series 1: The Nine" },
	{ id: 2, set: { ranges: [[3801, 3808]] }, title: "Series 2: Titan Maps" },
	{ id: 3, set: { ranges: [[3821, 3827]] }, title: "Series 3: The Legends" },
	{
		first: { ranges: [[3881, 3885]] },
		id: 4,
		set: {
			ranges: [
				[3873, 3900],
				[3955, 3989],
			],
		},
		title: "Series 4: Titan EX",
	},
	{
		id: 5,
		set: { ranges: [[3841, 3855]] },
		title: "Series 5: Return of the Legends",
	},
	{
		id: 6,
		set: { ranges: [[3861, 3872]] },
		title: "Series 6: Machine Attacks",
	},
];

/** How many cards a set has: its supply crate follows from it (card-crate). */
export const cardSetSize = ({ set }: CardSeries): number =>
	(set.ranges ?? []).reduce((sum, [lo, hi]) => sum + hi - lo + 1, 0);

/** Supply-drop exclusive item range (always eligible as crate reward). */
export const SUPPLY_EXCLUSIVE_RANGE: [number, number] = [3379, 3472];

/* -------------------------------- use_item -------------------------------- */

// The Shelf Expander's rules are SHELF_RULES in @hype/contracts/market-limits.
/** Item_Refund credits $15.00. */
export const REFUND_CREDITS = 1500;
/** Item_Mystery grants 5× each of these legacy item ids. */
export const MYSTERY_BUNDLE: [number, number][] = [
	[2330, 5],
	[2331, 5],
];
/** Titan Plus gift extends by 2678400 s (31 days). */
export const PLUS_GIFT_MS = 2_678_400_000;

/* ------------------------------ presentation ------------------------------ */

/** ItemImage(): shared with web/native (see @hype/contracts/items). */
export { itemImageUrl } from "@hype/contracts/items";

/** A real Windows (`\r\n`) or old Mac (`\r`) line break. */
const CR_BREAK = /\r\n?/gu;

/**
 * Description unescape (load_inventory_item.php): '' → ', literal \n →
 * newline, \r dropped. Decoded once here: every line break leaves as one
 * real "\n" (JSON sends it as `\n`, the plugins wrap at it; #1257, #1104).
 * The old "No description." filler becomes an empty text (#2279).
 */
export const cleanDescription = (desc: string | null | undefined): string =>
	cleanItemName(
		withoutFiller(desc ?? "")
			.replace(CR_BREAK, "\n")
			.replaceAll("\\n", "\n")
			.replaceAll("\\r", "")
			.replaceAll("\\'", "'")
			.replaceAll('\\"', '"')
	);

export interface StoreItemLike {
	_id: unknown;
	description?: string | null;
	/** Percent of the uses that fail (contracts/item-fail-chance). */
	failChance?: number | null;
	function?: string | null;
	image?: string | null;
	/** The staff switches; missing means allowed (../market/tradable.ts). */
	isGiftable?: boolean | null;
	isMarketable?: boolean | null;
	isTradable?: boolean | null;
	legacyId?: unknown;
	maxLevel?: number | null;
	minLevel?: number | null;
	name: string;
	parentId?: unknown;
	price?: number | null;
	quality?: string | null;
	/** Out of the shop and the drops (staff-items/lifecycle.ts). */
	retiredAt?: Date | null;
	sale?: number | null;
	/** Set on a title the site hands out (staff-items/title-guard.ts). */
	titleKey?: string | null;
	type?: string | null;
	/** Of a kept weapon or a head (db models/items.ts). */
	weaponKey?: string | null;
}

/** Public item definition (shared contract). */
export type ItemDefView = ItemDef;

/** Public view of a store item definition (names cleaned; render as text). */
export function toItemDefView(item: StoreItemLike): ItemDefView {
	const type = item.type ?? "Miscellaneous";
	const failChance = failChanceOf(item);
	return {
		colouredName: colouredName(item),
		description: cleanDescription(item.description),
		...(failChance > 0 ? { failChance } : {}),
		function: item.function ?? "",
		image: resolveItemImage(item.image),
		itemId: String(item._id),
		legacyId: typeof item.legacyId === "number" ? item.legacyId : null,
		levelRange: itemLevelRange(item),
		limited: type.includes("Limited"),
		name: cleanItemName(item.name),
		parentId: item.parentId ? String(item.parentId) : null,
		price: item.price ?? 0,
		quality: item.quality ?? "Common",
		sale: item.sale ?? 0,
		type,
		typeExplanation: itemExplanation({ ...item, type }),
	};
}

/** Escape a user string for use inside a RegExp. */
export { escapeRegex } from "@hype/db/lib/text";
