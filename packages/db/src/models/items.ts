// Shared item contract (owned by the inventory package; other packages import
// these models but must not edit this file).
//
// Legacy tables: store_items (catalog), store_inventory (player backpack),
// bank (copies a game holds; the players' bank was retired 3 Dec 2026),
// store_loadout (equipped slots).
// SteamIDs are SteamID64 strings; owners are referenced by `userId`.
import { plainText } from "@hype/contracts/colour-codes";
import { ITEM_QUALITIES } from "@hype/contracts/items";
import type { InferSchemaType } from "mongoose";
import { Schema } from "mongoose";

import { legacyField, legacyPlugin } from "../lib/legacy";
import { defineModel } from "../lib/model";

const { ObjectId } = Schema.Types;

/** Item rarities in ascending order: the one list, from @hype/contracts/items. */
export { ITEM_QUALITIES, type ItemQuality } from "@hype/contracts/items";

/** Rank of a quality in ITEM_QUALITIES (-1 when unknown). */
export const qualityRank = (quality: string): number =>
	(ITEM_QUALITIES as readonly string[]).indexOf(quality);

/**
 * Legacy names embed in-game colour codes (#RRGGBB) and SQL-doubled quotes;
 * strip them for display. The one parser is `plainText`
 * (@hype/contracts/colour-codes): a code is "#" plus exactly 6 hex digits,
 * also when the letter it colours is a hex digit ("#3379852" reads "2").
 */
export const cleanItemName = (name: string): string => plainText(name).trim();

/** Upper-cased "QUALITY NAME" used for inventory search (legacy UPPER(CONCAT(...)) LIKE). */
export const itemSearchName = (quality: string, name: string): string =>
	`${quality} ${cleanItemName(name)}`.toUpperCase();

/* store_items → StoreItem ------------------------------------------------- */
const storeItemSchema = new Schema(
	{
		...legacyField, // item_id
		description: { default: "", type: String }, // item_desc
		featured: { default: false, type: Boolean }, // featured
		function: { default: "", type: String }, // item_function (Chest, Item_Gift<N>, ...)
		image: { default: "", type: String }, // item_image (relative asset path; 'random' special)
		isGiftable: { default: false, type: Boolean }, // is_giftable
		isMarketable: { default: false, type: Boolean }, // is_marketable
		isTradable: { default: false, type: Boolean }, // is_tradable
		loadoutSlot: { default: 0, type: Number }, // loadoutid (in-game slot id)
		/** Level range rolled at grant (0 and 0: no level; see itemLevelRange). */
		maxLevel: { default: 0, type: Number }, // item_maxlevel
		minLevel: { default: 0, type: Number }, // item_minlevel
		name: { required: true, type: String }, // item_name
		/**
		 * Base item of a rarity variant (TF2 style: one base item, one
		 * definition per rarity). null on base items and standalone items.
		 */
		parentId: { default: null, ref: "StoreItem", type: ObjectId },
		/** Price in the item's currency, integer cents for credits (legacy dollars × 100). */
		price: { default: 0, type: Number }, // item_price
		quality: { default: "Common", index: true, type: String }, // item_quality
		/** Set when staff retire the item: out of the shop, random drops and reward pickers; owned copies keep working. */
		retiredAt: { type: Date },
		/** Discount fraction 0..1 (legacy `sale`). Effective price = price × (1 − sale). */
		sale: { default: 0, max: 1, min: 0, type: Number }, // sale
		/** Derived: itemSearchName(quality, name). Maintained by the validate hook (save/create/insertMany); update queries must set it. */
		searchName: { default: "", type: String },
		sold: { default: 0, type: Number }, // sold
		type: { default: "Miscellaneous", type: String }, // item_type (prefix of {type,name})
		typeCustom: { default: "", type: String }, // item_type_custom
	},
	{ collection: "store_items", timestamps: true }
);
storeItemSchema.plugin(legacyPlugin);
storeItemSchema.index({ type: 1, name: 1 });
storeItemSchema.index({ function: 1 });
storeItemSchema.index({ name: 1, quality: 1 });
// Sort orders of the staff Items list (services/inventory/staff-items/queries.ts).
storeItemSchema.index({ name: 1, _id: 1 });
storeItemSchema.index({ createdAt: -1, _id: -1 });
storeItemSchema.index({ price: 1, _id: 1 });
storeItemSchema.index({ sold: -1, _id: 1 });
// Rarity variants of one base item (shop detail, Titanium grants, Chemistry
// Set crafts): one definition per base and rarity. Unique, so two concurrent
// "find or create the variant" calls can never make two
// (apps/server/src/services/inventory/variants.ts).
storeItemSchema.index(
	{ parentId: 1, quality: 1 },
	{
		name: "store_items_variant_unique",
		partialFilterExpression: { parentId: { $type: "objectId" } },
		unique: true,
	}
);
// "validate" runs for save(), create() and insertMany() (not for update queries).
storeItemSchema.pre("validate", function deriveSearchName() {
	this.searchName = itemSearchName(this.quality ?? "", this.name ?? "");
});
export const StoreItemModel = defineModel("StoreItem", storeItemSchema);
export type StoreItem = InferSchemaType<typeof storeItemSchema>;

