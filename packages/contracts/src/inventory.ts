// Response shapes of /api/inventory/* shared by the server, web and native.
// The server builds these in apps/server/src/services/inventory; clients import
// the types from here (never from apps/server).
import type { ItemLevelRange } from "./item-schema";
import type { PageResult } from "./pagination";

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
	id: string;
	/** This copy's level, rolled by the server at grant (null: no level). */
	level?: number | null;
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

export interface InventoryPage extends PageResult<InventoryRow> {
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
		preview: boolean;
		primary: "open" | "use" | "in-game" | null;
		sellable: boolean;
		sellPrice: number;
	} | null;
	item: InventoryRow;
	owner: InventoryOwner;
	/** Serial of this copy (links to `/item/<serial>`); null until the history has seen it. */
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

export interface CardSeries {
	cards: (ItemDef & { count: number; fullImage: string })[];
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

export interface ChestResult {
	/** Bonus Chemistry Set that dropped with this chest (rare), if any. */
	chemistrySet?: ItemDef | null;
	chestId: string;
	inventoryId: string;
	item: ItemDef;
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
 * "Show more" on /arcade/chests. One account can hold thousands of chests.
 */
export const CHEST_PAGE_SIZE = 120;

/** `GET /api/inventory/chests`: one page of the caller's unopened chests. */
export type ChestList = PageResult<InventoryRow>;

/**
 * `POST /api/inventory/chests/open`: the chests to open, either by id or as
 * "the next `count` in list order after the first `skip`" (bulk Unbox).
 */
export type ChestOpenRequest =
	| { ids: string[] }
	| { count: number; skip?: number };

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

export interface OpenChestsResponse {
	errors: { code: string; id: string; message: string }[];
	results: ChestResult[];
}

export interface TitaniumGrant {
	created: boolean;
	inventoryId: string;
	item: ItemDef;
}
