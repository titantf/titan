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
	| "flag";

/** The editable values of a store item, exactly as stored. */
export interface StaffItemValues {
	description: string;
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
	/** Integer cents for credits; gems for EXP packs and Titan Plus gifts. */
	price: number;
	quality: string;
	/** Discount as a fraction, 0 to 1. */
	sale: number;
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
		max: 128,
		minRole: "root",
		needsReason: true,
		ownedConfirm: true,
		type: "function",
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

/** A new item: hidden from the shop (price 0), nothing tradable. */
export const STAFF_ITEM_DEFAULTS: StaffItemValues = {
	description: "",
	featured: false,
	function: "",
	image: "",
	isGiftable: false,
	isMarketable: false,
	isTradable: false,
	loadoutSlot: 0,
	maxLevel: 0,
	minLevel: 0,
	name: "",
	price: 0,
	quality: "Common",
	sale: 0,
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
		return field === "loadoutSlot" && value === 0 ? "none" : String(value);
	}
	return value === "" ? "empty" : value;
}

/** Shop price after the sale: price × (1 − sale), rounded to a whole cent. */
export const staffItemSalePrice = (price: number, sale: number): number =>
	sale > 0 ? Math.round(price * (1 - sale)) : price;

/** Whether `role` may change `field` (root everything, admin presentation). */
export const canEditStaffItemField = (
	field: StaffItemFieldKey,
	isRoot: boolean
): boolean => isRoot || STAFF_ITEM_FIELD_BY_KEY[field].minRole === "admin";
