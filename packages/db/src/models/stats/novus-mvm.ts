// Novus MvM dataset: legacy `novus_*` tables (used by novus/games.php).
import { type InferSchemaType, Schema } from "mongoose";

import { legacyField, legacyPlugin } from "../../lib/legacy";
import { defineModel } from "../../lib/model";
import {
	authorSchema,
	completionSchema,
	mapSchema,
	missionSchema,
	ordered,
	playerSchema,
	tourSchema,
	waveSchema,
} from "./mvm-schemas";

const { ObjectId } = Schema.Types;

const novusTourSchema = tourSchema("novus_tours");
export const NovusTourModel = defineModel("NovusTour", novusTourSchema);
export type NovusTour = InferSchemaType<typeof novusTourSchema>;

const novusPlayerSchema = playerSchema("novus_players");
export const NovusPlayerModel = defineModel("NovusPlayer", novusPlayerSchema);
export type NovusPlayer = InferSchemaType<typeof novusPlayerSchema>;

const novusAuthorSchema = authorSchema("novus_authors", "NovusPlayer");
export const NovusAuthorModel = defineModel("NovusAuthor", novusAuthorSchema);
export type NovusAuthor = InferSchemaType<typeof novusAuthorSchema>;

const novusMapSchema = mapSchema("novus_maps", "NovusAuthor");
export const NovusMapModel = defineModel("NovusMap", novusMapSchema);
export type NovusMap = InferSchemaType<typeof novusMapSchema>;

const novusMissionSchema = missionSchema(
	"novus_missions",
	"NovusMap",
	"NovusAuthor"
);
export const NovusMissionModel = defineModel(
	"NovusMission",
	novusMissionSchema
);
export type NovusMission = InferSchemaType<typeof novusMissionSchema>;

/** `novus_session`: one MvM game (public code doubles as the demo filename). */
const novusSessionSchema = new Schema(
	{
		...legacyField, // id
		code: { required: true, trim: true, type: String }, // session
		playedAt: { required: true, type: Date }, // date
		tourId: { ref: "NovusTour", type: ObjectId }, // tour
	},
	{ collection: "novus_sessions", timestamps: true }
);
novusSessionSchema.plugin(legacyPlugin);
novusSessionSchema.index({ code: 1 });
novusSessionSchema.index({ playedAt: -1 });
export const NovusSessionModel = defineModel(
	"NovusSession",
	novusSessionSchema
);
export type NovusSession = InferSchemaType<typeof novusSessionSchema>;

const novusWaveSchema = waveSchema("novus_waves", {
	mission: "NovusMission",
	session: "NovusSession",
	tour: "NovusTour",
});
// Best ranked time of a wave, per team size and x1000 (#1443).
novusWaveSchema.index(
	ordered(
		["map", 1],
		["popfile", 1],
		["wave", 1],
		["teamSize", 1],
		["x1000", 1],
		["time", 1]
	),
	{ partialFilterExpression: { success: true, unranked: "" } }
);
export const NovusWaveModel = defineModel("NovusWave", novusWaveSchema);
export type NovusWave = InferSchemaType<typeof novusWaveSchema>;

const novusCompletionSchema = completionSchema("novus_mission_completions", {
	mission: "NovusMission",
	session: "NovusSession",
	tour: "NovusTour",
});
// Best ranked time of a mission, per team size and x1000 (#1443).
novusCompletionSchema.index(
	ordered(
		["map", 1],
		["popfile", 1],
		["teamSize", 1],
		["x1000", 1],
		["time", 1]
	),
	{ partialFilterExpression: { unranked: "" } }
);
export const NovusMissionCompletionModel = defineModel(
	"NovusMissionCompletion",
	novusCompletionSchema
);
export type NovusMissionCompletion = InferSchemaType<
	typeof novusCompletionSchema
>;
