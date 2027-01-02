// NovusStarTimes: new (#1483). What the star times of a mission are worked out
// from, per team size, x1000 setting and upgrade list: the robots of the loaded
// mission file (`load`, sent by the game servers) and the star times its
// recorded ranked clears ask for (NovusMissionCompletion, `times`). The rules
// are mvmStarPlan in @hype/game-contract.
import { type InferSchemaType, Schema } from "mongoose";

import { defineModel } from "../../lib/model";
import { ordered } from "./mvm-schemas";

/** MvmLoad of @hype/game-contract, checked there. */
const loadSchema = new Schema(
	{
		healthPercent: { required: true, type: Number },
		keepPercent: { required: true, type: Number },
		tankPercent: { required: true, type: Number },
		waves: { required: true, type: [Schema.Types.Mixed] },
	},
	{ _id: false }
);

const novusStarTimesSchema = new Schema(
	{
		/** Ranked clears `times` were worked out from. */
		clears: { default: 0, type: Number },
		/** UTC day ("2026-01-31") of the last change of `times`: one step a day. */
		day: { default: "", type: String },
		/** The extended upgrades were on (#1640). Rows of TF2's own have none. */
		extendedUpgrades: Boolean,
		load: { type: loadSchema },
		map: { required: true, type: String },
		popfile: { default: "", type: String },
		/**
		 * 0: the clears of every team size, as a team of four needs them. Missions
		 * with objectives have this one row (#7008).
		 */
		teamSize: { required: true, type: Number },
		/** The clears' slowest seconds for 5, 4, 3 and 2 stars, in that order; empty without clears. */
		times: { default: [], type: [Number] },
		x1000: { default: false, type: Boolean },
	},
	{ collection: "novus_star_times", versionKey: false }
);
const ONE_ROW = ordered(
	["map", 1],
	["popfile", 1],
	["teamSize", 1],
	["x1000", 1],
	["extendedUpgrades", 1]
);
novusStarTimesSchema.index(ONE_ROW, { unique: true });

/** The unique index from before `extendedUpgrades`; it refuses a second row. */
const OLD_ONE_ROW = "map_1_popfile_1_teamSize_1_x1000_1";
/**
 * `createIndexes` leaves the old index in place, so it goes here, once the new
 * one guards the rows. That one cannot fail on them: a missing field counts as
 * null, and the old index allowed one row each.
 */
novusStarTimesSchema.static(
	"beforeSyncIndexes",
	async function replaceUniqueIndex() {
		await this.collection.createIndex(ONE_ROW, { unique: true });
		const indexes = await this.collection.indexes();
		if (indexes.some((index) => index.name === OLD_ONE_ROW)) {
			await this.collection.dropIndex(OLD_ONE_ROW);
		}
	}
);

export const NovusStarTimesModel = defineModel(
	"NovusStarTimes",
	novusStarTimesSchema
);
export type NovusStarTimes = InferSchemaType<typeof novusStarTimesSchema>;
