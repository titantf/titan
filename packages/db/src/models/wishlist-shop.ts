// What the shop said about each wished item the last time the
// `wishlist-notices` job looked (#4987, apps/server
// services/wishlist/notices.ts): the difference with now is what players are
// told. One row per item that is on a wishlist.
import { type InferSchemaType, Schema, type Types } from "mongoose";

import { defineModel } from "../lib/model";

const wishlistShopStateSchema = new Schema(
	{
		itemId: { required: true, type: Schema.Types.ObjectId },
		/** Since when the shop does not sell it; null while it does. */
		outSince: { default: null, type: Date },
		/** The part of the price that was off, 0.2 for 20%. */
		sale: { default: 0, type: Number },
		/** When players were last told of a sale. */
		saleToldAt: { default: null, type: Date },
		sold: { required: true, type: Boolean },
	},
	{ collection: "wishlist_shop_states", versionKey: false }
);
wishlistShopStateSchema.index({ itemId: 1 }, { unique: true });

export const WishlistShopStateModel = defineModel(
	"WishlistShopState",
	wishlistShopStateSchema
);
export type WishlistShopState = InferSchemaType<typeof wishlistShopStateSchema>;

/** One row, as `.lean<WishlistShopStateRow[]>()` reads it. */
export interface WishlistShopStateRow {
	itemId: Types.ObjectId;
	outSince: Date | null;
	sale: number;
	saleToldAt: Date | null;
	sold: boolean;
}
