// Classic MvM dataset: the older un-prefixed legacy tables
// (`author|map|mission|missions|player|pool|tour|wave`, used by
// novus/maps|missions|authors|top|history).
import type { InferSchemaType } from "mongoose";
import { Schema } from "mongoose";

import { legacyField, legacyPlugin } from "../../lib/legacy";
import { defineModel } from "../../lib/model";
import {
	authorSchema,
	completionSchema,
	mapSchema,
	missionSchema,
	playerSchema,
	tourSchema,
	waveSchema,
} from "./mvm-schemas";

const { ObjectId } = Schema.Types;

const mvmTourSchema = tourSchema("mvm_tours");
export const MvmTourModel = defineModel("MvmTour", mvmTourSchema);
export type MvmTour = InferSchemaType<typeof mvmTourSchema>;

const mvmPlayerSchema = playerSchema("mvm_players");
export const MvmPlayerModel = defineModel("MvmPlayer", mvmPlayerSchema);
export type MvmPlayer = InferSchemaType<typeof mvmPlayerSchema>;

const mvmAuthorSchema = authorSchema("mvm_authors", "MvmPlayer");
export const MvmAuthorModel = defineModel("MvmAuthor", mvmAuthorSchema);
export type MvmAuthor = InferSchemaType<typeof mvmAuthorSchema>;

const mvmMapSchema = mapSchema("mvm_maps", "MvmAuthor");
export const MvmMapModel = defineModel("MvmMap", mvmMapSchema);
export type MvmMap = InferSchemaType<typeof mvmMapSchema>;

const mvmMissionSchema = missionSchema("mvm_missions", "MvmMap", "MvmAuthor");
export const MvmMissionModel = defineModel("MvmMission", mvmMissionSchema);
export type MvmMission = InferSchemaType<typeof mvmMissionSchema>;

/** `pool`: mission pool (history.php), an alias of `missions` with the map as a name. */
const mvmPoolSchema = new Schema(
	{
		...legacyField, // id
		authorId: { ref: "MvmAuthor", type: ObjectId }, // author
		difficulty: { default: 1, max: 5, min: 0, type: Number }, // difficulty
		mapName: { default: "", type: String }, // map (varchar)
		popfile: { default: "", type: String }, // popfile
		title: { default: "", type: String }, // mission
		waves: { default: 0, type: Number }, // waves
	},
	{ collection: "mvm_pool", timestamps: true }
);
mvmPoolSchema.plugin(legacyPlugin);
export const MvmPoolModel = defineModel("MvmPool", mvmPoolSchema);
export type MvmPool = InferSchemaType<typeof mvmPoolSchema>;

const mvmWaveSchema = waveSchema("mvm_waves", {
	mission: "MvmMission",
	session: "NovusSession",
	tour: "MvmTour",
});
export const MvmWaveModel = defineModel("MvmWave", mvmWaveSchema);
export type MvmWave = InferSchemaType<typeof mvmWaveSchema>;

const mvmCompletionSchema = completionSchema("mvm_mission_completions", {
	mission: "MvmMission",
	session: "NovusSession",
	tour: "MvmTour",
});
export const MvmMissionCompletionModel = defineModel(
	"MvmMissionCompletion",
	mvmCompletionSchema
);
export type MvmMissionCompletion = InferSchemaType<typeof mvmCompletionSchema>;
