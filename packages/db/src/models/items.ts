// Shared item contract (owned by the inventory package; other packages import
// these models but must not edit this file).
//
// Legacy tables: store_items (catalog), store_inventory (player backpack),
// bank (copies a game holds; the players' bank was retired 3 Dec 2026),
// store_loadout (equipped slots).
// SteamIDs are SteamID64 strings; owners are referenced by `userId`.
import { plainText } from "@hype/contracts/colour-codes";
import { normalizeItemDescription } from "@hype/contracts/item-description";
import { ITEM_GIFT_KINDS, ITEM_GIFT_VIAS } from "@hype/contracts/item-origin";
import { ITEM_QUALITIES } from "@hype/contracts/items";
import { type InferSchemaType, Schema } from "mongoose";

import { legacyField, legacyPlugin } from "../lib/legacy";
import { defineModel } from "../lib/model";
import { itemBountyHeadSchema } from "./item-bounty-head";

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
		// item_desc. Stored with LF line breaks once (#1257): every write
		// (create, save, $set) goes through the one normaliser.
		description: {
			default: "",
			set: (value: unknown) =>
				typeof value === "string" ? normalizeItemDescription(value) : value,
			type: String,
		},
		featured: { default: false, type: Boolean }, // featured
		function: { default: "", type: String }, // item_function (Chest, Item_Gift<N>, ...)
		image: { default: "", type: String }, // item_image (relative asset path; 'random' special)
		isGiftable: { default: false, type: Boolean }, // is_giftable
		isMarketable: { default: false, type: Boolean }, // is_marketable
		isTradable: { default: false, type: Boolean }, // is_tradable
		loadoutSlot: { default: 0, type: Number }, // loadoutid (in-game slot id)
		/** Level range rolled at grant (0 and 0: no level; see itemLevelRange). */
		maxLevel: { default: 0, type: Number }, // item_maxlevel
		/**
		 * Medals as items (#769): the medal id of the medal collection
		 * (`@hype/contracts/medal-items`, "career-0-1", "donor-3"...). Unset on
		 * every other item. Unique where set.
		 */
		medalKey: { type: String },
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
		/**
		 * Titles the site hands out (#945): the registry key of the title,
		 * `@hype/contracts/title-keys` ("role.admin", "donor.3"...). Unset on
		 * every other item. Unique where set.
		 */
		titleKey: { type: String },
		type: { default: "Miscellaneous", type: String }, // item_type (prefix of {type,name})
		typeCustom: { default: "", type: String }, // item_type_custom
		/**
		 * Weapons kept from MvM robots, giants and Legends (#1348): the key
		 * `<source>:<defindex>:<title>` of the weapon ("giant:15:Giant Heavy's
		 * Minigun"), one definition per kept weapon name. Unset on every other
		 * item. Unique where set.
		 */
		weaponKey: { type: String },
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
// In-game shop catalog (services/game/store/catalog.ts): the `catalog` section
// rev is the newest `updatedAt`, and `GET /catalog?since=` pages the items
// changed since a rev. Without it both scan every store item.
storeItemSchema.index({ updatedAt: -1 });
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
// One definition per title key (services/titles/grants.ts finds it by key).
// Partial on strings, like a sparse unique index but also safe for null.
storeItemSchema.index(
	{ titleKey: 1 },
	{
		name: "store_items_title_key_unique",
		partialFilterExpression: { titleKey: { $type: "string" } },
		unique: true,
	}
);
// One definition per medal (services/medals/items.ts finds it by medal id).
storeItemSchema.index(
	{ medalKey: 1 },
	{
		name: "store_items_medal_key_unique",
		partialFilterExpression: { medalKey: { $type: "string" } },
		unique: true,
	}
);
// One definition per kept weapon (apps/server services/game/items/weapons.ts
// finds or creates it by key).
storeItemSchema.index(
	{ weaponKey: 1 },
	{
		name: "store_items_weapon_key_unique",
		partialFilterExpression: { weaponKey: { $type: "string" } },
		unique: true,
	}
);
// "validate" runs for save(), create() and insertMany() (not for update queries).
storeItemSchema.pre("validate", function deriveSearchName() {
	this.searchName = itemSearchName(this.quality ?? "", this.name ?? "");
});
export const StoreItemModel = defineModel("StoreItem", storeItemSchema);
export type StoreItem = InferSchemaType<typeof storeItemSchema>;

