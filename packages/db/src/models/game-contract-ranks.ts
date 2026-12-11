// Game domain models: challenges-contracts — class contract ranks.
//
// - ContractRankRule: staff tunables of one rank of the class contract ladder
//   (S Class to 100 Year Quest): the player level it needs, how many
//   contracts of the rank below a player must finish first, and the default
//   time limit of its contracts. One document per rank; a missing document
//   means the rank uses its default (`RANK_DEFAULTS` of
//   `@hype/contracts/contract-ranks`). Written only by the audited admin route.
import type { InferSchemaType } from "mongoose";
import { Schema } from "mongoose";

import { defineModel } from "../lib/model";

const contractRankRuleSchema = new Schema(
	{
		clears: { max: 100, min: 0, required: true, type: Number },
		minLevel: { max: 1000, min: 0, required: true, type: Number },
		tier: {
			enum: ["s", "ss", "sss", "grand", "year10", "year100"],
			required: true,
			type: String,
		},
		timeLimitDays: { max: 365, min: 1, required: true, type: Number },
	},
	{ collection: "contract_rank_rules", timestamps: true }
);
contractRankRuleSchema.index({ tier: 1 }, { unique: true });

export const ContractRankRuleModel = defineModel(
	"ContractRankRule",
	contractRankRuleSchema
);
export type ContractRankRule = InferSchemaType<typeof contractRankRuleSchema>;
