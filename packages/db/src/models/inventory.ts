// Work package: inventory
//
// The shared item models (StoreItem, InventoryItem, BankItem, LoadoutSlot)
// live in ./items.ts (also owned by this package, imported by others).
// This file holds the remaining inventory models (Collection, FoundEntry) and the legacy
// table map for the migration tooling covering all five inventory tables.
// Cross-package item movements should go through
// apps/server/src/services/inventory (grantItems, holdItems, ...).
import {
	FOUND_METHODS,
	FOUND_REF_KINDS,
	FOUND_SURFACES,
} from "@hype/contracts/found";
import { type InferSchemaType, Schema } from "mongoose";

import { legacyField, legacyPlugin } from "../lib/legacy";
import { defineModel } from "../lib/model";

const { ObjectId } = Schema.Types;

/* -------------------------------------------------------------------------- */
/* Collection — legacy `collection` (items permanently slotted into the book). */
/* -------------------------------------------------------------------------- */
const collectionSlotSchema = new Schema(
	{
		...legacyField, // (legacy table has no PK; unused)
		createdAt: { default: () => new Date(), type: Date }, // date (unix ts)
		itemId: { ref: "StoreItem", required: true, type: ObjectId }, // item_id
		steamId: { required: true, type: String }, // steamid (Steam3 → SteamID64)
		userId: { ref: "User", required: true, type: ObjectId }, // steamid → owner
	},
	{ collection: "collection", versionKey: false }
);
collectionSlotSchema.plugin(legacyPlugin);
// One slot per item definition per user. Legacy had no duplicate check (XP
// farming); duplicates are collapsed on import.
// userId first: also serves the collection book's per-user counts and the
// `exists({ itemId, userId })` check.
collectionSlotSchema.index({ userId: 1, itemId: 1 }, { unique: true });

export const CollectionSlotModel = defineModel(
	"CollectionSlot",
	collectionSlotSchema
);
export type CollectionSlot = InferSchemaType<typeof collectionSlotSchema>;

/* -------------------------------------------------------------------------- */
/* FoundEntry — the found-items inbox (new, `@hype/contracts/found`).          */
/* -------------------------------------------------------------------------- */
/** Seen entries are kept this long (TTL), except permanent ones (derived awards). */
export const FOUND_SEEN_TTL_DAYS = 90;

/**
 * One item that reached a player, waiting to be shown once: on the website
 * or in game, whichever claims it first (`claimFound`, which sets `seenAt`,
 * `seenOn` and `claimId` together under a `seenAt: null` filter). The only
 * writer is `recordFound` (apps/server/src/services/inventory/found), inside
 * the transaction of the grant.
 */
const foundEntrySchema = new Schema(
	{
		/** The claim that marked it seen (one id per claim call). */
		claimId: { type: ObjectId },
		createdAt: { default: () => new Date(), type: Date },
		/** Gifts: who sent it (name kept as it was at the time). */
		from: {
			name: { type: String },
			userId: { ref: "User", type: ObjectId },
		},
		/** StoreItem shown in the window (null for flair). */
		itemId: { default: null, ref: "StoreItem", type: ObjectId },
		method: { enum: FOUND_METHODS, required: true, type: String },
		/** Derived awards are announced once, ever: never expired by the TTL. */
		permanent: { default: false, type: Boolean },
		ref: {
			/** Inventory row id or flair item id (a bank row id on entries from before 3 Dec 2026). */
			id: { required: true, type: String },
			kind: { enum: FOUND_REF_KINDS, required: true, type: String },
		},
		seenAt: { default: null, type: Date },
		seenOn: { default: null, enum: [...FOUND_SURFACES, null], type: String },
		steamId: { required: true, type: String },
		userId: { ref: "User", required: true, type: ObjectId },
	},
	{ collection: "found_entries", versionKey: false }
);
// Unseen list: { userId, seenAt: null } oldest first.
foundEntrySchema.index({ userId: 1, seenAt: 1, createdAt: 1, _id: 1 });
foundEntrySchema.index(
	{ claimId: 1 },
	{ partialFilterExpression: { claimId: { $exists: true } } }
);
// A grant retried in a transaction never makes two entries. Inventory rows and
// flair ids are never reused. Old entries of the kind `bank` are not unique
// (pots moved bank rows around); nothing writes that kind any more.
for (const kind of ["item", "flair"] as const) {
	foundEntrySchema.index(
		{ userId: 1, "ref.kind": 1, "ref.id": 1, method: 1 },
		{
			name: `found_unique_${kind}`,
			partialFilterExpression: { "ref.kind": kind },
			unique: true,
		}
	);
}
foundEntrySchema.index(
	{ seenAt: 1 },
	{
		expireAfterSeconds: FOUND_SEEN_TTL_DAYS * 86_400,
		name: "found_seen_ttl",
		partialFilterExpression: { permanent: false },
	}
);

export const FoundEntryModel = defineModel("FoundEntry", foundEntrySchema);
export type FoundEntry = InferSchemaType<typeof foundEntrySchema>;

