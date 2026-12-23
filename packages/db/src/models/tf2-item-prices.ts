// What TF2 items trade for on backpack.tf (#1375): one row per item and look
// the Outpost has shown. Pages only read these rows; the tf2-item-prices job
// fills them, one request at a time. A row nobody asks for goes by itself.
import type { ItemSpec } from "@hype/contracts/tf2-trading/item-spec";
import { Schema } from "mongoose";

import { defineModel } from "../lib/model";

export interface Tf2ItemPriceDoc {
	/** Moved on while the item is still shown somewhere. */
	expiresAt: Date;
	/** The last full answer; null until there is one. */
	fetchedAt: Date | null;
	/** specKey of `spec`. */
	key: string;
	/** Listings the median was taken from. */
	listings: number;
	/** Which of the item's names backpack.tf is asked for. */
	nameAt: number;
	nextFetchAt: Date;
	/** 0: on a trade. 1: only in somebody's backpack; read after the others. */
	priority: number;
	/** The median in scrap; null when too few listings agree on one. */
	scrap: number | null;
	spec: ItemSpec;
}

const tf2ItemPriceSchema = new Schema<Tf2ItemPriceDoc>(
	{
		expiresAt: { required: true, type: Date },
		fetchedAt: { default: null, type: Date },
		key: { required: true, type: String },
		listings: { default: 0, type: Number },
		nameAt: { default: 0, type: Number },
		nextFetchAt: { required: true, type: Date },
		priority: { required: true, type: Number },
		scrap: { default: null, type: Number },
		spec: { required: true, type: Schema.Types.Mixed },
	},
	{ collection: "tf2_item_prices", versionKey: false }
);
tf2ItemPriceSchema.index({ key: 1 }, { unique: true });
// The job's next row: what trades show first, then the longest overdue.
tf2ItemPriceSchema.index({ priority: 1, nextFetchAt: 1 });
tf2ItemPriceSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const Tf2ItemPriceModel = defineModel(
	"Tf2ItemPrice",
	tf2ItemPriceSchema
);