/* store_inventory → InventoryItem ----------------------------------------- */
const inventoryItemSchema = new Schema(
	{
		...legacyField, // id
		favourite: { default: false, type: Boolean }, // favourite (protected from delete/sell)
		itemId: { ref: "StoreItem", required: true, type: ObjectId }, // item_id
		/**
		 * Item level, rolled once by the server at grant from the definition's
		 * minLevel..maxLevel (the item gateway's `createCopies`). Absent when the
		 * item has no level. Carried like the serial (ITEM_COPY_FIELDS).
		 */
		level: { max: 100, min: 1, type: Number },
		loadoutSlot: { default: null, type: Number }, // loadoutid (slot where equipped)
		/** Credits (cents) paid per unit when bought from the shop; caps the 60% buy-back. Absent for drops/legacy rows. */
		paidPrice: { min: 0, type: Number },
		quantity: { default: 1, min: 0, type: Number }, // item_quantity
		/**
		 * Permanent running number of this copy, the key of its ItemHistory.
		 * Carried through market snapshots, held rows and trades (ITEM_COPY_FIELDS).
		 * Absent on rows older than the history until their first move or the backfill.
		 */
		serial: { min: 1, type: Number },
		steamId: { type: String }, // steamid (denormalized)
		userId: { ref: "User", required: true, type: ObjectId }, // owner (prefix of {userId,…} indexes)
	},
	{ collection: "store_inventory", timestamps: true }
);
// A serial is in at most one inventory row (it leaves the collection while
// the copy is listed or a game holds it).
inventoryItemSchema.index(
	{ serial: 1 },
	{ partialFilterExpression: { serial: { $gt: 0 } }, unique: true }
);

/**
 * Per-copy data that stays with a copy wherever it goes. THE one place: a new
 * per-copy attribute (an item level, a parent) is added to these lists (and
 * to the BankItem schema) and every hop carries it; the hops themselves are
 * only in apps/server/src/services/inventory/item-gateway*.ts.
 */
/** Kept in a market listing snapshot and given to the buyer or back to the seller. */
export const ITEM_COPY_FIELDS = [
	"legacyId",
	"level",
	// The shop price paid stays with the copy: listing and unlisting must not
	// lift the 60% buy-back cap.
	"paidPrice",
	"quantity",
	"serial",
] as const;
/** Carried onto the held row when a game takes a copy, and back onto the inventory row. */
export const BANK_COPY_FIELDS = ["level", "paidPrice", "serial"] as const;
export type ItemCopyField = (typeof ITEM_COPY_FIELDS)[number];
// {userId, itemId} lookups; the trailing _id lets the inventory list count
// copies per definition from the index alone and page one definition's copies
// in _id order (services/inventory/queries.ts).
inventoryItemSchema.index({ userId: 1, itemId: 1, _id: -1 });
inventoryItemSchema.index({ userId: 1, _id: -1 });
// Staff Items list: copies and owners per definition, counted from the index.
inventoryItemSchema.index({ itemId: 1, userId: 1, quantity: 1 });
// Same for the quick sell/delete views (favourite: false) and favourite lookups.
inventoryItemSchema.index({ userId: 1, favourite: 1, itemId: 1, _id: -1 });
inventoryItemSchema.plugin(legacyPlugin);
export const InventoryItemModel = defineModel(
	"InventoryItem",
	inventoryItemSchema
);
export type InventoryItem = InferSchemaType<typeof inventoryItemSchema>;