/**
 * How a copy reached its owner when somebody gave it (#1053): a gift (shop
 * Gift button, Secret Santa, birthday gift), a giveaway prize or a staff
 * grant. Written by the item gateway when the copy is given and carried like
 * the serial (ITEM_COPY_FIELDS, BANK_COPY_FIELDS, parcels), so a traded copy
 * keeps it. Absent on every other copy.
 */
export const itemOriginSchema = new Schema(
	{
		at: { required: true, type: Date },
		/** The buyer of a shop gift, the Santa, the birthday sender, the giveaway host, the staff member. */
		giverId: { ref: "User", type: ObjectId },
		kind: { enum: ITEM_GIFT_KINDS, required: true, type: String },
		via: { enum: ITEM_GIFT_VIAS, type: String },
	},
	{ _id: false }
);

/** Where a kept weapon came from (`KEPT_WEAPON_SOURCES`, @hype/game-contract items-weapons). */
const KEPT_WEAPON_SOURCES = ["robot", "giant", "legend"] as const;

const keptWeaponAttrSchema = new Schema(
	{
		/** TF2 attribute definition index. */
		id: { max: 65_535, min: 1, required: true, type: Number },
		value: { required: true, type: Number },
	},
	{ _id: false }
);

/**
 * A weapon kept from an MvM robot, giant robot or Legend (#1348), exactly as
 * it dropped: the shape of `KeptWeapon` (@hype/game-contract items-weapons).
 * Per-copy data, carried like the serial (ITEM_COPY_FIELDS, BANK_COPY_FIELDS,
 * parcels), so two copies of one kept weapon name keep their own stats. The
 * game server builds the weapon from it. Absent on every other copy.
 */
export const keptWeaponSchema = new Schema(
	{
		/** Every item attribute of the dropped weapon with its exact value. */
		attrs: { default: [], type: [keptWeaponAttrSchema] },
		/** TF2 class (TFClassType 1..9). */
		classType: { max: 9, min: 1, required: true, type: Number },
		/** TF2 item definition index. */
		defindex: { max: 65_535, min: 0, required: true, type: Number },
		/** Durability left (#1599), absent = full; only goes down (`items.weapon.wear`). Never set on a Legend's weapon. */
		durability: { min: 0, type: Number },
		/** Weapon entity class for `classType` ("tf_weapon_minigun"). */
		entityClass: { required: true, type: String },
		/** Durability when fresh; absent = its source's (@hype/contracts/weapon-wear). */
		maxDurability: { min: 1, type: Number },
		/** Size it is drawn at (a giant's weapon is bigger); absent = 1. */
		scale: { max: 3, min: 1, type: Number },
		/** Weapon slot it replaces: 0 primary, 1 secondary, 2 melee. */
		slot: { max: 2, min: 0, required: true, type: Number },
		source: { enum: KEPT_WEAPON_SOURCES, required: true, type: String },
		/** Plain-text name ("Giant Heavy's Minigun"), the definition's name. */
		title: { required: true, type: String },
	},
	{ _id: false }
);

/**
 * A copy wrapped with a Gift Wrap (#1351): a present until its owner
 * unwraps it. Set and cleared only by services/inventory/gift-wrap.ts and
 * carried like the origin (ITEM_COPY_FIELDS, BANK_COPY_FIELDS), so a traded
 * present stays a present. Absent on every other copy.
 */