/* -------------------------------------------------------------------------- */
/* ItemText: a player's own text for a blank text item (new).                  */
/* -------------------------------------------------------------------------- */
// Hud Title, Join, Join Team and Leave Message, Death Card, Spectator and Dead
// Tag and Gravestone Message items whose function has no text (`#RRGGBB|`) show
// their owner's text (@hype/contracts/item-effects). One text per player per
// item definition; it
// only shows while the player owns and equips a copy. Written only by
// apps/server services/inventory/item-text.ts after the shared checks.
const itemTextSchema = new Schema(
	{
		itemId: { ref: "StoreItem", required: true, type: ObjectId },
		/** Checked plain text (normalised NFC, trimmed). */
		text: { maxlength: 200, required: true, type: String },
		userId: { ref: "User", required: true, type: ObjectId },
	},
	{ collection: "item_texts", timestamps: true, versionKey: false }
);
itemTextSchema.index({ userId: 1, itemId: 1 }, { unique: true });

export const ItemTextModel = defineModel("ItemText", itemTextSchema);
export type ItemText = InferSchemaType<typeof itemTextSchema>;

/* -------------------------------------------------------------------------- */
/* ItemClaim: a one-time free item set a player has taken (new).              */
/* -------------------------------------------------------------------------- */
// One row per player per set (`set`: "red-packet-2027"), written in the same
// transaction as the grant: the unique index makes every claim happen exactly
// once, also under concurrent requests. Written only by apps/server
// services/inventory/red-packet.ts. Old "chat-bubble-starters" rows (#1498)
// stay as a record.
const itemClaimSchema = new Schema(
	{
		set: { required: true, type: String },
		userId: { ref: "User", required: true, type: ObjectId },
	},
	{ collection: "item_claims", timestamps: true, versionKey: false }
);
itemClaimSchema.index({ userId: 1, set: 1 }, { unique: true });

export const ItemClaimModel = defineModel("ItemClaim", itemClaimSchema);
export type ItemClaim = InferSchemaType<typeof itemClaimSchema>;

/* -------------------------------------------------------------------------- */
/* Legacy table map (consumed by the migration tooling).                       */
/* -------------------------------------------------------------------------- */
export const inventoryLegacyTableMap = {
	bank: {
		collection: "bank",
		fields: {
			date: "depositedAt", // unix ts → Date
			deleted: "deleted", // tinyint → Boolean
			id: "legacyId",
			id_of_item: "sourceInventoryLegacyId", // also resolved to sourceInventoryItemId when that store_inventory row exists
			item_id: "itemId",
			locked: "locked", // tinyint → Boolean (lockRef filled by the owning casino/market package import)
			steamid: "steamId", // Steam3 → SteamID64 (userId resolved via Profile.steamId)
		},
		model: "BankItem",
		refs: { item_id: "StoreItem", steamid: "User" },
	},
	collection: {
		collection: "collection",
		fields: {
			date: "createdAt", // unix ts → Date
			item_id: "itemId",
			steamid: "steamId", // Steam3 → SteamID64 (userId resolved via Profile.steamId); duplicate (steamid,item_id) rows collapsed
		},
		model: "CollectionSlot",
		refs: { item_id: "StoreItem", steamid: "User" },
	},
	store_inventory: {
		collection: "store_inventory",
		fields: {
			favourite: "favourite", // tinyint → Boolean
			id: "legacyId",
			item_id: "itemId",
			item_quantity: "quantity",
			loadoutid: "loadoutSlot",
			steamid: "steamId", // Steam3 → SteamID64 (userId resolved via Profile.steamId)
		},
		model: "InventoryItem",
		refs: { item_id: "StoreItem", steamid: "User" },
	},
	store_items: {
		collection: "store_items",
		fields: {
			favourite: null, // not a real store_items column (artefact of joins with store_inventory)
			featured: "featured",
			is_giftable: "isGiftable",
			is_marketable: "isMarketable",
			is_tradable: "isTradable",
			item_desc: "description", // unescape literal \n / \r and '' on import
			item_function: "function",
			item_id: "legacyId",
			item_image: "image",
			item_maxlevel: "maxLevel",
			item_minlevel: "minLevel",
			item_name: "name", // searchName is derived (validate hook)
			item_price: "price", // DECIMAL dollars → integer cents
			item_quality: "quality",
			item_type: "type",
			item_type_custom: "typeCustom",
			loadoutid: "loadoutSlot",
			sale: "sale",
			sold: "sold",
		},
		model: "StoreItem",
		refs: {},
	},
	store_loadout: {
		collection: "store_loadout",
		fields: {
			id: "legacyId",
			item_id: "itemId", // 0 → null ("random from favourites")
			loadoutid: "slot",
			preset: "preset",
			steamid: "steamId", // Steam3 → SteamID64 (userId resolved via Profile.steamId)
		},
		model: "LoadoutSlot",
		refs: { item_id: "StoreItem", steamid: "User" },
	},
} as const;