/* bank → BankItem: a copy a coinflip, the jackpot, the lottery, a giveaway  */
/* or a mystery box holds. The players' bank was retired (3 Dec 2026): a row  */
/* is made when a game takes an inventory item (`locked`, `lockRef`) and is   */
/* closed (`deleted`) when the copy goes to an inventory. Names are kept      */
/* because finished rounds and the legacy import point at this collection.    */
const bankItemSchema = new Schema(
	{
		...legacyField, // id (legacy *_item.id_of_item → bank.id)
		deleted: { default: false, type: Boolean }, // deleted (the copy left this row)
		depositedAt: { default: () => new Date(), type: Date }, // date (unix ts)
		itemId: { ref: "StoreItem", required: true, type: ObjectId }, // item_id
		/** InventoryItem.level, carried while the copy is held. */
		level: { max: 100, min: 1, type: Number },
		/** Set while a game, a giveaway, the lottery or a mystery box holds the copy. */
		locked: { default: false, type: Boolean }, // locked
		/** What holds the copy, e.g. { refType: 'Coinflip', refId }. */
		lockRef: {
			refId: { type: ObjectId },
			refType: { type: String },
		},
		/** InventoryItem.paidPrice, carried while the copy is held. */
		paidPrice: { min: 0, type: Number },
		/** InventoryItem.serial, carried while the copy is held (closed rows keep it). */
		serial: { min: 1, type: Number },
		/** _id of the InventoryItem it was taken from; re-used when it goes back to its owner (legacy id_of_item semantics). */
		sourceInventoryItemId: { type: ObjectId }, // id_of_item (resolved)
		sourceInventoryLegacyId: { type: Number }, // id_of_item (original store_inventory.id)
		steamId: { type: String }, // steamid (denormalized)
		userId: { ref: "User", required: true, type: ObjectId }, // current owner (prefix of {userId,locked,deleted})
		withdrawnAt: { type: Date }, // set when the copy went to an inventory (row closed)
	},
	{ collection: "bank", timestamps: true }
);
bankItemSchema.index({ userId: 1, locked: 1, deleted: 1 });
// Release or award by holder (the item gateway's returnHeld / awardHeld
// filter { locked: true, lockRef.refId, lockRef.refType }); only held rows.
bankItemSchema.index(
	{ "lockRef.refId": 1, "lockRef.refType": 1 },
	{ partialFilterExpression: { locked: true } }
);
// Where a serial is now: its held row that is still open.
bankItemSchema.index(
	{ serial: 1, deleted: 1 },
	{ partialFilterExpression: { serial: { $gt: 0 } } }
);
// Staff Item Editor: copies of one definition a game holds. Not a bare
// {itemId} key: the datamodel review dropped the unused single-field item
// indexes (datamodel-plans-indexes.test.ts); this one leads with itemId like
// the inventory's Staff Items index.
bankItemSchema.index(
	{ itemId: 1, userId: 1 },
	{ partialFilterExpression: { deleted: false } }
);
// Rows the old bank left behind (held by nothing): the `return-banked-items`
// job moves them to their owners' inventories, oldest first. Empty afterwards.
bankItemSchema.index(
	{ locked: 1, _id: 1 },
	{
		name: "bank_left_behind",
		partialFilterExpression: { deleted: false, locked: false },
	}
);
bankItemSchema.plugin(legacyPlugin);
export const BankItemModel = defineModel("BankItem", bankItemSchema);
export type BankItem = InferSchemaType<typeof bankItemSchema>;

/* store_loadout → LoadoutSlot --------------------------------------------- */
const loadoutSlotSchema = new Schema(
	{
		...legacyField, // id
		/** null = "random from favourites" (legacy item_id 0). */
		itemId: { default: null, ref: "StoreItem", type: ObjectId }, // item_id
		preset: { default: 0, max: 7, min: 0, type: Number }, // preset (A-H)
		slot: { required: true, type: Number }, // loadoutid (1-60; 60 = name tag after the name)
		steamId: { type: String }, // steamid
		userId: { ref: "User", required: true, type: ObjectId },
	},
	{ collection: "store_loadout", timestamps: true }
);
loadoutSlotSchema.index({ userId: 1, preset: 1, slot: 1 }, { unique: true });
loadoutSlotSchema.plugin(legacyPlugin);
export const LoadoutSlotModel = defineModel("LoadoutSlot", loadoutSlotSchema);
export type LoadoutSlot = InferSchemaType<typeof loadoutSlotSchema>;

/* store_favourites → StoreFavourite (shop items a player starred) --------- */
const storeFavouriteSchema = new Schema(
	{
		itemId: { ref: "StoreItem", required: true, type: ObjectId },
		userId: { ref: "User", required: true, type: ObjectId },
	},
	{ collection: "store_favourites", timestamps: true }
);
// One star per player and item: a repeated favourite is a no-op upsert.
storeFavouriteSchema.index({ userId: 1, itemId: 1 }, { unique: true });
storeFavouriteSchema.index({ userId: 1, createdAt: -1 });
export const StoreFavouriteModel = defineModel(
	"StoreFavourite",
	storeFavouriteSchema
);
export type StoreFavourite = InferSchemaType<typeof storeFavouriteSchema>;
