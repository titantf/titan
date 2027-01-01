// Shared item contract of the inventory package: others import it, never edit it.
//
// Legacy tables: store_items (catalog), store_inventory (player backpack),
// bank (copies a game holds; the players' bank was retired 3 Dec 2026),
// store_loadout (equipped slots).
// SteamIDs are SteamID64 strings; owners are referenced by `userId`.
import { normalizeItemDescription } from "@hype/contracts/item-description";
import { ITEM_QUALITIES } from "@hype/contracts/items";
import { LAYER_MAX } from "@hype/contracts/loadout-presets";
import { type InferSchemaType, Schema } from "mongoose";

import { legacyField, legacyPlugin } from "../lib/legacy";
import { defineModel } from "../lib/model";
import { indexMarkedCopies } from "./inventory-indexes";
import { itemBountyHeadSchema } from "./item-bounty-head";
import {
	itemOriginSchema,
	itemPaintSchema,
	itemTitleSizeSchema,
	itemWrapSchema,
} from "./item-copy-parts";
import { itemSearchName } from "./item-names";
import { itemPetSchema } from "./item-pet";
import { itemTagFields, OWN_FIELDS, strangePlugin } from "./item-tags";
import { keptWeaponSchema } from "./kept-weapon";
import { shopCurrencyFields } from "./shop-paid";

const { ObjectId } = Schema.Types;

/** Item rarities in ascending order: the one list, from @hype/contracts/items. */
export { ITEM_QUALITIES, type ItemQuality } from "@hype/contracts/items";
export {
	itemOriginSchema,
	itemPaintSchema,
	itemTitleSizeSchema,
	itemWrapSchema,
} from "./item-copy-parts";

/** Rank of a quality in ITEM_QUALITIES (-1 when unknown). */
export const qualityRank = (quality: string): number =>
	(ITEM_QUALITIES as readonly string[]).indexOf(quality);

