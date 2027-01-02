// Response shapes of /api/inventory/*, built in apps/server/src/services/inventory.
// The server, web and native import the types from here (never from apps/server).
import type { BountyHead } from "./bounty-head";
import type { ItemWrapView } from "./gift-wrap";
import type { ItemCopyView } from "./item-copy";
import type { ItemDetails } from "./item-details";
import type { ItemGiftView } from "./item-origin";
import type { ItemPaintView } from "./item-paint";
import type { ItemLevelRange } from "./item-schema";
import type { ItemStylesView } from "./item-styles";
import type { MoveRefusals } from "./market";
import type { PageResult } from "./pagination";
import type { StrangeView } from "./strange";
import type { TitleSizeView } from "./title-size";
import type { UnusualEffectView } from "./unusual-effects";
import type { WeaponWear } from "./weapon-wear";

export interface ItemDef {
	/** `name` with its colour codes, when it has any (#1534, colour-codes). */
	colouredName?: string;
	description: string;
	/** Percent of the uses that fail (./item-fail-chance); left out at 0. */
	failChance?: number;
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

export interface InventoryRow
	extends ItemDef,
		Pick<ItemCopyView, "opensAt" | "pet"> {
	/** When this copy came in, ISO; the newest of a stack. Loadout picker only. */
	addedAt?: string;
	count: number;
	/**
	 * The name and the line its owner wrote on this copy (#1358), without the
	 * quotes they are shown in (./item-tags). Single copies only.
	 */
	customName?: string | null;
	customText?: string | null;
	favourite: boolean;
	/**
	 * Set when this copy was a gift, a giveaway prize or a staff grant (#1053).
	 * Only on single copies (copies mode, inspect); grouped rows leave it out.
	 */
	gift?: ItemGiftView | null;
	/** Whose head a Bounty Head copy is (#52); of the first copy when grouped. */
	head?: BountyHead | null;
	id: string;
	/** The item is in the owner's collection book (#1619); sent to the owner only. */
	inBook?: boolean;
	/** This copy's level, rolled by the server at grant (null: no level). */
	level?: number | null;
	/**
	 * Set when a Paint Can recoloured this name tag, title, trail or backbling copy (#1357):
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
	/** A Shiny copy (#313, ./shiny); grouped, the Shiny copies are a row of their own. */
	shiny?: boolean;
	/** The kills of a Strange copy (#316, ./strange). Single copies only. */
	strange?: StrangeView | null;
	/**
	 * The styles this copy offers its owner and the ones that are on (#1678,
	 * ./item-styles). Single copies only; absent or null when it offers and
	 * shows none. `styledName` words the level it shows.
	 */
	styles?: ItemStylesView | null;
	/**
	 * Registry key of a role or result title (./title-keys): its gradient may
	 * be a preset. Single copies only; absent when the item has none.
	 */
	titleKey?: string;
	/** Set by a Title Resizer (#1676, `titleSizeLine` in ./title-size). Single copies only. */
	titleSize?: TitleSizeView | null;
	/** True until its owner opens this new copy (#226): single copies, sent to them only. */
	unseen?: boolean;
	/** The effect of an Unusual copy (#1449); grouped, a row per effect (#1724). */
	unusual?: UnusualEffectView | null;
	/** The name a weapon with random stats was rolled (#1838); `name` is the same. Single copies only. */
	weaponName?: string | null;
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
	privateProfile: boolean;
	steamId: string;
}

export type InventoryMode =
	"inspect" | "sell" | "favourite" | "group" | "delete";

/** One choice of a filter and how many rows it lists. */
export interface InventoryFacet {
	count: number;
	value: string;
}

/**
 * What each filter would list with the others as they are (#1547); nothing: left
 * out. `maps`: where weapons dropped (#1652). Broken (#1599), Shiny (#313), Unusual (#1724).
 */
export interface InventoryFacets {
	/** In the collection book, and not in it yet (#1619); your own inventory only. */
	book?: { in: number; missing: number };
	broken?: number;
	genders?: { female: number; male: number }; // Pets only (#2017).
	/** Rows that stay with their owner: medals and earned Flair. */
	locked: number;
	maps?: InventoryFacet[];
	/** Rarest first. */
	qualities: InventoryFacet[];
	shiny?: number;
	/** Rows that may be listed or traded. */
	tradable: number;
	/** By stored item type. */
	types: InventoryFacet[];
	unusual?: number;
	/** Rows of `types` counted twice: under "Present" and what is inside (#1778). */
	wrapped?: number;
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

/** Copies of one item a player has and had (#1666). `total` counts each copy once and never goes down. */
export interface ItemOwnership {
	/** Weapons kept from MvM that broke while they were theirs. */
	broken: number;
	/** Copies in the inventory. */
	now: number;
	total: number;
}

export interface InspectResult {
	actions: {
		equipSlots: LoadoutSlotDef[];
		/** Its owner can never delete it (isKeepsakeItem, ./item-schema.ts). */
		keepsake?: boolean;
		/** True for a medal or an earned look: it can never be listed or traded. */
		marketLocked?: boolean;
		preview: boolean;
		primary: "open" | "open-fragment" | "use" | "in-game" | null;
		/** Ways this copy cannot leave its owner, with the reason. */
		refusals?: MoveRefusals;
		sellable: boolean;
		sellPrice: number;
	} | null;
	/** What can be done with this copy and what it is (#1651); null for a wrapped present. */
	details?: ItemDetails | null;
	item: InventoryRow;
	owner: InventoryOwner;
	/** How many of the item its owner has and had (#1666); null for a wrapped present. */
	ownership?: ItemOwnership | null;
	/** The same as `item.serial`. */
	serial?: number | null;
}

export interface LoadoutSlotView extends LoadoutSlotDef {
	/**
	 * Title slot only: the copy (inventory id) that is worn, whose styles can
	 * be picked (#1678). Absent when the slot is empty and on every other slot.
	 */
	copyId?: string;
	favourite: boolean;
	/** With what the worn copy has (#1621). */
	item: ItemCopyDef | null;
	/**
	 * Random slots only: favourite item definitions that fit the slot (0 = the
	 * slot stays empty in game until a fitting item is favourited); null for
	 * every other slot.
	 */
	poolSize: number | null;
	random: boolean;
	/** Random slots only: the favourite the game uses now (null before a roll or when none fits). */
	rolled: ItemCopyDef | null;
	/** Title slot only: the size of the worn copy (#1676), absent at the normal one. */
	titleSize?: TitleSizeView | null;
}

/** `PUT` / `DELETE /api/inventory/loadout/:preset/:slot` answer: the slot after the change. */
export interface LoadoutSlotResponse {
	slot: LoadoutSlotView;
}

export interface LoadoutResponse {
	activePreset: number;
	presets: { preset: number; slots: LoadoutSlotView[] }[];
	serverPresets?: Record<string, number>; // preset by server id (#169)
}

/** One loadout slot an item is worn in. */
export interface WornSlot {
	/** The slot's name ("Emote 3"). */
	label: string;
	preset: number; // 0 is Loadout A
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
	presets: { id: number; name: string }[]; // in the player's order (#2024)
}

export interface CollectionItem {
	available: boolean;
	/** What the copy in this place has (#1821); not on a private inventory. */
	copy?: ItemCopyView;
	image: string;
	itemId: string;
	name: string;
	owned: boolean;
	/** Left out when it was never theirs, and on a private inventory. */
	ownership?: ItemOwnership;
	quality: string;
	/**
	 * The entry with that copy, in your own book: `POST
	 * /api/inventory/collection/:id/take-out`. An entry from before #1821 used
	 * its copy up and has none.
	 */
	slotId?: string;
	/** The item's type when it plays a sound: its tile gets a play button. */
	soundType?: string;
}

export interface CollectionSection {
	count: number;
	items: CollectionItem[];
	key: string;
	note?: string;
	/** Needs no slotting: an Auto slot leaves the section out (#1821). */
	optional?: boolean;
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
	/** Weapons kept from MvM the player has or had (#1666); not in `total`. */
	weapons?: CollectionItem[];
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
	/** Sets of it crafted: the level of its badge (#207). */
	crafted?: number;
	id: number;
	owned: number;
	title: string;
	total: number;
}

/** An item with what the shown copy has besides it (./item-copy). */
export type ItemCopyDef = ItemDef & ItemCopyView;

export interface CraftReward {
	/** With the new copy's own fields when it is one copy. */
	item: ItemCopyDef;
	quantity: number;
	slot: number;
}

/** Most sets one auto craft (`POST /api/inventory/cards/craft-batch`) makes. */
export const CRAFT_BATCH_MAX = 20;

/** An item and how many of it (cards used or rewards made by an auto craft). */
export interface CraftBatchItem {
	/** With the new copy's own fields when it is one copy. */
	item: ItemCopyDef;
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
	bonus?: Omit<ChestResult, "bonus"> | null; // the second item of a Time Capsule (#935)
	/** Bonus Chemistry Set that dropped with this chest (rare), if any. */
	chemistrySet?: ItemDef | null;
	chestId: string;
	/** A Golden Key made the chest roll twice (#1050): `other` is the roll not kept. */
	goldenKey?: { other: ItemDef } | null;
	inventoryId: string;
	/** The new copy: the item with its level, effect and serial. */
	item: ItemCopyDef;
	/** The level the new copy rolled (null: the item has no level, #852). */
	level?: number | null;
	/** The effect of a title that came out Unusual (#1449), else null. */
	unusual?: UnusualEffectView | null;
	upgraded: boolean;
}

/**
 * `GET /api/inventory/chests/:id/reel`: filler tiles for the reel of one chest.
 * Only decoration: the result comes from `POST /api/inventory/chests/open`.
 */
export interface ChestReel {
	items: ItemDef[];
	/** Chance in percent of the next rarity (0 for chests with a fixed pool). */
	upgradeChancePct: number;
}

/**
 * Chests drawn per page of `GET /api/inventory/chests?limit=` and added by each
 * "Show more" of the Chests view. One account can hold thousands of them.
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
	{ ids: string[] } | { count: number; itemId?: string; skip?: number };

/**
 * `POST` and `DELETE /api/inventory/items/:id/paint` (#1357): the copy as it
 * is now (its `paint` set, replaced or gone) and a line for the toast.
 */
export interface PaintItemResult {
	item: InventoryRow;
	message: string;
}

/**
 * `POST` and `DELETE /api/inventory/items/:id/title-size` (#1676): the title
 * copy as it is now and a line for the toast.
 */
export type TitleSizeResult = PaintItemResult;

/**
 * `POST` and `DELETE /api/inventory/items/:id/custom-name` and
 * `/custom-description` (#1358): the copy as it is now and a line for the toast.
 */
export type ItemTagResult = PaintItemResult;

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
	/** The XP it paid; 0 when this item or this copy paid before (#1821). */
	reward: number;
}

/** `POST /api/inventory/collection/:id/take-out`. */
export interface TakeOutResult {
	/** Inventory id of the copy that is back. */
	id: string;
	item: ItemDef;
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
