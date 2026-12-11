// Inventory business constants ported verbatim from the legacy PHP
// (load_categories.php, loadout.php, use_chest.php, craft_set.php,
// load_collection.php, slot_item.php, load_inventory_item.php).
import type { ItemDef } from "@hype/contracts/inventory";
import {
	itemLevelRange,
	itemTypeExplanation,
} from "@hype/contracts/item-schema";
import { itemImageUrl as resolveItemImage } from "@hype/contracts/items";
import { cleanItemName } from "@hype/db";

/* ------------------------------- categories ------------------------------- */

/** store_items.item_type values offered as inventory filters (load_categories.php). */
export const ITEM_CATEGORIES = [
	"Miscellaneous",
	"Passive",
	"Consumable",
	"Battle Call",
	"Death Cry",
	"Medic Cry",
	"Name Tag",
	"Limited Name Tag",
	"Signature Name Tag",
	"Chat Dye",
	"Name Dye",
	"Ubercharge Reaction",
	"Taunt Reaction",
	"Charge Reaction",
	"Emote",
	"REM",
	"Trail",
	"Dispenser Theme",
	"Weapon",
	"Trading Card",
	"Chest",
	"Battle Pass",
	"Badge",
	"Event Coin",
	"Trash",
	"Prefix Divider",
	"Hud Title",
	"Join Message",
	"Join Team Message",
	"Leave Message",
	"Death Card",
	"Spectator Tag",
	"Dead Tag",
	"Chat Bubble",
] as const;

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
	fitsSlot,
	isEquippableType,
	isPreviewableType,
	LOADOUT_PRESETS,
	LOADOUT_SLOT_BY_ID,
	LOADOUT_SLOTS,
	type LoadoutSlotDef,
	presetLetter,
	slotsForType,
} from "./loadout-slots";

/* -------------------------------- pricing --------------------------------- */

/** CalculatePrice(): price × (1 − sale) when on sale. Cents in, cents out. */
export const effectivePrice = (price: number, sale: number): number =>
	sale > 0 ? Math.round(price * (1 - sale)) : price;

/** Shop buy-back rate (sell_item.php). */
export const SELL_RATE = 0.6;
/** Items priced above $5000 cannot be sold back (load_inventory_item.php). */
export const SELL_MAX_PRICE = 500_000;

const NON_SELLABLE_FUNCTION_RE = /gift|exppack|cheatcode/iu;

/** Whether an item may be sold back to the shop (rules of the inspect modal, enforced server-side). */
export const isSellable = (item: {
	function?: string | null;
	price?: number | null;
}): boolean => {
	const price = item.price ?? 0;
	return (
		price > 0 &&
		price <= SELL_MAX_PRICE &&
		!NON_SELLABLE_FUNCTION_RE.test(item.function ?? "")
	);
};

/**
 * 60% of the current shop price, in cents (sell_item.php). When the copy was
 * bought from the shop, the payout is also capped at 60% of what was paid, so
 * buying during a deep sale and selling after it ends is never profitable.
 */
export const sellPrice = (
	item: {
		function?: string | null;
		price?: number | null;
		sale?: number | null;
	},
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

const FRAGMENT_RE = /fragment/iu;
const CHEST_RE = /chest/iu;
/** Cheat codes are used in game only (`store.use`); the website refuses them. */
const CHEAT_CODE_RE = /^Item_CheatCode_/iu;

/** Chest detection used by the chest list (load_chests.php, case-insensitive LIKE). */
export const isChestFunction = (fn: string): boolean =>
	CHEST_RE.test(fn) && fn !== "Item_StackOfChests" && !FRAGMENT_RE.test(fn);

export type ItemAction = "open" | "use" | "in-game" | null;

/** Primary action of the inspect modal. */
export function primaryAction(item: {
	function: string;
	type: string;
}): ItemAction {
	const fn = item.function;
	if (CHEAT_CODE_RE.test(fn)) {
		return "in-game";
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

/** Base exclusion for chest drops: no gift cards, EXP packs, cheat codes, fragments or Titanium. */
export const DROP_EXCLUDED_FUNCTION_RE = /gift|exppack|cheatcode|fragment/iu;

/* ------------------------------ trading cards ----------------------------- */

export interface CardSeries {
	id: number;
	set: LegacyIdSet;
	title: string;
}

/** Only series 1 exists (craft_set.php accepts id 1 only). */
export const CARD_SERIES: CardSeries[] = [
	{ id: 1, set: { ranges: [[3201, 3209]] }, title: "Series 1: The Nine" },
];

/** Supply crate reward rolls for a crafted set (craft_set.php). [rarity, minQty, maxQty] × 10. */
export const SUPPLY_CRATE_ROLLS: [string, number, number][] = [
	["Uncommon", 1, 6],
	["Uncommon", 1, 6],
	["Uncommon", 1, 6],
	["Rare", 1, 4],
	["Rare", 1, 4],
	["Rare", 1, 4],
	["Epic", 1, 2],
	["Epic", 1, 2],
	["Epic", 1, 2],
	["Legendary", 1, 1],
];

/** Supply-drop exclusive item range (always eligible as crate reward). */
export const SUPPLY_EXCLUSIVE_RANGE: [number, number] = [3379, 3472];

/* -------------------------------- use_item -------------------------------- */

export const BACKPACK_MAX_SLOTS = 30_000;
export const BACKPACK_EXPANDER_SLOTS: Record<string, number> = {
	Epic: 100,
	Legendary: 200,
};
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

/** Description unescape (load_inventory_item.php): '' → ', literal \n → newline, \r dropped. */
export const cleanDescription = (desc: string | null | undefined): string =>
	cleanItemName(
		(desc ?? "")
			.replaceAll("\\n", "\n")
			.replaceAll("\\r", "")
			.replaceAll("\\'", "'")
			.replaceAll('\\"', '"')
	);

export interface StoreItemLike {
	_id: unknown;
	description?: string | null;
	function?: string | null;
	image?: string | null;
	legacyId?: unknown;
	maxLevel?: number | null;
	minLevel?: number | null;
	name: string;
	parentId?: unknown;
	price?: number | null;
	quality?: string | null;
	sale?: number | null;
	type?: string | null;
}

/** Public item definition (shared contract). */
export type ItemDefView = ItemDef;

/** Public view of a store item definition (names cleaned; render as text). */
export function toItemDefView(item: StoreItemLike): ItemDefView {
	const type = item.type ?? "Miscellaneous";
	return {
		description: cleanDescription(item.description),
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
		typeExplanation: itemTypeExplanation(type),
	};
}

/** Escape a user string for use inside a RegExp. */
export { escapeRegex } from "@hype/db/lib/text";
