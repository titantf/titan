// Staff console, Items manager and Item Editor: response types the web
// renders and the enum values the server validates with. The editable field
// list lives in ./staff-item-registry, the kinds in ./staff-item-kinds.
// Routes: /api/inventory/admin/items* (apps/server/src/routes/inventory/staff-items*.ts).

import type { PageResult } from "./pagination";
import type {
	ItemFunctionParts,
	ItemKindGroup,
	ItemKindId,
} from "./staff-item-kinds";
import type {
	StaffItemFieldChange,
	StaffItemFieldKey,
	StaffItemValues,
} from "./staff-item-registry";

/** `sort=`: name A to Z (default), newest, price, most sold, most owned. */
export const STAFF_ITEM_SORTS = [
	"name",
	"newest",
	"priceHigh",
	"priceLow",
	"sold",
	"owned",
] as const;
export type StaffItemSort = (typeof STAFF_ITEM_SORTS)[number];

/**
 * `state=`:
 * - `shop`: sold now (price above 0, not retired, inside its first and last
 *   day);
 * - `discounted`: sold now with a sale;
 * - `hidden`: not sold now and not retired (price 0, or outside its first and
 *   last day);
 * - `retired`: taken out of the shop and out of new drops;
 * - `featured`, `giftable`, `marketable`, `tradable`: the flag is on;
 * - `noSource`: in the public catalog with no known way to get it (#1622).
 */
export const STAFF_ITEM_STATES = [
	"shop",
	"discounted",
	"hidden",
	"retired",
	"featured",
	"giftable",
	"marketable",
	"tradable",
	"noSource",
] as const;
export type StaffItemState = (typeof STAFF_ITEM_STATES)[number];

/** Where an item stands for players: one of three, shown as the row's pill. */
export type StaffItemShopState = "shop" | "hidden" | "retired";

/** Now against the item's first and last day in the shop (#312). */
export type StaffItemSaleWindow = "ended" | "on" | "soon";

export const STAFF_ITEM_BULK_ACTIONS = [
	"feature",
	"unfeature",
	"sale",
	"endSale",
	"retire",
] as const;
export type StaffItemBulkAction = (typeof STAFF_ITEM_BULK_ACTIONS)[number];
/** Most items one bulk action may change. */
export const STAFF_ITEM_BULK_MAX = 100;

export const STAFF_ITEM_CHANGE_ACTIONS = [
	"create",
	"edit",
	"retire",
	"restore",
	"duplicate",
	"revert",
	"bulk",
] as const;
export type StaffItemChangeAction = (typeof STAFF_ITEM_CHANGE_ACTIONS)[number];

export interface StaffItemRow {
	createdAt: string | null;
	currency: string;
	/** In gems, while `price` is 0 (#233). */
	currencyPrice: number;
	featured: boolean;
	function: string;
	group: ItemKindGroup;
	id: string;
	/** Resolved picture address. */
	image: string;
	isGiftable: boolean;
	isMarketable: boolean;
	isTradable: boolean;
	kind: ItemKindId;
	legacyId: number | null;
	/** Active market listings. */
	listed: number;
	/** Name without colour codes. */
	name: string;
	/** Copies players hold in their backpacks. */
	owned: number;
	price: number;
	quality: string;
	retiredAt: string | null;
	sale: number;
	salePrice: number;
	saleWindow: StaffItemSaleWindow;
	/** Copies sold from the shop. */
	sold: number;
	state: StaffItemShopState;
	type: string;
}

export interface StaffItemStats {
	retired: number;
	/** Items named by a reward table (challenges, contracts, battle pass). */
	rewards: number;
	shop: number;
	total: number;
}

export interface StaffItemPage extends PageResult<StaffItemRow> {
	counts: { quality: Record<string, number> };
	stats: StaffItemStats;
}

export interface StaffItemRecord {
	createdAt: string | null;
	group: ItemKindGroup;
	id: string;
	/** Resolved picture address of `values.image`. */
	imageUrl: string;
	kind: ItemKindId;
	legacyId: number | null;
	retiredAt: string | null;
	saleWindow: StaffItemSaleWindow;
	searchName: string;
	sold: number;
	state: StaffItemShopState;
	updatedAt: string | null;
	values: StaffItemValues;
}

