// SummerChallenge: Summer Challenge 2017, legacy `summerchallenge` (one row:
// the community damage counter).
import type { InferSchemaType } from "mongoose";
import { Schema } from "mongoose";

import { defineModel } from "../../lib/model";

const summerChallengeSchema = new Schema(
	{
		key: { default: "2017", type: String, unique: true }, // (new) singleton key
		total: { default: 0, type: Number }, // total (community damage)
	},
	{ collection: "summer_challenges", timestamps: true }
);
export const SummerChallengeModel = defineModel(
	"SummerChallenge",
	summerChallengeSchema
);
export type SummerChallenge = InferSchemaType<typeof summerChallengeSchema>;
