// Staff Item Editor: THE field registry. Every editable field of a store item
// is declared once here: its label, group, who may change it, whether a
// change needs a reason, and its limits. The server builds its request
// schema, its permission check and its audit lines from this list
// (routes/inventory/staff-items-schemas.ts, services/inventory/staff-items),
// and the web builds the editor groups, the locks and the review step from it.
//
// To add a field: add it to the model, add one entry here and one key to
// `StaffItemValues`, then give it an input in the editor group it belongs to.
// Nothing else lists fields.
//
// ROOM LEFT for the item model branch (eng/item-schema): `parentId` (the
// base item of a rarity variant) belongs in the "identity" group, root only;
// the random level range reuses `minLevel` and `maxLevel` in the "slot" group
// (their rule lives in services/inventory/staff-items/rules.ts,
// assertSlotAndLevels). The shared explanation per item type is NOT a field:
// the editor shows it read-only (components/admin/items/type-explanation.tsx).
//
// The kind registry (what an item does and how its `function` string is
// written and read) is ./staff-item-kinds, re-exported below so this module is
// the one entry point for both. Pure data and functions, no zod.

import { FAIL_CHANCE_MAX } from "./item-fail-chance";
import { priceOnSale } from "./sale-price";
import { SHOP_CURRENCY_PRICE_MAX } from "./shop-currency";

export * from "./staff-item-kinds";

export type StaffItemFieldGroup =
	| "identity"
	| "looks"
	| "function"
	| "slot"
	| "shop"
	| "trading";

export type StaffItemFieldType =
	| "text"
	| "longText"
	| "choice"
	| "function"
	| "integer"
	| "cents"
	| "fraction"
	| "flag"
	| "date";

/** The editable values of a store item, exactly as stored. */
export interface StaffItemValues {
	/** What the shop charges for it (./shop-currency). */
	currency: string;
	/** Its price in gems; `price` is 0 then. */
	currencyPrice: number;
	description: string;
	/** Percent of the uses that fail; 0 never fails (./item-fail-chance). */
	failChance: number;
	featured: boolean;
	function: string;
	image: string;
	isGiftable: boolean;
	isMarketable: boolean;
	isTradable: boolean;
	loadoutSlot: number;
	maxLevel: number;
	minLevel: number;
	name: string;
	/** Only players with Titan+ can buy it. */
	plusOnly: boolean;
	/** Integer cents for credits; gems for EXP packs and Titan Plus gifts. */
	price: number;
	quality: string;
	/** Discount as a fraction, 0 to 1. */
	sale: number;
	/** Epoch ms after which nobody can buy it; 0 for no end. */
	saleEndsAt: number;
	/** Epoch ms before which nobody can buy it; 0 to sell it at once. */
	saleStartsAt: number;
	/** Most copies the shop sells; 0 for no limit. */
	shopLimit: number;
	type: string;
	typeCustom: string;
}

export type StaffItemFieldKey = keyof StaffItemValues;

export interface StaffItemFieldDef {
	group: StaffItemFieldGroup;
	/** One plain sentence shown under the input. */
	help: string;
	key: StaffItemFieldKey;
	label: string;
	/** Longest text, or largest number. */
	max: number;
	/** Lowest staff role that may change the field. */
	minRole: "admin" | "root";
	/** A change needs a written reason. */
	needsReason: boolean;
	/** A change to an item players already own needs `confirmOwned`. */
	ownedConfirm: boolean;
	type: StaffItemFieldType;
}

/** Highest price: 1,000,000.00 credits (the game contract's own ceiling). */
export const STAFF_ITEM_PRICE_MAX = 100_000_000;
export const STAFF_ITEM_LEVEL_MAX = 100;
export const STAFF_ITEM_SLOT_MAX = 59;
/** Latest start or end of a sale: 1 Jan 2100. */
export const STAFF_ITEM_DATE_MAX = 4_102_444_800_000;
export const STAFF_ITEM_LIMIT_MAX = 1_000_000;

