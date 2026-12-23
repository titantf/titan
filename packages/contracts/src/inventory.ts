// Response shapes of /api/inventory/* shared by the server, web and native.
// The server builds these in apps/server/src/services/inventory; clients import
// the types from here (never from apps/server).
import type { BountyHead } from "./bounty-head";
import type { ItemWrapView } from "./gift-wrap";
import type { ItemGiftView } from "./item-origin";
import type { ItemPaintView } from "./item-paint";
import type { ItemLevelRange } from "./item-schema";
import type { PageResult } from "./pagination";
import type { UnusualEffectView } from "./unusual-effects";
import type { WeaponWear } from "./weapon-wear";

export interface ItemDef {
	description: string;
	function: string;
	image: string;
	itemId: string;
	legacyId: number | null;
	/** Level range new copies roll in (null: the item has no level). */
	levelRange?: ItemLevelRange | null;
	limited: boolean;
	name: string;
	/** Base item `itemId` when this is a rarity variant (TF2 style), else null. */
	parentId?: string | null;
	price: number;
	quality: string;
	sale: number;
	type: string;
	/** What every item of this type does (shared text, see item-schema). */
	typeExplanation?: string | null;
}

export interface InventoryRow extends ItemDef {
	count: number;
	favourite: boolean;
	/**
	 * Set when this copy was a gift, a giveaway prize or a staff grant (#1053).
	 * Only on single copies (copies mode, inspect); grouped rows leave it out.
	 */
	gift?: ItemGiftView | null;
	/** Whose head a Bounty Head copy is (#52); single copies only. */
	head?: BountyHead | null;
	id: string;
	/** This copy's level, rolled by the server at grant (null: no level). */
	level?: number | null;
	/**
	 * Set when a Paint Can recoloured this name tag or title copy (#1357):
	 * the can's key, the colour spec and when. Single copies only; grouped
	 * rows leave it out. `paintLine` (./item-paint) words it.
	 */
	paint?: ItemPaintView | null;
	/**
	 * Serial of this copy (links to `/item/<serial>`). Absent or null on
	 * grouped rows, until the history has seen the copy, and on a present
	 * someone else wrapped (its history names the item inside).
	 */
	serial?: number | null;
	/**
	 * True while the owner has not opened this copy since it arrived (#226).
	 * Sent to the owner only, on single copies; absent otherwise.
	 */
	unseen?: boolean;
	/** The effect of an Unusual title (#1449); single copies only. */
	unusual?: UnusualEffectView | null;
	/**
	 * How worn a weapon kept from an MvM robot or giant is (#1599); single
	 * copies only. Null or absent on every item that never wears.
	 */
	wear?: WeaponWear | null;
	/** Set when this copy is a Gift Wrap present (#1351); single copies only. */
	wrap?: ItemWrapView | null;
}

export interface InventoryOwner {
	avatar: string;
	isOwner: boolean;
	maxSlots: number;
	name: string;
	privateInventory: boolean;
	steamId: string;
}

export type InventoryMode =
	| "inspect"
	| "sell"
	| "favourite"
	| "group"
	| "delete";

/** One choice of a filter and how many rows it lists. */
export interface InventoryFacet {
	count: number;
	value: string;
}

/**
 * What each filter of the inventory would list with the other filters as they
 * are (#1547). A type or rarity that would list nothing is left out.
 */
export interface InventoryFacets {
	/** Rows that stay with their owner: medals and earned Flair. */
	locked: number;
	/** Rarest first. */
	qualities: InventoryFacet[];
	/** Rows that may be listed or traded. */
	tradable: number;
	/** By stored item type. */
	types: InventoryFacet[];
}

export interface InventoryPage extends PageResult<InventoryRow> {
	/** On the first page only. */
	facets?: InventoryFacets;
	mode: InventoryMode;
	owner: InventoryOwner;
	/** `held`: copies a game, a giveaway, the lottery or a mystery box holds right now. */
	summary: { held: number; total: number };
}

export interface LoadoutSlotDef {
	category: string;
	group: string;
	label: string;
	slot: number;
}

export interface InspectResult {
	actions: {
		equipSlots: LoadoutSlotDef[];
		/** True for a medal or an earned look: it can never be listed or traded. */
		marketLocked?: boolean;
		preview: boolean;
		primary: "open" | "open-fragment" | "use" | "in-game" | null;
		sellable: boolean;
		sellPrice: number;
	} | null;
	item: InventoryRow;
	owner: InventoryOwner;
	/** The same as `item.serial`. */
	serial?: number | null;
}

export interface LoadoutSlotView extends LoadoutSlotDef {
	favourite: boolean;
	item: ItemDef | null;
	/**
	 * Random slots only: favourite item definitions that fit the slot (0 = the
	 * slot stays empty in game until a fitting item is favourited); null for
	 * every other slot.
	 */
	poolSize: number | null;
	random: boolean;
	/** Random slots only: the favourite the game uses now (null before a roll or when none fits). */
	rolled: ItemDef | null;
}

/** `PUT` / `DELETE /api/inventory/loadout/:preset/:slot` answer: the slot after the change. */
export interface LoadoutSlotResponse {
	slot: LoadoutSlotView;
}

export interface LoadoutResponse {
	activePreset: number;
	presets: { preset: number; slots: LoadoutSlotView[] }[];
}

/** One loadout slot an item is worn in. */
export interface WornSlot {
	/** The slot's name ("Emote 3"). */
	label: string;
	/** 0 is Loadout A. */
	preset: number;
	slot: number;
}

