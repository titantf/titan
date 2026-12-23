// A copy held in a gift parcel (Secret Santa parcels, birthday gifts). The
// inventory row is deleted when the gift is wrapped and re-created with its
// original `_id` when it is opened or returned, by the item gateway
// (apps/server/src/services/inventory/item-gateway-parcel.ts). Every per-copy
// field travels with it (ITEM_COPY_FIELDS), so a copy comes out as it went in.
import { Schema } from "mongoose";

import {
	itemOriginSchema,
	itemPaintSchema,
	itemWrapSchema,
	keptWeaponSchema,
} from "./items";

const { ObjectId } = Schema.Types;

export const parcelItemSchema = new Schema(
	{
		/** `_id` of the inventory row that was wrapped; the row is re-created with it. */
		inventoryItemId: { required: true, type: ObjectId },
		itemId: { ref: "StoreItem", required: true, type: ObjectId },
		/** InventoryItem.legacyId, carried through. */
		legacyId: { type: Schema.Types.Mixed },
		/** InventoryItem.level, carried through (ITEM_COPY_FIELDS). */
		level: { max: 100, min: 1, type: Number },
		/** InventoryItem.origin (an earlier gift), carried through (ITEM_COPY_FIELDS). */
		origin: { default: undefined, type: itemOriginSchema },
		/** InventoryItem.paidPrice, carried through (caps the shop buy-back). */
		paidPrice: { min: 0, type: Number },
		/** InventoryItem.paint (a Paint Can's colour, #1357), carried through (ITEM_COPY_FIELDS). */
		paint: { default: undefined, type: itemPaintSchema },
		quantity: { default: 1, min: 0, type: Number },
		/** InventoryItem.serial, carried through: the copy's item history goes on. */
		serial: { min: 1, type: Number },
		/** InventoryItem.unusual (an Unusual title, #1449), carried through (ITEM_COPY_FIELDS). */
		unusual: { min: 1, type: Number },
		/** Shop value when wrapped, cents (Secret Santa checks its minimum on it). */
		valueCents: { default: 0, min: 0, type: Number },
		/** InventoryItem.weapon (a kept MvM weapon, #1348), carried through (ITEM_COPY_FIELDS). */
		weapon: { default: undefined, type: keptWeaponSchema },
		/** InventoryItem.wrap (a Gift Wrap present, #1351), carried through. */
		wrap: { default: undefined, type: itemWrapSchema },
	},
	{ _id: false }
);