export type StaffItemRewardSource =
	| "challenge"
	| "challengePack"
	| "contract"
	| "battlePass"
	| "chest"
	| "consumable"
	| "bundle"
	| "craft"
	| "fixed"
	| "pool";

export interface StaffItemRewardUse {
	/** Extra fact, for example "x5" or "level 12". */
	detail: string;
	/** What gives the item, in plain words. */
	label: string;
	source: StaffItemRewardSource;
}

export interface StaffItemFacts {
	/** Copies held by a game, a giveaway, the lottery or a mystery box. */
	heldCopies: number;
	listed: number;
	lowestListing: number | null;
	ownedCopies: number;
	ownedPlayers: number;
	rewards: StaffItemRewardUse[];
	sold: number;
}

export interface StaffItemChange {
	action: StaffItemChangeAction;
	actor: { id: string; name: string };
	at: string;
	changes: (StaffItemFieldChange & { label: string })[];
	id: string;
	/** Copies players held when the change was made, and their owners. */
	ownedCopies: number;
	ownedPlayers: number;
	reason: string;
	/** The change this one undid. */
	revertOf: string | null;
	submissionId: string | null;
}

export interface StaffItemDetail {
	facts: StaffItemFacts;
	history: StaffItemChange[];
	item: StaffItemRecord;
}

export interface StaffItemSlotOption {
	/** Item types that fit contain this text. */
	category: string;
	label: string;
	slot: number;
}

/** Lists the editor needs that only the server knows. */
export interface StaffItemsMeta {
	chests: string[];
	consumables: string[];
	limits: { expMax: number; giftMaxDollars: number; priceMax: number };
	qualities: string[];
	slots: StaffItemSlotOption[];
	specials: { label: string; value: string }[];
	/** Loadout slot ids each item type fits (types without a slot are absent). */
	typeSlots: Record<string, number[]>;
	types: string[];
}

/**
 * What the item does, as the kind picker holds it. The server writes the
 * function string from it (`composeItemFunction`) and checks the result.
 */
export interface StaffItemFunctionSpec extends ItemFunctionParts {
	kind: ItemKindId;
}

/** PATCH and POST body: the changed values plus the confirmations. */
export interface StaffItemSaveInput extends Partial<StaffItemValues> {
	/** The item ends up free in the shop (price 0, or a 100% sale). */
	confirmFree?: boolean;
	/** The function or a trade flag changes on an item players own. */
	confirmOwned?: boolean;
	/**
	 * The function as kind and inputs; wins over a raw `function`. A raw
	 * `function` is accepted only when the kind registry can read it.
	 */
	functionSpec?: StaffItemFunctionSpec;
	reason?: string;
	/**
	 * Edit only: the values the changed fields had when the editor loaded
	 * them. Any other stored value refuses the save (409 ITEM_CHANGED).
	 */
	seen?: Partial<StaffItemValues>;
	/** Accepted workshop submission the item is made from (create only). */
	submissionId?: string;
}

export interface StaffItemSaveResult {
	changes: StaffItemFieldChange[];
	item: StaffItemRecord;
	/** Set when the request named a workshop submission. */
	submission?: { id: string };
}

export interface StaffItemDraft {
	/** Things staff should check before saving. */
	notes: string[];
	submission: {
		author: string;
		id: string;
		result: string;
		title: string;
		/** An item was already made from it. */
		usedByItemId: string | null;
	};
	values: StaffItemValues;
}

export interface StaffSubmissionPick {
	author: string;
	createdAt: string | null;
	id: string;
	image: string;
	itemName: string;
	itemRarity: string;
	itemType: string;
	result: string;
	title: string;
	usedByItemId: string | null;
}

export interface StaffItemBulkInput {
	action: StaffItemBulkAction;
	ids: string[];
	reason: string;
	/** Discount fraction for `sale`, above 0 and below 1. */
	sale?: number;
}

export interface StaffItemBulkResult {
	changed: { id: string; name: string }[];
	/** Items left as they were, with the reason. */
	skipped: { id: string; name: string; why: string }[];
}

/** Error details of 409 answers that ask for a confirmation. */
export interface StaffItemConfirmDetails {
	fields?: StaffItemFieldKey[];
	ownedCopies?: number;
	ownedPlayers?: number;
}