export const STAFF_ITEM_FIELDS: readonly StaffItemFieldDef[] = [
	{
		group: "identity",
		help: "Shown everywhere. Colour codes like #FF0000 inside the name colour the text that follows in game chat.",
		key: "name",
		label: "Name",
		max: 120,
		minRole: "admin",
		needsReason: false,
		ownedConfirm: false,
		type: "text",
	},
	{
		group: "identity",
		help: "The category the item is filed under, and which loadout slots it fits.",
		key: "type",
		label: "Type",
		max: 48,
		minRole: "root",
		needsReason: false,
		ownedConfirm: false,
		type: "choice",
	},
	{
		group: "identity",
		help: "Optional label shown in place of the type.",
		key: "typeCustom",
		label: "Custom type label",
		max: 48,
		minRole: "admin",
		needsReason: false,
		ownedConfirm: false,
		type: "text",
	},
	{
		group: "identity",
		help: "The rarity. It sets the frame colour and which chests can drop the item.",
		key: "quality",
		label: "Quality",
		max: 16,
		minRole: "root",
		needsReason: true,
		ownedConfirm: false,
		type: "choice",
	},
	{
		group: "identity",
		help: "Plain text. Line breaks are kept.",
		key: "description",
		label: "Description",
		max: 2000,
		minRole: "admin",
		needsReason: false,
		ownedConfirm: false,
		type: "longText",
	},
	{
		group: "looks",
		help: "A path under /assets, or a full https address. Leave empty for the placeholder.",
		key: "image",
		label: "Image",
		max: 300,
		minRole: "admin",
		needsReason: false,
		ownedConfirm: false,
		type: "text",
	},
	{
		group: "function",
		help: "What the game and the site do with the item.",
		key: "function",
		label: "Function",
		// ITEM_FUNCTION_MAX_LENGTH: a designed look of the website is long.
		max: 220,
		minRole: "root",
		needsReason: true,
		ownedConfirm: true,
		type: "function",
	},
	{
		group: "function",
		help: "How often a use fails, in percent. A failed use does nothing and still uses up the item. Players see the chance before they use it. 0 to never fail. Only for consumables that are one effect in game.",
		key: "failChance",
		label: "Fail chance",
		max: FAIL_CHANCE_MAX,
		minRole: "root",
		needsReason: true,
		ownedConfirm: true,
		type: "integer",
	},
	{
		group: "slot",
		help: "The loadout slot the item is equipped into. None for items that are not equipped.",
		key: "loadoutSlot",
		label: "Loadout slot",
		max: STAFF_ITEM_SLOT_MAX,
		minRole: "root",
		needsReason: false,
		ownedConfirm: false,
		type: "integer",
	},
	{
		group: "slot",
		help: "Lowest item level. 0 for no level.",
		key: "minLevel",
		label: "Minimum level",
		max: STAFF_ITEM_LEVEL_MAX,
		minRole: "root",
		needsReason: false,
		ownedConfirm: false,
		type: "integer",
	},
	{
		group: "slot",
		help: "Highest item level. 0 for no level.",
		key: "maxLevel",
		label: "Maximum level",
		max: STAFF_ITEM_LEVEL_MAX,
		minRole: "root",
		needsReason: false,
		ownedConfirm: false,
		type: "integer",
	},
	{
		group: "shop",
		help: "0 keeps the item out of the shop and out of plain chests.",
		key: "price",
		label: "Price",
		max: STAFF_ITEM_PRICE_MAX,
		minRole: "root",
		needsReason: true,
		ownedConfirm: false,
		type: "cents",
	},
	{
		group: "shop",
		help: "What players pay with. Sales and vouchers only count for credits.",
		key: "currency",
		label: "Currency",
		max: 16,
		minRole: "root",
		needsReason: true,
		ownedConfirm: false,
		type: "choice",
	},
	{
		group: "shop",
		help: "The price in gems. 0 keeps it out of the shop.",
		key: "currencyPrice",
		label: "Price in gems",
		max: SHOP_CURRENCY_PRICE_MAX,
		minRole: "root",
		needsReason: true,
		ownedConfirm: false,
		type: "integer",
	},
	{
		group: "shop",
		help: "Discount in percent. Gift cards and EXP packs ignore it.",
		key: "sale",
		label: "Sale",
		max: 1,
		minRole: "root",
		needsReason: true,
		ownedConfirm: false,
		type: "fraction",
	},
	{
		group: "shop",
		help: "Shown first in the shop.",
		key: "featured",
		label: "Featured",
		max: 1,
		minRole: "admin",
		needsReason: false,
		ownedConfirm: false,
		type: "flag",
	},
	{
		group: "shop",
		help: "Only players with Titan+ can buy it, also as a gift for somebody else.",
		key: "plusOnly",
		label: "Titan+ only",
		max: 1,
		minRole: "root",
		needsReason: false,
		ownedConfirm: false,
		type: "flag",
	},
	{
		group: "shop",
		help: "Before this moment the shop hides the item and nobody can buy it. Empty to sell it at once.",
		key: "saleStartsAt",
		label: "On sale from",
		max: STAFF_ITEM_DATE_MAX,
		minRole: "root",
		needsReason: false,
		ownedConfirm: false,
		type: "date",
	},
	{
		group: "shop",
		help: "After this moment the shop hides the item and nobody can buy it. Until then it is in the Seasonal section. Empty for no end.",
		key: "saleEndsAt",
		label: "On sale until",
		max: STAFF_ITEM_DATE_MAX,
		minRole: "root",
		needsReason: false,
		ownedConfirm: false,
		type: "date",
	},
	{
		group: "shop",
		help: "The shop sells this many copies in all, counted from when the limit is set. 0 for no limit.",
		key: "shopLimit",
		label: "Limited copies",
		max: STAFF_ITEM_LIMIT_MAX,
		minRole: "root",
		needsReason: false,
		ownedConfirm: false,
		type: "integer",
	},
	{
		group: "trading",
		help: "Players may gift copies to each other.",
		key: "isGiftable",
		label: "Giftable",
		max: 1,
		minRole: "root",
		needsReason: true,
		ownedConfirm: true,
		type: "flag",
	},
	{
		group: "trading",
		help: "Players may list copies on the market.",
		key: "isMarketable",
		label: "Marketable",
		max: 1,
		minRole: "root",
		needsReason: true,
		ownedConfirm: true,
		type: "flag",
	},
	{
		group: "trading",
		help: "Players may put copies into trades.",
		key: "isTradable",
		label: "Tradable",
		max: 1,
		minRole: "root",
		needsReason: true,
		ownedConfirm: true,
		type: "flag",
	},
];

