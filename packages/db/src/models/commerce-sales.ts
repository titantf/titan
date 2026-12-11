// Work package: commerce. Daily shop sales (new, no legacy table).
//
// Once a UTC day the server picks random shop items and writes a discount to
// `StoreItem.sale`, the field every price already reads (website shop, cart,
// in-game shop, sell-back). This file records which items carry a daily sale,
// so the next rotation takes exactly those discounts off again, and the
// settings staff edit in the admin panel.
import type { InferSchemaType } from "mongoose";
import { Schema } from "mongoose";

import { defineModel } from "../lib/model";

const { ObjectId } = Schema.Types;

/** The one settings row (`key`). */
export const DAILY_SALE_SETTINGS_KEY = "daily";

const dailySalePickSchema = new Schema(
	{
		itemId: { ref: "StoreItem", required: true, type: ObjectId },
		/** Discount fraction written to `StoreItem.sale` (0.05 to 0.75). */
		sale: { max: 1, min: 0, required: true, type: Number },
	},
	{ _id: false }
);

/* -------------------------------------------------------------------------- */
/* ShopDailySale: the rotation of one UTC day. Unique `day` makes a rotation   */
/* happen once, whichever replica or admin starts it.                          */
/* -------------------------------------------------------------------------- */
const shopDailySaleSchema = new Schema(
	{
		/** UTC calendar day, `YYYY-MM-DD`. */
		day: { required: true, type: String, unique: true },
		/** Set when the discounts were taken off the items again. */
		endedAt: { default: null, type: Date },
		/** Start of the next UTC day. */
		endsAt: { required: true, type: Date },
		picks: { default: [], type: [dailySalePickSchema] },
		/** 1 for the first roll of the day, +1 for every staff reroll. */
		rolls: { default: 1, min: 1, type: Number },
		startsAt: { required: true, type: Date },
	},
	{ collection: "shop_daily_sales", timestamps: true }
);
// Rotations whose discounts are still on the items (`endedAt: null`).
shopDailySaleSchema.index({ endedAt: 1, day: 1 });

export const ShopDailySaleModel = defineModel(
	"ShopDailySale",
	shopDailySaleSchema
);
export type ShopDailySale = InferSchemaType<typeof shopDailySaleSchema>;

/* -------------------------------------------------------------------------- */
/* ShopSaleSettings: one row, edited in the admin panel. Limits and defaults   */
/* live in `@hype/contracts/commerce` (DAILY_SALE_LIMITS / _DEFAULTS).         */
/* -------------------------------------------------------------------------- */
const shopSaleSettingsSchema = new Schema(
	{
		/** Items put on sale per day. */
		count: { min: 1, required: true, type: Number },
		enabled: { required: true, type: Boolean },
		/** Item qualities never picked. */
		excludedQualities: { default: [], type: [String] },
		/** Item types (shop categories) never picked. */
		excludedTypes: { default: [], type: [String] },
		key: { default: DAILY_SALE_SETTINGS_KEY, type: String, unique: true },
		/** Largest discount, whole percent. */
		maxPercent: { max: 100, min: 0, required: true, type: Number },
		/** Smallest discount, whole percent. */
		minPercent: { max: 100, min: 0, required: true, type: Number },
	},
	{ collection: "shop_sale_settings", timestamps: true }
);

export const ShopSaleSettingsModel = defineModel(
	"ShopSaleSettings",
	shopSaleSettingsSchema
);
export type ShopSaleSettings = InferSchemaType<typeof shopSaleSettingsSchema>;
