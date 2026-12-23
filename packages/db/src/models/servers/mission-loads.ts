// What each game server last said about its Mann vs. Machine missions
// (titantf/titan#1488, `POST /mvm/missions/report`): the list it uses, the
// files it lacks. The admin panel compares it with the mission pools.
import { type InferSchemaType, Schema } from "mongoose";

import { defineModel } from "../../lib/model";

const { ObjectId } = Schema.Types;

const missionLoadSchema = new Schema(
	{
		at: { required: true, type: Date },
		/** Hash of the list in use; null: none, it plays every installed one. */
		hash: { default: null, type: String },
		installedOff: { min: 0, required: true, type: Number },
		map: { maxlength: 63, required: true, type: String },
		/** Popfiles that are on but not installed: the first ones. */
		missing: { default: [], type: [String] },
		missingCount: { min: 0, required: true, type: Number },
		/** Maps, lower case, that had no nav file when they last played. */
		noNav: { default: [], type: [String] },
		offered: { min: 0, required: true, type: Number },
		playable: { min: 0, required: true, type: Number },
		rafmod: { required: true, type: Boolean },
		serverId: { ref: "GameServer", required: true, type: ObjectId },
	},
	{ collection: "server_mission_loads", versionKey: false }
);
missionLoadSchema.index({ serverId: 1 }, { unique: true });

export const ServerMissionLoadModel = defineModel(
	"ServerMissionLoad",
	missionLoadSchema
);
export type ServerMissionLoad = InferSchemaType<typeof missionLoadSchema>;
