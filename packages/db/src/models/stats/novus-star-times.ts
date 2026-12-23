// NovusStarTimes: new (#1483). The star times of a mission per team size and
// x1000 setting, worked out once a day from the recorded ranked clears
// (NovusMissionCompletion). No row: too few clears yet, and the times come from
// the number of waves (`fallbackStarTimes`, @hype/game-contract).
import { type InferSchemaType, Schema } from "mongoose";

import { defineModel } from "../../lib/model";
import { ordered } from "./mvm-schemas";

const novusStarTimesSchema = new Schema(
	{
		/** Ranked clears the times were worked out from. */
		clears: { required: true, type: Number },
		/** UTC day ("2026-01-31") of the last change: one step a day. */
		day: { required: true, type: String },
		map: { required: true, type: String },
		popfile: { default: "", type: String },
		teamSize: { required: true, type: Number },
		/** The slowest seconds that still get 5, 4, 3 and 2 stars, in that order. */
		times: { required: true, type: [Number] },
		x1000: { default: false, type: Boolean },
	},
	{ collection: "novus_star_times", versionKey: false }
);
novusStarTimesSchema.index(
	ordered(["map", 1], ["popfile", 1], ["teamSize", 1], ["x1000", 1]),
	{ unique: true }
);

export const NovusStarTimesModel = defineModel(
	"NovusStarTimes",
	novusStarTimesSchema
);
export type NovusStarTimes = InferSchemaType<typeof novusStarTimesSchema>;
