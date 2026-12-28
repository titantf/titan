// Players whose game cannot reach our download host and gets the files from the
// second address (titantf/titan#3421): the number titan-server makes from their
// address, never the address or the player. The game servers share it here.
import { type InferSchemaType, Schema } from "mongoose";

import { defineModel } from "../../lib/model";

const secondAddressSchema = new Schema(
	{
		/** Their last join with it, or the drop that showed they need it. */
		at: { required: true, type: Date },
		key: { required: true, type: String },
	},
	{ collection: "second_addresses", versionKey: false }
);
secondAddressSchema.index({ key: 1 }, { unique: true });
// The days of SECOND_ADDRESS_DAYS (@hype/game-contract).
secondAddressSchema.index({ at: 1 }, { expireAfterSeconds: 14 * 86_400 });

export const SecondAddressModel = defineModel(
	"SecondAddress",
	secondAddressSchema
);
export type SecondAddress = InferSchemaType<typeof secondAddressSchema>;