/** An item the player owns and can put on (#1498). */
export interface OwnedWearable {
	/** The copy to equip (an inventory item id, never a wrapped present). */
	id: string;
	itemId: string;
	/** Loadout slots it fits. None: a site look, worn on the website. */
	slots: number[];
	worn: WornSlot[];
}

/** `GET /api/inventory/loadout/owned`. */
export interface OwnedWearablesResponse {
	activePreset: number;
	items: OwnedWearable[];
}

export interface CollectionItem {
	available: boolean;
	image: string;
	itemId: string;
	name: string;
	owned: boolean;
	quality: string;
}

export interface CollectionSection {
	count: number;
	items: CollectionItem[];
	key: string;
	note?: string;
	subtitle?: string;
	title: string;
	total: number;
}

export interface CollectionResponse {
	count: number;
	owner: InventoryOwner;
	percent: number;
	sections: CollectionSection[];
	total: number;
	view: "book" | "checklist";
}

/** The card a Series 5 SFM edition is made from (#904). */
export interface CardBaseView {
	fullImage: string;
	itemId: string;
	name: string;
}

export interface CardSeries {
	cards: (ItemDef & {
		/** SFM editions: the base card it is made from; null otherwise. */
		base?: CardBaseView | null;
		count: number;
		/** Who drew the art (#897): "Designed by X"; null for in-house art. */
		designer?: string | null;
		fullImage: string;
	})[];
	craftable: boolean;
	id: number;
	owned: number;
	title: string;
	total: number;
}

export interface CraftReward {
	item: ItemDef;
	quantity: number;
	slot: number;
}

/** Most sets one auto craft (`POST /api/inventory/cards/craft-batch`) makes. */
export const CRAFT_BATCH_MAX = 20;

/** An item and how many of it (cards used or rewards made by an auto craft). */
export interface CraftBatchItem {
	item: ItemDef;
	quantity: number;
}

/**
 * `POST /api/inventory/cards/craft-batch` (#1223): as many sets of one series
 * as the player's cards allow (at most CRAFT_BATCH_MAX), each a normal craft.
 */
export interface CraftBatchResult {
	/** Sets crafted (one supply crate each). */
	crafted: number;
	/** The supply crates' rewards, added up by item. */
	made: CraftBatchItem[];
	/** One line for the player ("Crafted 3 sets of Series 1: The Nine."). */
	message: string;
	/** Sets the player's cards allowed before the batch. */
	possible: number;
	/** Sets asked for (CRAFT_BATCH_MAX when the player asked for all). */
	requested: number;
	seriesId: number;
	/**
	 * `cap`: the cards allow more sets than one batch makes; `null`: every
	 * set asked for was crafted.
	 */
	stop: "cap" | null;
	title: string;
	/** Cards used up, one per set crafted of each. */
	used: CraftBatchItem[];
}

export interface ChestResult {
	/** Bonus Chemistry Set that dropped with this chest (rare), if any. */
	chemistrySet?: ItemDef | null;
	chestId: string;
	/** A Golden Key made the chest roll twice (#1050): `other` is the roll not kept. */
	goldenKey?: { other: ItemDef } | null;
	inventoryId: string;
	item: ItemDef;
	/** The level the new copy rolled (null: the item has no level, #852). */
	level?: number | null;
	/** The effect of a title that came out Unusual (#1449), else null. */
	unusual?: UnusualEffectView | null;
	upgraded: boolean;
}

/**
 * `GET /api/inventory/chests/:id/reel`: filler tiles for the rolling reel of
 * one chest, sampled from what that chest can contain. Decoration only: the
 * result of an opening comes from `POST /api/inventory/chests/open`.
 */
export interface ChestReel {
	items: ItemDef[];
	/** Chance in percent of the next rarity (0 for chests with a fixed pool). */
	upgradeChancePct: number;
}

/**
 * Chests drawn per page of `GET /api/inventory/chests?limit=` and added by each
 * "Show more" on the inventory's Chests view. One account can hold thousands
 * of chests.
 */
export const CHEST_PAGE_SIZE = 120;

/** One kind of chest the caller holds, and how many of it (#1077). */
export interface ChestKind {
	count: number;
	function: string;
	image: string;
	itemId: string;
	name: string;
	quality: string;
}

/**
 * `GET /api/inventory/chests`: one page of the caller's unopened chests, plus
 * every kind they hold with its count (so "open N of this kind" knows the
 * totals before every page is drawn).
 */
export type ChestList = PageResult<InventoryRow> & { kinds: ChestKind[] };

/**
 * `POST /api/inventory/chests/open`: the chests to open, either by id or as
 * "the next `count` in list order after the first `skip`" (bulk Unbox), of
 * one kind only when `itemId` is given (#1077).
 */
export type ChestOpenRequest =
	| { ids: string[] }
	| { count: number; itemId?: string; skip?: number };

/**
 * `POST` and `DELETE /api/inventory/items/:id/paint` (#1357): the copy as it
 * is now (its `paint` set, replaced or gone) and a line for the toast.
 */
export interface PaintItemResult {
	item: InventoryRow;
	message: string;
}

export interface SellResult {
	balance: number;
	item: ItemDef;
	payout: number;
}

export interface UseResult {
	consumed: boolean;
	message: string;
}

export interface SlotResult {
	item: ItemDef;
	reward: number;
}

/** `POST /api/inventory/fragments/open`: what one Supply Drop / Chest Fragment gave. */
export interface FragmentOpenResult {
	items: { inventoryId: string; name: string; quality: string; type: string }[];
	message: string;
}

export interface OpenChestsResponse {
	errors: { code: string; id: string; message: string }[];
	results: ChestResult[];
}

export interface TitaniumGrant {
	created: boolean;
	inventoryId: string;
	item: ItemDef;
}