/* store_items → StoreItem ------------------------------------------------- */
const storeItemSchema = new Schema(
	{
		...legacyField, // item_id
		...shopCurrencyFields, // #233
		// item_desc. Every write stores LF line breaks, by the one normaliser (#1257).
		description: {
			default: "",
			set: (value: unknown) =>
				typeof value === "string" ? normalizeItemDescription(value) : value,
			type: String,
		},
		/** A rarity variant enchanting made (#298): never in a drop pool or the shop. Absent on every other item. */
		enchanted: { type: Boolean },
		failChance: { default: 0, max: 100, min: 0, type: Number }, // percent of uses that fail (contracts/item-fail-chance, #310)
		featured: { default: false, type: Boolean }, // featured
		function: { default: "", type: String }, // item_function (Chest, Item_Gift<N>, ...)
		image: { default: "", type: String }, // item_image (relative asset path; 'random' special)
		// Enforced (#530, services/market/tradable.ts): only `false` refuses.
		isGiftable: { default: true, type: Boolean }, // is_giftable
		isMarketable: { default: true, type: Boolean }, // is_marketable
		isTradable: { default: true, type: Boolean }, // is_tradable
		/** Copies sold while `shopLimit` is set, counted in the purchase itself (commerce/sale-rules.ts). */
		limitSold: { default: 0, type: Number },
		/** When staff last started a limit and `limitSold` went back to 0: an older order gives it no copies back. */
		limitStartedAt: { type: Date },
		loadoutSlot: { default: 0, type: Number }, // loadoutid (in-game slot id)
		/** Level range rolled at grant (0 and 0: no level; see itemLevelRange). */
		maxLevel: { default: 0, type: Number }, // item_maxlevel
		/** Medals as items (#769): the medal id (`@hype/contracts/medal-items`, "career-0-1"...). Unset on every other item. Unique where set. */
		medalKey: { type: String },
		minLevel: { default: 0, type: Number }, // item_minlevel
		name: { required: true, type: String }, // item_name
		/**
		 * Base item of a rarity variant (TF2 style: one base item, one
		 * definition per rarity). null on base items and standalone items.
		 */
		parentId: { default: null, ref: "StoreItem", type: ObjectId },
		/** Pets (#1608): "<species>:<rarity>", one definition for both. Unset on every other item. Unique where set. */
		petKey: { type: String },
		/** Only players with Titan+ can buy it (#1811). */
		plusOnly: { default: false, type: Boolean },
		/** Price in the item's currency, integer cents for credits (legacy dollars × 100). */
		price: { default: 0, type: Number }, // item_price
		quality: { default: "Common", index: true, type: String }, // item_quality
		/** Set when staff retire the item: out of the shop, random drops and reward pickers; owned copies keep working. */
		retiredAt: { type: Date },
		/** Discount fraction 0..1 (legacy `sale`). Effective price = price × (1 − sale). */
		sale: { default: 0, max: 1, min: 0, type: Number }, // sale
		saleEndsAt: { default: 0, type: Number }, // epoch ms the shop sells it until (#1811); 0: no end
		saleStartsAt: { default: 0, type: Number }, // epoch ms it sells it from (#312, commerce/sale-window.ts); 0: at once
		/** Derived: itemSearchName(quality, name, function). Maintained by the validate hook (save/create/insertMany); update queries must set it, and services/inventory/item-search-names.ts mends what is out of date. */
		searchName: { default: "", type: String },
		/** Most copies the shop ever sells (#1811), counted in `limitSold`; 0: no limit. */
		shopLimit: { default: 0, type: Number },
		sold: { default: 0, type: Number }, // sold
		/** Titles the site hands out (#945): the registry key (`@hype/contracts/title-keys`, "role.admin"...). Unset on every other item. Unique where set. */
		titleKey: { type: String },
		type: { default: "Miscellaneous", type: String }, // item_type (prefix of {type,name})
		typeCustom: { default: "", type: String }, // item_type_custom
		/**
		 * Weapons kept from MvM robots, giants and Legends (#1348): the key
		 * `<source>:<defindex>:<title>:<rarity>` of the weapon ("giant:15:Giant
		 * Heavy's Minigun:Epic"), one definition per kept weapon name and
		 * rarity (#1656). Unset on every other item. Unique where set.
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
// One definition per pet species and rarity (services/inventory/pets/pet-def.ts).
storeItemSchema.index(
	{ petKey: 1 },
	{
		name: "store_items_pet_key_unique",
		partialFilterExpression: { petKey: { $type: "string" } },
		unique: true,
	}
);
// "validate" runs for save(), create() and insertMany() (not for update queries).
storeItemSchema.pre("validate", function deriveSearchName() {
	this.searchName = itemSearchName(
		this.quality ?? "",
		this.name ?? "",
		this.function
	);
});
export const StoreItemModel = defineModel("StoreItem", storeItemSchema);
export type StoreItem = InferSchemaType<typeof storeItemSchema>;

/* store_inventory → InventoryItem ----------------------------------------- */
const inventoryItemSchema = new Schema(
	{
		...legacyField, // id
		/** The head of a collected bounty (itemBountyHeadSchema, #52); absent otherwise. */
		bountyHead: { default: undefined, type: itemBountyHeadSchema },
		...itemTagFields, // customName, customText, strange (#1358)
		favourite: { default: false, type: Boolean }, // favourite (protected from delete/sell)
		heldUntil: { type: Date }, // #483: bought with real money or new gems, cannot leave its owner before this
		itemId: { ref: "StoreItem", required: true, type: ObjectId }, // item_id
		/**
		 * Item level, rolled by the server at grant from the definition's
		 * minLevel..maxLevel (the item gateway's `createCopies`). Absent when the
		 * item has no level. Carried like the serial (ITEM_COPY_FIELDS).
		 */
		level: { max: 100, min: 1, type: Number },
		/** XP inside the level, earned while equipped (#300, @hype/contracts/item-xp). */
		levelXp: { min: 0, type: Number },
		loadoutSlot: { default: null, type: Number }, // loadoutid (slot where equipped)
		/**
		 * The pet of the same owner a Pet Title is on (#1949); absent on none. Like
		 * `unseen` not in ITEM_COPY_FIELDS: a title that changes hands comes off.
		 */
		onPet: { ref: "InventoryItem", type: ObjectId },
		opensAt: { type: Date }, // when a Time Capsule opens (#935); goes with the copy
		/** Gift, giveaway prize or staff grant (itemOriginSchema); absent otherwise. */
		origin: { default: undefined, type: itemOriginSchema },
		/** Credits (cents) paid per unit when bought from the shop; caps the 60% buy-back. Absent for drops/legacy rows. */
		paidPrice: { min: 0, type: Number },
		/** A Paint Can's colour (itemPaintSchema, #1357); absent when unpainted. */
		paint: { default: undefined, type: itemPaintSchema },
		/** What makes a pet this one (itemPetSchema, #1608); absent on every other copy. */
		pet: { default: undefined, type: itemPetSchema },
		quantity: { default: 1, min: 0, type: Number }, // item_quantity
		/**
		 * Permanent running number of this copy, the key of its ItemHistory.
		 * Carried through market snapshots, held rows and trades (ITEM_COPY_FIELDS).
		 * Absent on rows older than the history until their first move or the backfill.
		 */
		serial: { min: 1, type: Number },
		/** True on a Shiny copy (#313): looks only. Rolled once by the item gateway (services/inventory/shiny.ts), absent on any other copy and carried like the serial. */
		shiny: { type: Boolean },
		steamId: { type: String }, // steamid (denormalized)
		/** A resized title's size (itemTitleSizeSchema, #1676); absent at the normal size. */
		titleSize: { default: undefined, type: itemTitleSizeSchema },
		/**
		 * The styles its owner picked (#1678), ids of ITEM_STYLES
		 * (@hype/contracts/item-styles); absent for the default look. Set only by
		 * services/inventory/item-styles.ts and carried like the paint. The level a
		 * style shows is read live and never stored here.
		 */
		styles: { default: undefined, type: [String] },
		/**
		 * True while its owner has not looked at this copy since it came to them
		 * (#226); absent once seen. It belongs to the owner, not to the copy, so
		 * it is not in ITEM_COPY_FIELDS: the item gateway sets it on arrival.
		 */
		unseen: { type: Boolean },
		/** TF2 Unusual effect id of a title or a pet (contracts/unusual-effects.ts, #1449, #1949); absent on a normal copy. Carried like the serial. */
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
	...OWN_FIELDS, // ./item-tags.ts (#1358)
	"legacyId",
	"level",
	"levelXp",
	"opensAt",
	// A gift stays a gift wherever the copy goes (#1053).
	"origin",
	// The shop price paid stays with the copy: listing and unlisting must not
	// lift the 60% buy-back cap.
	"paidPrice",
	// A painted name tag or title keeps its colour (#1357).
	"paint",
	// A pet keeps its genes, name, level and food (#1608).
	"pet",
	"quantity",
	"serial",
	// A Shiny copy stays Shiny (#313).
	"shiny",
	// The look its owner picked goes with the copy (#1678).
	"styles",
	// A resized title keeps its size (#1676).
	"titleSize",
	// An Unusual title keeps its effect (#1449).
	"unusual",
	// A kept MvM weapon keeps its exact stats (#1348).
	"weapon",
	// A Gift Wrap present stays wrapped until its owner unwraps it (#1351).
	"wrap",
] as const;
/** Carried onto the held row when a game takes a copy, and back onto the inventory row. */
export const BANK_COPY_FIELDS = [
	...OWN_FIELDS,
	"level",
	"levelXp",
	"opensAt",
	"origin",
	"paidPrice",
	"paint",
	"pet",
	"serial",
	"shiny",
	"styles",
	"titleSize",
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
// The last three fields answer without reading the copies: quick sell asks what
// one cost (#4271), a net worth (services/game/economy/reads.ts) and the casino
// picker its quantity. services/game/items/backpack-rows.ts names this index.
inventoryItemSchema.index({
	userId: 1,
	favourite: 1,
	itemId: 1,
	_id: -1,
	paidPrice: 1,
	noResale: 1,
	quantity: 1,
});
indexMarkedCopies(inventoryItemSchema);
inventoryItemSchema.plugin(legacyPlugin);
inventoryItemSchema.plugin(strangePlugin);
export const InventoryItemModel = defineModel(
	"InventoryItem",
	inventoryItemSchema
);
export type InventoryItem = InferSchemaType<typeof inventoryItemSchema>;

/* bank → BankItem: a copy a game, a giveaway, a mystery box or its owner's   */
/* collection book (#1821) holds. The players' bank was retired (3 Dec 2026): */
/* a row is made when an inventory item is taken (`locked`, `lockRef`) and is */
/* closed (`deleted`) when the copy goes to an inventory. Names are kept      */
/* because finished rounds and the legacy import point at this collection.    */
const bankItemSchema = new Schema(
	{
		...legacyField, // id (legacy *_item.id_of_item → bank.id)
		...itemTagFields, // InventoryItem's, carried while the copy is held (#1358)
		deleted: { default: false, type: Boolean }, // deleted (the copy left this row)
		depositedAt: { default: () => new Date(), type: Date }, // date (unix ts)
		favourite: { type: Boolean }, // InventoryItem.favourite, carried while the copy is in the book (#1821)
		heldUntil: { type: Date }, // InventoryItem.heldUntil (#483), carried while the copy is in the book
		itemId: { ref: "StoreItem", required: true, type: ObjectId }, // item_id
		/** InventoryItem.level, carried while the copy is held. */
		level: { max: 100, min: 1, type: Number },
		levelXp: { min: 0, type: Number }, // InventoryItem.levelXp, carried with it (#300)
		/** Set while a game, a giveaway, a mystery box or the book holds the copy. */
		locked: { default: false, type: Boolean }, // locked
		/** What holds the copy, e.g. { refType: 'Coinflip', refId }. */
		lockRef: {
			refId: { type: ObjectId },
			refType: { type: String },
		},
		opensAt: { type: Date }, // InventoryItem.opensAt, carried with it (#935)
		/** InventoryItem.origin, carried while the copy is held. */
		origin: { default: undefined, type: itemOriginSchema },
		/** InventoryItem.paidPrice, carried while the copy is held. */
		paidPrice: { min: 0, type: Number },
		/** InventoryItem.paint, carried while the copy is held (#1357). */
		paint: { default: undefined, type: itemPaintSchema },
		/** InventoryItem.pet, carried while the copy is held (#1608). */
		pet: { default: undefined, type: itemPetSchema },
		/** InventoryItem.serial, carried while the copy is held (closed rows keep it). */
		serial: { min: 1, type: Number },
		/** InventoryItem.shiny, carried while the copy is held (#313). */
		shiny: { type: Boolean },
		/** _id of the InventoryItem it was taken from; re-used when it goes back to its owner (legacy id_of_item semantics). */
		sourceInventoryItemId: { type: ObjectId }, // id_of_item (resolved)
		sourceInventoryLegacyId: { type: Number }, // id_of_item (original store_inventory.id)
		steamId: { type: String }, // steamid (denormalized)
		/** InventoryItem.styles, carried while the copy is held (#1678). */
		styles: { default: undefined, type: [String] },
		/** InventoryItem.titleSize, carried while the copy is held (#1676). */
		titleSize: { default: undefined, type: itemTitleSizeSchema },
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
		/** When the player chose it: an older change that arrives late is ignored. */
		chosenAt: { type: Date },
		/** The copy that was picked (#1349, #1621); absent on random and older slots. */
		inventoryId: { ref: "InventoryItem", type: ObjectId },
		/** null = "random from favourites" (legacy item_id 0). */
		itemId: { default: null, ref: "StoreItem", type: ObjectId }, // item_id
		/** The preset, or the layer of one class of it (#2024). */
		preset: { default: 0, max: LAYER_MAX, min: 0, type: Number }, // preset
		slot: { required: true, type: Number }, // loadoutid (1-77; 60 = name tag after the name, 77 = title; 200-226 = weapons, @hype/contracts/weapon-loadout)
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

/* store_favourites → StoreFavourite (the wishlist; was shop favourites) ---- */
const storeFavouriteSchema = new Schema(
	{
		itemId: { ref: "StoreItem", required: true, type: ObjectId },
		note: { type: String }, // (new) the player's short note, such as "any level" (#4987)
		position: { type: Number }, // (new) place in the player's own order; without one it is on top (#4987)
		userId: { ref: "User", required: true, type: ObjectId },
	},
	{ collection: "store_favourites", timestamps: true }
);
// One star per player and item: a repeated favourite is a no-op upsert.
storeFavouriteSchema.index({ userId: 1, itemId: 1 }, { unique: true });
storeFavouriteSchema.index({ userId: 1, createdAt: -1 });
// Who wishes for an item the shop has news about (#4987).
storeFavouriteSchema.index({ itemId: 1 });
export const StoreFavouriteModel = defineModel(
	"StoreFavourite",
	storeFavouriteSchema
);
export type StoreFavourite = InferSchemaType<typeof storeFavouriteSchema>;