export const STAFF_ITEM_FIELD_KEYS: readonly StaffItemFieldKey[] =
	STAFF_ITEM_FIELDS.map((field) => field.key);

export const STAFF_ITEM_FIELD_BY_KEY: Record<
	StaffItemFieldKey,
	StaffItemFieldDef
> = Object.fromEntries(
	STAFF_ITEM_FIELDS.map((field) => [field.key, field])
) as Record<StaffItemFieldKey, StaffItemFieldDef>;

export const STAFF_ITEM_GROUPS: readonly {
	hint: string;
	id: StaffItemFieldGroup;
	title: string;
}[] = [
	{ hint: "What players see first.", id: "identity", title: "Identity" },
	{ hint: "The picture on the card.", id: "looks", title: "Looks" },
	{
		hint: "Pick the kind first. The editor writes the function for you.",
		id: "function",
		title: "What it does",
	},
	{ hint: "Where it is equipped.", id: "slot", title: "Slot and levels" },
	{ hint: "Price in the shop.", id: "shop", title: "Shop" },
	{ hint: "What players may do with copies.", id: "trading", title: "Trading" },
];

/**
 * A new item: hidden from the shop (price 0), and players may trade, sell and
 * give its copies. Only the owner role turns one of the three off (#530).
 */
export const STAFF_ITEM_DEFAULTS: StaffItemValues = {
	currency: "credits",
	currencyPrice: 0,
	description: "",
	failChance: 0,
	featured: false,
	function: "",
	image: "",
	isGiftable: true,
	isMarketable: true,
	isTradable: true,
	loadoutSlot: 0,
	maxLevel: 0,
	minLevel: 0,
	name: "",
	plusOnly: false,
	price: 0,
	quality: "Common",
	sale: 0,
	saleEndsAt: 0,
	saleStartsAt: 0,
	shopLimit: 0,
	type: "Miscellaneous",
	typeCustom: "",
};

export interface StaffItemFieldChange {
	after: boolean | number | string;
	before: boolean | number | string;
	field: StaffItemFieldKey;
}

/** The fields of `after` that differ from `before`, in registry order. */
export function diffStaffItem(
	before: StaffItemValues,
	after: Partial<StaffItemValues>
): StaffItemFieldChange[] {
	const changes: StaffItemFieldChange[] = [];
	for (const key of STAFF_ITEM_FIELD_KEYS) {
		const next = after[key];
		if (next !== undefined && next !== before[key]) {
			changes.push({ after: next, before: before[key], field: key });
		}
	}
	return changes;
}

const percent = (fraction: number): string =>
	`${Math.round(fraction * 10_000) / 100}%`;

const money = (cents: number): string =>
	(cents / 100).toLocaleString("en-US", {
		maximumFractionDigits: 2,
		minimumFractionDigits: 2,
	});

/** "2026-12-31 18:00 UTC", or "none" for 0. */
const dateText = (ms: number): string =>
	ms > 0
		? `${new Date(ms).toISOString().slice(0, 16).replace("T", " ")} UTC`
		: "none";

/** Number fields whose 0 means that nothing is set. */
const ZERO_IS_NONE: readonly StaffItemFieldKey[] = ["loadoutSlot", "shopLimit"];

/** A stored value as staff read it (audit lines, the review step). */
export function formatStaffItemValue(
	field: StaffItemFieldKey,
	value: boolean | number | string
): string {
	// A history row may name a field that has since left the registry.
	const def = STAFF_ITEM_FIELD_BY_KEY[field] as StaffItemFieldDef | undefined;
	if (typeof value === "boolean") {
		return value ? "yes" : "no";
	}
	if (typeof value === "number") {
		if (def?.type === "cents") {
			return money(value);
		}
		if (def?.type === "fraction") {
			return percent(value);
		}
		if (def?.type === "date") {
			return dateText(value);
		}
		return value === 0 && ZERO_IS_NONE.includes(field) ? "none" : String(value);
	}
	return value === "" ? "empty" : value;
}

/** Shop price after the sale: price × (1 − sale), rounded to a whole cent. */
export const staffItemSalePrice = priceOnSale;

/** Whether `role` may change `field` (root everything, admin presentation). */
export const canEditStaffItemField = (
	field: StaffItemFieldKey,
	isRoot: boolean
): boolean => isRoot || STAFF_ITEM_FIELD_BY_KEY[field].minRole === "admin";