export const itemWrapSchema = new Schema(
	{
		at: { required: true, type: Date },
		/** Who wrapped it: the "Gifted by" name once someone else unwraps it. */
		by: { ref: "User", required: true, type: ObjectId },
	},
	{ _id: false }
);

/**
 * A name tag or title copy recoloured with a Paint Can (#1357): the can's
 * key (`PAINT_CANS` key or "custom", @hype/contracts/item-paint) and the
 * colour spec it painted ("RRGGBB" or a #1343 gradient spec). Set, replaced
 * and cleared only by services/inventory/paint.ts and carried like the origin
 * (ITEM_COPY_FIELDS, BANK_COPY_FIELDS), so a traded copy keeps its paint.
 * Absent on every other copy.
 */
export const itemPaintSchema = new Schema(
	{
		at: { required: true, type: Date },
		key: { required: true, type: String },
		spec: { required: true, type: String },
	},
	{ _id: false }
);

/* store_inventory → InventoryItem ----------------------------------------- */
const inventoryItemSchema = new Schema(
	{
		...legacyField, // id
		/** The head of a collected bounty (itemBountyHeadSchema, #52); absent otherwise. */
		bountyHead: { default: undefined, type: itemBountyHeadSchema },
		favourite: { default: false, type: Boolean }, // favourite (protected from delete/sell)
		itemId: { ref: "StoreItem", required: true, type: ObjectId }, // item_id
		/**
		 * Item level, rolled once by the server at grant from the definition's
		 * minLevel..maxLevel (the item gateway's `createCopies`). Absent when the
		 * item has no level. Carried like the serial (ITEM_COPY_FIELDS).
		 */
		level: { max: 100, min: 1, type: Number },
		loadoutSlot: { default: null, type: Number }, // loadoutid (slot where equipped)
		/** Gift, giveaway prize or staff grant (itemOriginSchema); absent otherwise. */
		origin: { default: undefined, type: itemOriginSchema },
		/** Credits (cents) paid per unit when bought from the shop; caps the 60% buy-back. Absent for drops/legacy rows. */
		paidPrice: { min: 0, type: Number },
		/** A Paint Can's colour (itemPaintSchema, #1357); absent when unpainted. */
		paint: { default: undefined, type: itemPaintSchema },
		quantity: { default: 1, min: 0, type: Number }, // item_quantity
		/**
		 * Permanent running number of this copy, the key of its ItemHistory.
		 * Carried through market snapshots, held rows and trades (ITEM_COPY_FIELDS).
		 * Absent on rows older than the history until their first move or the backfill.
		 */
		serial: { min: 1, type: Number },
		steamId: { type: String }, // steamid (denormalized)
		/**
		 * True while its owner has not looked at this copy since it came to them
		 * (#226); absent once seen. It belongs to the owner, not to the copy, so
		 * it is not in ITEM_COPY_FIELDS: the item gateway sets it on arrival.
		 */
		unseen: { type: Boolean },
		/** TF2 Unusual effect id of a title (contracts/unusual-effects.ts, #1449); absent on a normal copy. Carried like the serial. */
		unusual: { min: 1, type: Number },
		userId: { ref: "User", required: true, type: ObjectId }, // owner (prefix of {userId,…} indexes)
		/** A kept MvM weapon (keptWeaponSchema, #1348); absent otherwise. Carried like the serial. */
		weapon: { default: undefined, type: keptWeaponSchema },
		/** A Gift Wrap present (itemWrapSchema, #1351); absent otherwise. */
		wrap: { default: undefined, type: itemWrapSchema },
	},
	{ collection: "store_inventory", timestamps: true }
);
// A serial is in at most one inventory row (it leaves the collection while
// the copy is listed or a game holds it).
inventoryItemSchema.index(
	{ serial: 1 },
	{ partialFilterExpression: { serial: { $gt: 0 } }, unique: true }
);
// A bounty claim gives one head, whoever gives it (the claim or the backfill).
inventoryItemSchema.index(
	{ "bountyHead.claimEventId": 1 },
	{
		partialFilterExpression: { "bountyHead.claimEventId": { $type: "string" } },
		unique: true,
	}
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
	// A gift stays a gift wherever the copy goes (#1053).
	"origin",
	// The shop price paid stays with the copy: listing and unlisting must not
	// lift the 60% buy-back cap.
	"paidPrice",
	// A painted name tag or title keeps its colour (#1357).
	"paint",
	"quantity",
	"serial",
	// An Unusual title keeps its effect (#1449).
	"unusual",
	// A kept MvM weapon keeps its exact stats (#1348).
	"weapon",
	// A Gift Wrap present stays wrapped until its owner unwraps it (#1351).
	"wrap",
] as const;
/** Carried onto the held row when a game takes a copy, and back onto the inventory row. */
export const BANK_COPY_FIELDS = [
	"level",
	"origin",
	"paidPrice",
	"paint",
	"serial",
	"unusual",
	"weapon",
	"wrap",
] as const;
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
// The new items of one player: their count (every /me) and the "new" filter.
inventoryItemSchema.index(
	{ userId: 1, unseen: 1, itemId: 1, _id: -1 },
	{ partialFilterExpression: { unseen: true } }
);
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
		/** InventoryItem.origin, carried while the copy is held. */
		origin: { default: undefined, type: itemOriginSchema },
		/** InventoryItem.paidPrice, carried while the copy is held. */
		paidPrice: { min: 0, type: Number },
		/** InventoryItem.paint, carried while the copy is held (#1357). */
		paint: { default: undefined, type: itemPaintSchema },
		/** InventoryItem.serial, carried while the copy is held (closed rows keep it). */
		serial: { min: 1, type: Number },
		/** _id of the InventoryItem it was taken from; re-used when it goes back to its owner (legacy id_of_item semantics). */
		sourceInventoryItemId: { type: ObjectId }, // id_of_item (resolved)
		sourceInventoryLegacyId: { type: Number }, // id_of_item (original store_inventory.id)
		steamId: { type: String }, // steamid (denormalized)
		/** InventoryItem.unusual, carried while the copy is held (#1449). */
		unusual: { min: 1, type: Number },
		userId: { ref: "User", required: true, type: ObjectId }, // current owner (prefix of {userId,locked,deleted})
		/** InventoryItem.weapon (a kept MvM weapon), carried while the copy is held. */
		weapon: { default: undefined, type: keptWeaponSchema },
		withdrawnAt: { type: Date }, // set when the copy went to an inventory (row closed)
		/** InventoryItem.wrap, carried while the copy is held (#1351). */
		wrap: { default: undefined, type: itemWrapSchema },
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
		/** The exact copy of a weapon pick (slots 100-126, #1349); absent on every other slot. */
		inventoryId: { ref: "InventoryItem", type: ObjectId },
		/** null = "random from favourites" (legacy item_id 0). */
		itemId: { default: null, ref: "StoreItem", type: ObjectId }, // item_id
		preset: { default: 0, max: 7, min: 0, type: Number }, // preset (A-H)
		slot: { required: true, type: Number }, // loadoutid (1-77; 60 = name tag after the name, 77 = title; 100-126 = weapons, @hype/contracts/weapon-loadout)
		steamId: { type: String }, // steamid
		userId: { ref: "User", required: true, type: ObjectId },
	},
	{ collection: "store_loadout", timestamps: true }
);
loadoutSlotSchema.index({ userId: 1, preset: 1, slot: 1 }, { unique: true });
// Every worn title at once (the title chip cache, apps/server
// services/titles/equipped.ts): only rows of the title slot, 77
// (@hype/contracts/player-titles TITLE_SLOT_ID).
loadoutSlotSchema.index(
	{ slot: 1, userId: 1 },
	{ partialFilterExpression: { slot: 77 } }
);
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
